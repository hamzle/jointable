-- JT-503 SNS OAuth 인증(D-6) 검증 (pgTAP). 시드에 의존하지 않는다. 끝에 롤백한다.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;

SELECT no_plan();

-- o1: X 미인증 + 열린 수동 요청, o2: X 이미 수동 인증, o3: Instagram만
INSERT INTO auth.users (id, aud, role, email)
SELECT ('00000000-0000-4000-a000-000000000da' || n)::UUID, 'authenticated', 'authenticated', 'o' || n || '@test.local'
  FROM generate_series(1, 3) n;
INSERT INTO social_links (user_id, platform, handle, verification, verified_at) VALUES
  ('00000000-0000-4000-a000-000000000da1', 'x', 'Anna_KR', 'unverified', NULL),
  ('00000000-0000-4000-a000-000000000da2', 'x', 'ben', 'verified_manual', NOW()),
  ('00000000-0000-4000-a000-000000000da3', 'instagram', 'cara', 'unverified', NULL);
INSERT INTO social_verification_requests (user_id, social_link_id, platform, handle, code, status, expires_at, submitted_at)
SELECT user_id, id, platform, handle, 'JT-ABCDEF', 'pending', NOW() + INTERVAL '7 days', NOW()
  FROM social_links WHERE user_id = '00000000-0000-4000-a000-000000000da1';

-- 권한: 클라이언트 역할은 부를 수 없다(service role만)
SELECT ok(NOT has_function_privilege('authenticated', 'verify_social_oauth(uuid,text,text)', 'EXECUTE'), 'authenticated는 호출 불가');
SELECT ok(NOT has_function_privilege('anon', 'verify_social_oauth(uuid,text,text)', 'EXECUTE'), 'anon은 호출 불가');
SELECT ok(has_function_privilege('service_role', 'verify_social_oauth(uuid,text,text)', 'EXECUTE'), 'service_role은 호출 가능');

-- 플랫폼과 연결
SELECT is(verify_social_oauth('00000000-0000-4000-a000-000000000da3', 'instagram', 'cara')->>'code', 'UNSUPPORTED_PLATFORM',
          'Instagram은 OAuth 대상이 아니다(D-6)');
SELECT is(verify_social_oauth('00000000-0000-4000-a000-000000000da3', 'x', 'cara')->>'code', 'LINK_NOT_FOUND',
          'X를 연결하지 않았으면 LINK_NOT_FOUND');

-- 계정 ID 불일치: 인증하지 않고 저장된 값도 바꾸지 않는다
SELECT is(verify_social_oauth('00000000-0000-4000-a000-000000000da1', 'x', 'someone_else')->>'code', 'ACCOUNT_MISMATCH',
          '다른 X 계정으로 로그인하면 ACCOUNT_MISMATCH');
SELECT is((SELECT handle || '/' || verification FROM social_links WHERE user_id = '00000000-0000-4000-a000-000000000da1'),
          'Anna_KR/unverified', '불일치면 계정 ID와 인증 상태가 그대로');
SELECT is(verify_social_oauth('00000000-0000-4000-a000-000000000da1', 'x', NULL)->>'code', 'ACCOUNT_MISMATCH',
          '사용자 이름이 없으면 ACCOUNT_MISMATCH');

-- 이미 인증된 계정
SELECT is(verify_social_oauth('00000000-0000-4000-a000-000000000da2', 'x', 'ben')->>'code', 'ALREADY_VERIFIED',
          '이미 인증된 계정은 ALREADY_VERIFIED');
SELECT is((SELECT verification FROM social_links WHERE user_id = '00000000-0000-4000-a000-000000000da2'),
          'verified_manual', '이미 인증된 방법은 바뀌지 않는다');

-- 성공: 대소문자 무시, verified_oauth, 열린 수동 요청 취소
SELECT is(verify_social_oauth('00000000-0000-4000-a000-000000000da1', 'x', 'anna_kr'), '{"ok": true}'::JSONB,
          '대소문자만 다르면 같은 계정으로 인증');
SELECT is((SELECT verification FROM social_links WHERE user_id = '00000000-0000-4000-a000-000000000da1'),
          'verified_oauth', 'verified_oauth로 바뀐다');
SELECT ok((SELECT verified_at IS NOT NULL FROM social_links WHERE user_id = '00000000-0000-4000-a000-000000000da1'),
          'verified_at 기록');
SELECT is((SELECT status FROM social_verification_requests WHERE user_id = '00000000-0000-4000-a000-000000000da1'),
          'cancelled', '열린 수동 요청은 취소되어 운영자 대기열에서 빠진다');
SELECT ok(is_trust_verified('00000000-0000-4000-a000-000000000da1'), 'OAuth 인증은 호스트 자격이 된다');
SELECT is(verify_social_oauth('00000000-0000-4000-a000-000000000da1', 'x', 'anna_kr')->>'code', 'ALREADY_VERIFIED',
          '다시 부르면 ALREADY_VERIFIED');

SELECT * FROM finish();
ROLLBACK;
