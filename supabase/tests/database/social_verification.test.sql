-- JT-502·806 SNS 수동 인증 요청과 운영자 처리(D-12) 검증 (pgTAP). 시드에 의존하지 않는다. 끝에 롤백한다.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;

SELECT no_plan();

-- s1: 사용자, s2: 다른 사용자, s3: 운영자, s4: 회수된 운영자
INSERT INTO auth.users (id, aud, role, email)
SELECT ('00000000-0000-4000-a000-000000000ca' || n)::UUID, 'authenticated', 'authenticated', 's' || n || '@test.local'
  FROM generate_series(1, 4) n;
INSERT INTO operators (user_id) VALUES ('00000000-0000-4000-a000-000000000ca3');
INSERT INTO operators (user_id, revoked_at) VALUES ('00000000-0000-4000-a000-000000000ca4', NOW());
INSERT INTO social_links (user_id, platform, handle) VALUES
  ('00000000-0000-4000-a000-000000000ca1', 'instagram', 'anna.kr'),
  ('00000000-0000-4000-a000-000000000ca1', 'line', 'anna_line'),
  ('00000000-0000-4000-a000-000000000ca1', 'tiktok', 'anna.tt'),
  ('00000000-0000-4000-a000-000000000ca2', 'instagram', 'ben');

CREATE TEMP TABLE r (k TEXT PRIMARY KEY, v JSONB);
GRANT ALL ON r TO authenticated;

CREATE FUNCTION pg_temp.login(p_id UUID) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::TEXT, TRUE);
  PERFORM set_config('role', 'authenticated', TRUE);
END $$;
CREATE FUNCTION pg_temp.logout() RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('role', 'postgres', TRUE);
  PERFORM set_config('request.jwt.claims', '', TRUE);
END $$;

-- ---------------------------------------------------------------------
-- 1. 코드 발급(사용자)
-- ---------------------------------------------------------------------
SELECT is(request_social_verification('instagram')->>'code', 'AUTH_REQUIRED', '로그인 필요');
SELECT pg_temp.login('00000000-0000-4000-a000-000000000ca1');
SELECT is(request_social_verification('line')->>'code', 'UNSUPPORTED_PLATFORM', 'LINE은 공개 프로필이 없어 수동 인증 불가');
SELECT is(request_social_verification('x')->>'code', 'LINK_NOT_FOUND', '연결하지 않은 플랫폼');
INSERT INTO r VALUES ('first', request_social_verification('instagram'));
SELECT ok((SELECT (v->>'ok')::BOOLEAN AND (v->>'created')::BOOLEAN FROM r WHERE k = 'first'), '코드 발급');
SELECT matches((SELECT v->>'code' FROM r WHERE k = 'first'), '^JT-[A-HJKMNP-Z2-9]{6}$', '코드 형식 JT-XXXXXX(헷갈리는 글자 없음)');
SELECT ok((SELECT (v->>'expires_at')::TIMESTAMPTZ BETWEEN NOW() + INTERVAL '7 days' - INTERVAL '1 minute' AND NOW() + INTERVAL '7 days' FROM r WHERE k = 'first'),
  '7일 유효');
INSERT INTO r VALUES ('again', request_social_verification('instagram'));
SELECT is((SELECT v->>'request_id' FROM r WHERE k = 'again'), (SELECT v->>'request_id' FROM r WHERE k = 'first'),
  '유효한 요청이 있으면 같은 코드를 돌려준다');
SELECT is((SELECT v->>'created' FROM r WHERE k = 'again'), 'false', '새로 만들지 않음');
SELECT is((SELECT count(*)::INT FROM social_verification_requests), 1, '본인 요청은 읽을 수 있다');
SELECT throws_ok($$ UPDATE social_verification_requests SET status = 'approved' $$, '42501', NULL, '요청 직접 수정 불가');
SELECT throws_ok($$ SELECT admin_resolve_social_verification(gen_random_uuid(), auth.uid(), 'approve') $$, '42501', NULL,
  '사용자는 운영자 처리 함수를 호출할 수 없다');

-- 남의 요청은 보이지도, 제출할 수도 없다
SELECT pg_temp.login('00000000-0000-4000-a000-000000000ca2');
SELECT is((SELECT count(*)::INT FROM social_verification_requests), 0, '남의 요청은 보이지 않는다');
SELECT is(submit_social_verification((SELECT (v->>'request_id')::UUID FROM r WHERE k = 'first'))->>'code', 'REQUEST_NOT_FOUND',
  '남의 요청은 제출할 수 없다');
INSERT INTO r VALUES ('ben', request_social_verification('instagram'));

-- ---------------------------------------------------------------------
-- 2. 확인 요청(제출)
-- ---------------------------------------------------------------------
SELECT pg_temp.login('00000000-0000-4000-a000-000000000ca1');
SELECT ok((submit_social_verification((SELECT (v->>'request_id')::UUID FROM r WHERE k = 'first'))->>'ok')::BOOLEAN, '확인 요청');
SELECT ok((submit_social_verification((SELECT (v->>'request_id')::UUID FROM r WHERE k = 'first'))->>'ok')::BOOLEAN, '다시 눌러도 성공');
SELECT is((SELECT status FROM social_verification_requests WHERE id = (SELECT (v->>'request_id')::UUID FROM r WHERE k = 'first')),
  'pending', 'issued → pending');
INSERT INTO r VALUES ('tt', request_social_verification('tiktok'));
SELECT pg_temp.logout();

-- ---------------------------------------------------------------------
-- 3. 운영자 처리
-- ---------------------------------------------------------------------
SELECT is(admin_resolve_social_verification((SELECT (v->>'request_id')::UUID FROM r WHERE k = 'first'), NULL, 'approve')->>'code',
  'NOT_OPERATOR', '운영자 없음');
SELECT is(admin_resolve_social_verification((SELECT (v->>'request_id')::UUID FROM r WHERE k = 'first'),
  '00000000-0000-4000-a000-000000000ca4', 'approve')->>'code', 'NOT_OPERATOR', '회수된 운영자');
SELECT is(admin_resolve_social_verification((SELECT (v->>'request_id')::UUID FROM r WHERE k = 'first'),
  '00000000-0000-4000-a000-000000000ca3', 'maybe')->>'code', 'INVALID_DECISION', '잘못된 결정');
SELECT is(admin_resolve_social_verification((SELECT (v->>'request_id')::UUID FROM r WHERE k = 'tt'),
  '00000000-0000-4000-a000-000000000ca3', 'approve')->>'code', 'REQUEST_NOT_OPEN', '제출 전(issued)은 처리할 수 없다');
SELECT is(admin_resolve_social_verification((SELECT (v->>'request_id')::UUID FROM r WHERE k = 'first'),
  '00000000-0000-4000-a000-000000000ca3', 'reject', 'rude')->>'code', 'INVALID_REASON', '잘못된 거절 사유');
SELECT ok(NOT is_trust_verified('00000000-0000-4000-a000-000000000ca1'), '승인 전에는 호스트 자격 없음');
SELECT ok((admin_resolve_social_verification((SELECT (v->>'request_id')::UUID FROM r WHERE k = 'first'),
  '00000000-0000-4000-a000-000000000ca3', 'approve')->>'ok')::BOOLEAN, '승인');
SELECT is((SELECT verification FROM social_links WHERE user_id = '00000000-0000-4000-a000-000000000ca1' AND platform = 'instagram'),
  'verified_manual', '계정이 verified_manual이 된다');
SELECT ok(is_trust_verified('00000000-0000-4000-a000-000000000ca1'), '승인 뒤 호스트 자격');
SELECT is((SELECT row(status, handled_by IS NOT NULL, resolved_at IS NOT NULL)::TEXT FROM social_verification_requests
            WHERE id = (SELECT (v->>'request_id')::UUID FROM r WHERE k = 'first')), row('approved', true, true)::TEXT, '처리자와 시각 기록');
SELECT is((SELECT payload FROM notifications WHERE user_id = '00000000-0000-4000-a000-000000000ca1' AND type = 'social_verification_approved'),
  jsonb_build_object('request_id', (SELECT v->>'request_id' FROM r WHERE k = 'first'), 'platform', 'instagram'), '승인 알림');
SELECT is((SELECT email_state FROM notifications WHERE user_id = '00000000-0000-4000-a000-000000000ca1' AND type = 'social_verification_approved'),
  'pending', '승인 알림은 이메일로도 보낸다');
SELECT is(admin_resolve_social_verification((SELECT (v->>'request_id')::UUID FROM r WHERE k = 'first'),
  '00000000-0000-4000-a000-000000000ca3', 'reject', 'other')->>'code', 'REQUEST_NOT_OPEN', '끝난 요청은 다시 처리할 수 없다');

SELECT pg_temp.login('00000000-0000-4000-a000-000000000ca1');
SELECT is(request_social_verification('instagram')->>'code', 'ALREADY_VERIFIED', '인증된 계정은 코드를 다시 받지 않는다');
SELECT pg_temp.logout();

-- 거절
SELECT pg_temp.login('00000000-0000-4000-a000-000000000ca2');
SELECT ok((submit_social_verification((SELECT (v->>'request_id')::UUID FROM r WHERE k = 'ben'))->>'ok')::BOOLEAN, '다른 사용자 확인 요청');
SELECT pg_temp.logout();
SELECT ok((admin_resolve_social_verification((SELECT (v->>'request_id')::UUID FROM r WHERE k = 'ben'),
  '00000000-0000-4000-a000-000000000ca3', 'reject', 'code_not_found')->>'ok')::BOOLEAN, '거절');
SELECT is((SELECT row(status, reject_reason)::TEXT FROM social_verification_requests WHERE id = (SELECT (v->>'request_id')::UUID FROM r WHERE k = 'ben')),
  row('rejected', 'code_not_found')::TEXT, '거절 사유 기록');
SELECT is((SELECT payload->>'reason' FROM notifications WHERE user_id = '00000000-0000-4000-a000-000000000ca2' AND type = 'social_verification_rejected'),
  'code_not_found', '거절 알림에 사유');
SELECT is((SELECT verification FROM social_links WHERE user_id = '00000000-0000-4000-a000-000000000ca2'), 'unverified', '거절하면 계정은 그대로');
SELECT pg_temp.login('00000000-0000-4000-a000-000000000ca2');
SELECT ok((SELECT (request_social_verification('instagram')->>'created')::BOOLEAN), '거절 뒤에는 새 코드를 받는다');
SELECT pg_temp.logout();

-- ---------------------------------------------------------------------
-- 4. 만료와 계정 ID 변경
-- ---------------------------------------------------------------------
SELECT pg_temp.login('00000000-0000-4000-a000-000000000ca1');
SELECT ok((submit_social_verification((SELECT (v->>'request_id')::UUID FROM r WHERE k = 'tt'))->>'ok')::BOOLEAN, 'TikTok 확인 요청');
SELECT pg_temp.logout();
UPDATE social_verification_requests SET expires_at = NOW() - INTERVAL '1 minute'
 WHERE id = (SELECT (v->>'request_id')::UUID FROM r WHERE k = 'tt');
SELECT is(admin_resolve_social_verification((SELECT (v->>'request_id')::UUID FROM r WHERE k = 'tt'),
  '00000000-0000-4000-a000-000000000ca3', 'approve')->>'code', 'CODE_EXPIRED', '만료된 요청은 승인할 수 없다');
SELECT pg_temp.login('00000000-0000-4000-a000-000000000ca1');
SELECT is(submit_social_verification((SELECT (v->>'request_id')::UUID FROM r WHERE k = 'tt'))->>'code', 'CODE_EXPIRED', '만료된 코드는 제출할 수 없다');
INSERT INTO r VALUES ('tt2', request_social_verification('tiktok'));
SELECT ok((SELECT (v->>'created')::BOOLEAN FROM r WHERE k = 'tt2'), '만료 뒤에는 새 코드');
SELECT is((SELECT status FROM social_verification_requests WHERE id = (SELECT (v->>'request_id')::UUID FROM r WHERE k = 'tt')),
  'cancelled', '만료된 이전 요청은 취소로 정리');
SELECT ok((submit_social_verification((SELECT (v->>'request_id')::UUID FROM r WHERE k = 'tt2'))->>'ok')::BOOLEAN, '새 코드로 확인 요청');
-- 계정 ID를 바꾸면 열린 요청이 취소된다
SELECT ok((upsert_social_link('tiktok', 'anna.new', true)->>'ok')::BOOLEAN, '계정 ID 변경');
SELECT is((SELECT status FROM social_verification_requests WHERE id = (SELECT (v->>'request_id')::UUID FROM r WHERE k = 'tt2')),
  'cancelled', '계정 ID를 바꾸면 열린 요청 취소');
SELECT ok((upsert_social_link('instagram', 'anna.kr', true)->>'ok')::BOOLEAN, '같은 ID로 다시 저장');
SELECT is((SELECT verification FROM social_links WHERE user_id = '00000000-0000-4000-a000-000000000ca1' AND platform = 'instagram'),
  'verified_manual', '같은 ID면 인증 유지');
SELECT pg_temp.logout();

-- 승인 직전에 계정 ID가 바뀐 경우(경쟁): LINK_CHANGED
INSERT INTO r VALUES ('race', NULL);
SELECT pg_temp.login('00000000-0000-4000-a000-000000000ca1');
UPDATE r SET v = request_social_verification('tiktok') WHERE k = 'race';
SELECT ok((submit_social_verification((SELECT (v->>'request_id')::UUID FROM r WHERE k = 'race'))->>'ok')::BOOLEAN, '새 ID로 확인 요청');
SELECT pg_temp.logout();
UPDATE social_links SET handle = 'someone.else' WHERE user_id = '00000000-0000-4000-a000-000000000ca1' AND platform = 'tiktok';
SELECT is(admin_resolve_social_verification((SELECT (v->>'request_id')::UUID FROM r WHERE k = 'race'),
  '00000000-0000-4000-a000-000000000ca3', 'approve')->>'code', 'LINK_CHANGED', '계정 ID가 다르면 승인하지 않는다');
SELECT is((SELECT verification FROM social_links WHERE user_id = '00000000-0000-4000-a000-000000000ca1' AND platform = 'tiktok'),
  'unverified', '다른 계정을 인증하지 않는다');

-- 계정을 지우면 요청도 지워진다
SELECT pg_temp.login('00000000-0000-4000-a000-000000000ca1');
SELECT ok((remove_social_link('tiktok')->>'ok')::BOOLEAN, '계정 삭제');
SELECT is((SELECT count(*)::INT FROM social_verification_requests WHERE platform = 'tiktok'), 0, '그 계정의 요청도 지워진다');
SELECT pg_temp.logout();

-- ---------------------------------------------------------------------
-- 5. 권한
-- ---------------------------------------------------------------------
SELECT ok(has_function_privilege('authenticated', 'request_social_verification(text)', 'EXECUTE'), '사용자: 코드 발급');
SELECT ok(has_function_privilege('authenticated', 'submit_social_verification(uuid)', 'EXECUTE'), '사용자: 확인 요청');
SELECT ok(NOT has_function_privilege('anon', 'request_social_verification(text)', 'EXECUTE'), 'anon: 코드 발급 불가');
SELECT ok(NOT has_function_privilege('anon', 'submit_social_verification(uuid)', 'EXECUTE'), 'anon: 확인 요청 불가');
SELECT ok(NOT has_function_privilege('authenticated', 'admin_resolve_social_verification(uuid, uuid, text, text)', 'EXECUTE'), '사용자: 처리 불가');
SELECT ok(has_function_privilege('service_role', 'admin_resolve_social_verification(uuid, uuid, text, text)', 'EXECUTE'), 'service_role: 처리');
SELECT ok(NOT has_table_privilege('anon', 'social_verification_requests', 'SELECT'), 'anon: 요청 읽기 불가');
SELECT ok(NOT has_table_privilege('authenticated', 'social_verification_requests', 'INSERT'), '사용자: 요청 직접 쓰기 불가');
SELECT ok(NOT has_function_privilege('authenticated', 'new_verification_code()', 'EXECUTE'), '내부 함수: 코드 생성');

SELECT * FROM finish();
ROLLBACK;
