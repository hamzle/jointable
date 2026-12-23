-- JT-503: SNS OAuth 인증 (D-6)
-- D-6 결정
--  - OAuth로 인증하는 플랫폼은 X뿐이다. 나머지는 운영자 수동 확인(JT-502, D-12)으로만 인증한다.
--  - 사용자가 먼저 저장한 계정 ID(social_links.handle)와 OAuth로 확인한 사용자 이름이 같을 때만 인증한다.
--    다르면 인증하지 않고 ACCOUNT_MISMATCH(저장된 값을 바꾸지 않는다. 사용자가 직접 고친다).
--  - X 계정에도 수동 확인은 대안으로 남는다. OAuth로 인증되면 그 계정의 열린 수동 요청은 취소한다(운영자 대기열에서 빠진다).
--  - 토큰은 저장하지 않는다. 앱 서버가 사용자 이름을 읽은 뒤 버린다.
--
-- mark_social_verified는 계정 ID를 확인하지 않는다(로그인 진행 중 ID를 바꾸면 새 ID가 인증될 수 있다).
-- 그래서 OAuth 콜백은 계정 ID를 같은 트랜잭션에서 비교하는 verify_social_oauth를 쓴다.

-- OAuth로 인증할 수 있는 플랫폼. 앱 src/lib/social/oauth/platforms.ts OAUTH_PLATFORMS와 맞춘다
-- (tests/social-oauth.test.ts가 이 마이그레이션과 대조한다)
CREATE OR REPLACE FUNCTION oauth_verification_platforms() RETURNS TEXT[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT ARRAY['x']
$$;
REVOKE ALL ON FUNCTION oauth_verification_platforms() FROM PUBLIC, anon, authenticated;

-- OAuth 콜백(service role). 앱 서버가 state·PKCE를 검증하고 제공자에서 사용자 이름을 읽은 뒤 부른다.
-- 사용자 이름 비교는 대소문자를 구분하지 않는다(X 사용자 이름은 대소문자를 구분하지 않는다).
-- 반환: { ok: true }
--       { ok: false, code: UNSUPPORTED_PLATFORM | LINK_NOT_FOUND | ALREADY_VERIFIED | ACCOUNT_MISMATCH }
CREATE OR REPLACE FUNCTION verify_social_oauth(p_user_id UUID, p_platform TEXT, p_handle TEXT) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_link social_links%ROWTYPE;
BEGIN
  IF p_platform IS NULL OR NOT (p_platform = ANY (oauth_verification_platforms())) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'UNSUPPORTED_PLATFORM');
  END IF;
  SELECT * INTO v_link FROM social_links WHERE user_id = p_user_id AND platform = p_platform FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'LINK_NOT_FOUND'); END IF;
  IF p_handle IS NULL OR lower(v_link.handle) <> lower(p_handle) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_MISMATCH');
  END IF;
  IF v_link.verification <> 'unverified' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'ALREADY_VERIFIED');
  END IF;

  UPDATE social_links SET verification = 'verified_oauth', verified_at = NOW() WHERE id = v_link.id;
  UPDATE social_verification_requests SET status = 'cancelled', updated_at = NOW()
   WHERE social_link_id = v_link.id AND status IN ('issued','pending');
  RETURN jsonb_build_object('ok', true);
END $$;
REVOKE ALL ON FUNCTION verify_social_oauth(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION verify_social_oauth(UUID, TEXT, TEXT) TO service_role;
