-- JT-502·806: SNS 수동 인증 요청과 운영자 처리 (D-12)
-- D-12 결정
--  - 제출물은 코드뿐이다. 앱이 1회용 코드를 발급하고, 사용자는 SNS 소개란에 코드를 적은 뒤 "확인 요청"을 누른다.
--    운영자가 공개 프로필을 직접 열어 코드를 확인한다. 캡처·이미지는 받지 않고 저장하지 않는다.
--  - 공개 프로필 주소가 있는 플랫폼만 수동 인증할 수 있다(앱의 PROFILE_URL과 같은 목록: instagram facebook x threads tiktok).
--    LINE·KakaoTalk·WeChat은 계정 ID로 프로필을 열 수 없어 운영자가 확인할 수 없다(UNSUPPORTED_PLATFORM).
--  - 코드는 발급 후 7일 유효하다. 7일 안에 승인되지 않으면 만료되고 새 코드를 받아야 한다(만료는 시각으로 판단한다:
--    status가 issued·pending이고 expires_at이 지났으면 만료. 별도 크론 없음).
--  - 처리 목표는 제출 후 24시간(앱 화면이 넘긴 요청을 강조한다). 활성 운영자 누구나 처리한다.
--  - 결과는 인앱 + 이메일 알림(social_verification_approved / social_verification_rejected).
--  - 계정 ID를 바꾸거나 계정을 지우면 열린 요청은 취소된다(지우면 행도 함께 지워진다).

CREATE TABLE social_verification_requests (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  social_link_id UUID NOT NULL REFERENCES social_links(id) ON DELETE CASCADE,
  platform       TEXT NOT NULL,
  handle         TEXT NOT NULL,              -- 발급 시점의 계정 ID(바뀌면 요청은 무효)
  code           TEXT NOT NULL,              -- 소개란에 적을 코드. 공개되는 값이라 비밀이 아니다
  status         TEXT NOT NULL DEFAULT 'issued'
                 CHECK (status IN ('issued','pending','approved','rejected','cancelled')),
  expires_at     TIMESTAMPTZ NOT NULL,
  submitted_at   TIMESTAMPTZ,
  handled_by     UUID REFERENCES users(id) ON DELETE SET NULL,
  resolved_at    TIMESTAMPTZ,
  reject_reason  TEXT CHECK (reject_reason IN ('code_not_found','account_not_found','private_account','other')),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK ((status = 'rejected') = (reject_reason IS NOT NULL)),
  CHECK (status = 'issued' OR status = 'cancelled' OR submitted_at IS NOT NULL)
);
CREATE INDEX idx_social_verification_queue ON social_verification_requests (submitted_at) WHERE status = 'pending';
CREATE INDEX idx_social_verification_link ON social_verification_requests (social_link_id, created_at DESC);

-- 본인 요청만 읽는다. 쓰기는 RPC로만
ALTER TABLE social_verification_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON social_verification_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT ON social_verification_requests TO authenticated;
CREATE POLICY social_verification_select_own ON social_verification_requests FOR SELECT USING (user_id = auth.uid());

-- 수동 인증할 수 있는 플랫폼(공개 프로필 주소가 있는 것). 앱 src/lib/social/url.ts PROFILE_URL과 맞춘다
CREATE OR REPLACE FUNCTION manual_verification_platforms() RETURNS TEXT[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT ARRAY['instagram','facebook','x','threads','tiktok']
$$;
REVOKE ALL ON FUNCTION manual_verification_platforms() FROM PUBLIC, anon, authenticated;

-- 'JT-' + 헷갈리는 글자(0 O 1 I L)를 뺀 6자. 예: JT-7KQ2MX
CREATE OR REPLACE FUNCTION new_verification_code() RETURNS TEXT
LANGUAGE plpgsql VOLATILE SET search_path = public AS $$
DECLARE
  v_alphabet CONSTANT TEXT := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_bytes BYTEA := extensions.gen_random_bytes(6);
  v_code  TEXT := 'JT-';
BEGIN
  FOR i IN 0..5 LOOP
    v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, i) % length(v_alphabet)) + 1, 1);
  END LOOP;
  RETURN v_code;
END $$;
REVOKE ALL ON FUNCTION new_verification_code() FROM PUBLIC, anon, authenticated;

-- 코드 발급(사용자). 같은 계정에 아직 유효한 요청(issued·pending)이 있으면 그것을 돌려준다(새 코드를 만들지 않는다).
-- 반환: { ok: true, request_id, code, status, expires_at, created }
--       { ok: false, code: AUTH_REQUIRED | UNSUPPORTED_PLATFORM | LINK_NOT_FOUND | ALREADY_VERIFIED }
CREATE OR REPLACE FUNCTION request_social_verification(p_platform TEXT) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid  UUID := auth.uid();
  v_link social_links%ROWTYPE;
  v_req  social_verification_requests%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'AUTH_REQUIRED'); END IF;
  IF p_platform IS NULL OR NOT (p_platform = ANY (manual_verification_platforms())) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'UNSUPPORTED_PLATFORM');
  END IF;
  SELECT * INTO v_link FROM social_links WHERE user_id = v_uid AND platform = p_platform FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'LINK_NOT_FOUND'); END IF;
  IF v_link.verification <> 'unverified' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'ALREADY_VERIFIED');
  END IF;

  SELECT * INTO v_req FROM social_verification_requests
   WHERE social_link_id = v_link.id AND status IN ('issued','pending')
     AND expires_at > NOW() AND handle = v_link.handle
   ORDER BY created_at DESC LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object('ok', true, 'request_id', v_req.id, 'code', v_req.code, 'status', v_req.status,
                              'expires_at', v_req.expires_at, 'created', false);
  END IF;

  -- 만료됐거나 계정 ID가 달라진 열린 요청은 정리한다
  UPDATE social_verification_requests SET status = 'cancelled', updated_at = NOW()
   WHERE social_link_id = v_link.id AND status IN ('issued','pending');

  INSERT INTO social_verification_requests (user_id, social_link_id, platform, handle, code, expires_at)
  VALUES (v_uid, v_link.id, v_link.platform, v_link.handle, new_verification_code(), NOW() + INTERVAL '7 days')
  RETURNING * INTO v_req;
  RETURN jsonb_build_object('ok', true, 'request_id', v_req.id, 'code', v_req.code, 'status', v_req.status,
                            'expires_at', v_req.expires_at, 'created', true);
END $$;
REVOKE ALL ON FUNCTION request_social_verification(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION request_social_verification(TEXT) TO authenticated;

-- 확인 요청(사용자): 소개란에 코드를 적었다. issued → pending. 이미 pending이면 그대로 성공(다시 눌러도 된다).
-- 반환: { ok: true }
--       { ok: false, code: AUTH_REQUIRED | REQUEST_NOT_FOUND | REQUEST_NOT_OPEN | CODE_EXPIRED | LINK_CHANGED }
CREATE OR REPLACE FUNCTION submit_social_verification(p_request_id UUID) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_req social_verification_requests%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'AUTH_REQUIRED'); END IF;
  SELECT * INTO v_req FROM social_verification_requests WHERE id = p_request_id AND user_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'REQUEST_NOT_FOUND'); END IF;
  IF v_req.status NOT IN ('issued','pending') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'REQUEST_NOT_OPEN');
  END IF;
  IF v_req.expires_at <= NOW() THEN RETURN jsonb_build_object('ok', false, 'code', 'CODE_EXPIRED'); END IF;
  IF NOT EXISTS (SELECT 1 FROM social_links WHERE id = v_req.social_link_id AND handle = v_req.handle) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'LINK_CHANGED');
  END IF;
  IF v_req.status = 'issued' THEN
    UPDATE social_verification_requests SET status = 'pending', submitted_at = NOW(), updated_at = NOW()
     WHERE id = v_req.id;
  END IF;
  RETURN jsonb_build_object('ok', true);
END $$;
REVOKE ALL ON FUNCTION submit_social_verification(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION submit_social_verification(UUID) TO authenticated;

-- 운영자 처리(service role). 운영자 권한·2단계 인증은 앱 서버가 확인하고, 여기서도 활성 운영자인지 본다.
-- 승인: social_links.verification = 'verified_manual'(mark_social_verified와 같은 결과), 거절: 사유 코드.
-- 반환: { ok: true }
--       { ok: false, code: NOT_OPERATOR | INVALID_DECISION | REQUEST_NOT_FOUND | REQUEST_NOT_OPEN | CODE_EXPIRED
--                          | LINK_CHANGED | INVALID_REASON }
CREATE OR REPLACE FUNCTION admin_resolve_social_verification(
  p_request_id UUID, p_operator UUID, p_decision TEXT, p_reject_reason TEXT DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_req social_verification_requests%ROWTYPE;
BEGIN
  IF p_operator IS NULL
     OR NOT EXISTS (SELECT 1 FROM operators WHERE user_id = p_operator AND revoked_at IS NULL) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_OPERATOR');
  END IF;
  IF p_decision IS NULL OR p_decision NOT IN ('approve','reject') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_DECISION');
  END IF;
  SELECT * INTO v_req FROM social_verification_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'REQUEST_NOT_FOUND'); END IF;
  IF v_req.status <> 'pending' THEN RETURN jsonb_build_object('ok', false, 'code', 'REQUEST_NOT_OPEN'); END IF;
  IF v_req.expires_at <= NOW() THEN RETURN jsonb_build_object('ok', false, 'code', 'CODE_EXPIRED'); END IF;

  IF p_decision = 'approve' THEN
    UPDATE social_links SET verification = 'verified_manual', verified_at = NOW()
     WHERE id = v_req.social_link_id AND handle = v_req.handle;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'LINK_CHANGED'); END IF;
    UPDATE social_verification_requests
       SET status = 'approved', handled_by = p_operator, resolved_at = NOW(), updated_at = NOW()
     WHERE id = v_req.id;
    INSERT INTO notifications (user_id, type, payload)
    VALUES (v_req.user_id, 'social_verification_approved',
            jsonb_build_object('request_id', v_req.id, 'platform', v_req.platform));
  ELSE
    IF p_reject_reason IS NULL
       OR p_reject_reason NOT IN ('code_not_found','account_not_found','private_account','other') THEN
      RETURN jsonb_build_object('ok', false, 'code', 'INVALID_REASON');
    END IF;
    UPDATE social_verification_requests
       SET status = 'rejected', reject_reason = p_reject_reason, handled_by = p_operator,
           resolved_at = NOW(), updated_at = NOW()
     WHERE id = v_req.id;
    INSERT INTO notifications (user_id, type, payload)
    VALUES (v_req.user_id, 'social_verification_rejected',
            jsonb_build_object('request_id', v_req.id, 'platform', v_req.platform, 'reason', p_reject_reason));
  END IF;
  RETURN jsonb_build_object('ok', true);
END $$;
REVOKE ALL ON FUNCTION admin_resolve_social_verification(UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION admin_resolve_social_verification(UUID, UUID, TEXT, TEXT) TO service_role;

-- 계정 ID를 바꾸면 열린 인증 요청을 취소한다. 나머지는 v2.1 본문 그대로
CREATE OR REPLACE FUNCTION upsert_social_link(p_platform TEXT, p_handle TEXT, p_consent BOOLEAN) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid    UUID := auth.uid();
  v_handle TEXT := regexp_replace(btrim(COALESCE(p_handle, '')), '^@', '');
BEGIN
  IF v_uid IS NULL THEN RETURN jsonb_build_object('ok',false,'code','AUTH_REQUIRED'); END IF;
  IF NOT COALESCE(p_consent, FALSE) THEN RETURN jsonb_build_object('ok',false,'code','CONSENT_REQUIRED'); END IF;
  IF p_platform NOT IN ('instagram','facebook','x','threads','tiktok','line','kakaotalk','wechat') THEN
    RETURN jsonb_build_object('ok',false,'code','UNSUPPORTED_PLATFORM');
  END IF;
  IF v_handle !~ '^[A-Za-z0-9._-]{1,64}$' THEN
    RETURN jsonb_build_object('ok',false,'code','INVALID_HANDLE');
  END IF;

  INSERT INTO social_links (user_id, platform, handle, verification, verified_at, consent_at)
  VALUES (v_uid, p_platform, v_handle, 'unverified', NULL, NOW())
  ON CONFLICT (user_id, platform) DO UPDATE
     SET handle       = EXCLUDED.handle,
         -- 계정 ID가 바뀌면 인증은 초기화된다
         verification = CASE WHEN social_links.handle = EXCLUDED.handle THEN social_links.verification ELSE 'unverified' END,
         verified_at  = CASE WHEN social_links.handle = EXCLUDED.handle THEN social_links.verified_at ELSE NULL END,
         consent_at   = NOW();

  UPDATE social_verification_requests SET status = 'cancelled', updated_at = NOW()
   WHERE user_id = v_uid AND platform = p_platform AND status IN ('issued','pending') AND handle <> v_handle;
  RETURN jsonb_build_object('ok', true);
END $$;

-- 이메일로도 보내는 알림 종류에 SNS 인증 결과를 더한다(20261225000000의 목록 + 2종)
CREATE OR REPLACE FUNCTION email_notification_types() RETURNS TEXT[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT ARRAY['slot_confirmed','slot_auto_cancelled','slot_cancelled','host_promoted',
               'venue_request_approved','venue_request_rejected','venue_request_expired',
               'social_verification_approved','social_verification_rejected']
$$;
REVOKE ALL ON FUNCTION email_notification_types() FROM PUBLIC, anon, authenticated;
