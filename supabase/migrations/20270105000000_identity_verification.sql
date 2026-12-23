-- JT-504: 본인 인증(신분증·여권 + 셀피) 연동 (D-5)
-- D-5 결정
--  - 사업자는 Veriff. 사용자는 Veriff 화면에서 신분증·여권과 셀피를 찍고, 결과는 Veriff 결정 웹훅으로 받는다.
--  - 휴대폰 본인 인증(method='phone')은 MVP에서 뺀다(한국 실명 인증은 외국인 여행자 대부분이 쓸 수 없다).
--    identity_verifications의 CHECK는 그대로 두고 앱이 휴대폰 인증을 시작하지 않는다.
--  - 원본 정보(이름, 생년월일, 문서 번호, 사진)는 저장하지 않는다. 세션 id와 결정 상태만 남기고,
--    승인되면 identity_verifications에 결과(방법, 사업자, 시각)만 넣는다(CLAUDE.md 9절).

-- Veriff 세션(시도). 화면의 "확인 중"·"거절" 표시와, 웹훅을 시작한 사용자에게 묶는 데 쓴다.
CREATE TABLE identity_verification_sessions (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider            TEXT NOT NULL,
  provider_session_id TEXT NOT NULL,
  status              TEXT NOT NULL DEFAULT 'created'
                      CHECK (status IN ('created','approved','declined','resubmission_requested','review','expired','abandoned')),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (provider, provider_session_id)
);
CREATE INDEX idx_identity_sessions_user ON identity_verification_sessions (user_id, created_at DESC);

-- 본인 행만 읽는다. 쓰기는 서버 RPC로만
ALTER TABLE identity_verification_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON identity_verification_sessions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON identity_verification_sessions TO authenticated;
CREATE POLICY identity_sessions_select_own ON identity_verification_sessions FOR SELECT USING (user_id = auth.uid());

-- 세션 기록(service role). 앱 서버가 로그인 세션을 확인하고 사업자 세션을 만든 뒤 부른다.
-- 반환: { ok: true } / { ok: false, code: USER_NOT_FOUND | ACCOUNT_DELETED | ACCOUNT_SUSPENDED | INVALID_INPUT }
CREATE OR REPLACE FUNCTION start_identity_verification(p_user_id UUID, p_provider TEXT, p_session_id TEXT) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_user users%ROWTYPE;
BEGIN
  IF p_provider IS NULL OR p_provider = '' OR p_session_id IS NULL OR p_session_id = '' OR length(p_session_id) > 200 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT');
  END IF;
  SELECT * INTO v_user FROM users WHERE id = p_user_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'USER_NOT_FOUND'); END IF;
  IF v_user.deleted_at IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_DELETED'); END IF;
  IF v_user.is_suspended THEN RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_SUSPENDED'); END IF;
  INSERT INTO identity_verification_sessions (user_id, provider, provider_session_id)
  VALUES (p_user_id, p_provider, p_session_id)
  ON CONFLICT (provider, provider_session_id) DO NOTHING;
  RETURN jsonb_build_object('ok', true);
END $$;
REVOKE ALL ON FUNCTION start_identity_verification(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION start_identity_verification(UUID, TEXT, TEXT) TO service_role;

-- 결정 기록(service role). 앱 서버가 웹훅 서명을 검증한 뒤 세션 id와 상태만 넘긴다.
-- approved면 identity_verifications(method='id_document')를 넣는다(이미 있으면 그대로). 사용자는 세션 행으로 찾는다
-- (웹훅 본문의 vendorData를 믿지 않는다). 탈퇴한 사용자의 세션은 남아 있지 않다(아래 트리거).
-- 같은 결정이 다시 와도(재전송) 결과는 같다. approved 뒤에 다른 상태가 와도 인증은 지우지 않는다.
-- 반환: { ok: true, verified } / { ok: false, code: INVALID_INPUT | REQUEST_NOT_FOUND }
CREATE OR REPLACE FUNCTION record_identity_decision(p_provider TEXT, p_session_id TEXT, p_status TEXT) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_session identity_verification_sessions%ROWTYPE;
BEGIN
  IF p_status IS NULL OR p_status NOT IN ('approved','declined','resubmission_requested','review','expired','abandoned') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT');
  END IF;
  SELECT * INTO v_session FROM identity_verification_sessions
   WHERE provider = p_provider AND provider_session_id = p_session_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'REQUEST_NOT_FOUND'); END IF;

  IF v_session.status <> 'approved' THEN
    UPDATE identity_verification_sessions SET status = p_status, updated_at = NOW() WHERE id = v_session.id;
  END IF;
  IF p_status = 'approved' THEN
    INSERT INTO identity_verifications (user_id, method, provider)
    VALUES (v_session.user_id, 'id_document', v_session.provider)
    ON CONFLICT (user_id, method) DO NOTHING;
  END IF;
  RETURN jsonb_build_object('ok', true, 'verified',
    EXISTS (SELECT 1 FROM identity_verifications WHERE user_id = v_session.user_id AND method = 'id_document'));
END $$;
REVOKE ALL ON FUNCTION record_identity_decision(TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION record_identity_decision(TEXT, TEXT, TEXT) TO service_role;

-- 탈퇴(02 3.18)하면 세션 기록도 지운다. delete_account는 identity_verifications를 지우고 users 행은 남기므로
-- (ON DELETE CASCADE가 돌지 않는다) deleted_at이 채워지는 순간 함께 지운다.
CREATE OR REPLACE FUNCTION users_purge_identity_sessions() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  DELETE FROM identity_verification_sessions WHERE user_id = NEW.id;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION users_purge_identity_sessions() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER users_purge_identity_sessions
AFTER UPDATE OF deleted_at ON users
FOR EACH ROW WHEN (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL)
EXECUTE FUNCTION users_purge_identity_sessions();
