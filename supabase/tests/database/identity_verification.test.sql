-- JT-504 본인 인증(Veriff, D-5) 검증 (pgTAP). 시드에 의존하지 않는다. 끝에 롤백한다.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;

SELECT no_plan();

-- i1: 인증하는 사람, i2: 다른 사람, i3: 정지, i4: 탈퇴 예정
INSERT INTO auth.users (id, aud, role, email)
SELECT ('00000000-0000-4000-a000-000000000ea' || n)::UUID, 'authenticated', 'authenticated', 'i' || n || '@test.local'
  FROM generate_series(1, 4) n;
UPDATE users SET is_suspended = TRUE WHERE id = '00000000-0000-4000-a000-000000000ea3';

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
-- 1. 권한: 서버(service role)만
-- ---------------------------------------------------------------------
SELECT ok(NOT has_function_privilege('authenticated', 'start_identity_verification(uuid,text,text)', 'EXECUTE'), '세션 기록은 사용자 호출 불가');
SELECT ok(NOT has_function_privilege('authenticated', 'record_identity_decision(text,text,text)', 'EXECUTE'), '결정 기록은 사용자 호출 불가');
SELECT ok(NOT has_function_privilege('anon', 'record_identity_decision(text,text,text)', 'EXECUTE'), 'anon 호출 불가');
SELECT ok(has_function_privilege('service_role', 'record_identity_decision(text,text,text)', 'EXECUTE'), 'service_role 호출 가능');
SELECT ok(NOT has_table_privilege('authenticated', 'identity_verification_sessions', 'INSERT'), '세션 표에 직접 쓰기 불가');
SELECT ok(NOT has_table_privilege('authenticated', 'identity_verification_sessions', 'UPDATE'), '세션 표 직접 수정 불가');

-- ---------------------------------------------------------------------
-- 2. 세션 기록
-- ---------------------------------------------------------------------
SELECT is(start_identity_verification('00000000-0000-4000-a000-000000000ea1', 'veriff', 'sess-1'), '{"ok": true}'::JSONB, '세션 기록');
SELECT is(start_identity_verification('00000000-0000-4000-a000-000000000ea1', 'veriff', 'sess-1'), '{"ok": true}'::JSONB, '같은 세션을 다시 기록해도 ok');
SELECT is((SELECT count(*)::INT FROM identity_verification_sessions WHERE provider_session_id = 'sess-1'), 1, '행은 하나');
SELECT is(start_identity_verification('00000000-0000-4000-a000-000000000ea1', 'veriff', '')->>'code', 'INVALID_INPUT', '빈 세션 id');
SELECT is(start_identity_verification('00000000-0000-4000-a000-0000000000ff', 'veriff', 'x')->>'code', 'USER_NOT_FOUND', '없는 사용자');
SELECT is(start_identity_verification('00000000-0000-4000-a000-000000000ea3', 'veriff', 'x')->>'code', 'ACCOUNT_SUSPENDED', '정지된 사용자');
SELECT start_identity_verification('00000000-0000-4000-a000-000000000ea2', 'veriff', 'sess-2');

-- 본인 세션만 읽힌다
SELECT pg_temp.login('00000000-0000-4000-a000-000000000ea1');
SELECT is((SELECT array_agg(provider_session_id ORDER BY provider_session_id) FROM identity_verification_sessions), ARRAY['sess-1'], '본인 세션만 보인다');
SELECT pg_temp.logout();

-- ---------------------------------------------------------------------
-- 3. 결정 기록
-- ---------------------------------------------------------------------
SELECT is(record_identity_decision('veriff', 'nope', 'approved')->>'code', 'REQUEST_NOT_FOUND', '모르는 세션');
SELECT is(record_identity_decision('veriff', 'sess-1', 'submitted')->>'code', 'INVALID_INPUT', '모르는 상태');
SELECT is(record_identity_decision('other', 'sess-1', 'approved')->>'code', 'REQUEST_NOT_FOUND', '다른 사업자의 같은 id는 다른 세션');

SELECT is(record_identity_decision('veriff', 'sess-1', 'resubmission_requested'), '{"ok": true, "verified": false}'::JSONB, '다시 제출 요청');
SELECT is((SELECT status FROM identity_verification_sessions WHERE provider_session_id = 'sess-1'), 'resubmission_requested', '상태 기록');
SELECT ok(NOT is_trust_verified('00000000-0000-4000-a000-000000000ea1'), '아직 호스트 자격 없음');

SELECT is(record_identity_decision('veriff', 'sess-1', 'approved'), '{"ok": true, "verified": true}'::JSONB, '승인');
SELECT is((SELECT method || '/' || provider FROM identity_verifications WHERE user_id = '00000000-0000-4000-a000-000000000ea1'),
          'id_document/veriff', '결과는 방법과 사업자만');
SELECT ok(is_trust_verified('00000000-0000-4000-a000-000000000ea1'), '승인되면 호스트 자격');
SELECT is(record_identity_decision('veriff', 'sess-1', 'approved'), '{"ok": true, "verified": true}'::JSONB, '같은 결정 재전송도 ok');
SELECT is((SELECT count(*)::INT FROM identity_verifications WHERE user_id = '00000000-0000-4000-a000-000000000ea1'), 1, '인증 행은 하나');
SELECT is(record_identity_decision('veriff', 'sess-1', 'declined')->>'verified', 'true', '승인 뒤 다른 상태가 와도 인증은 남는다');
SELECT is((SELECT status FROM identity_verification_sessions WHERE provider_session_id = 'sess-1'), 'approved', '승인된 세션 상태는 바뀌지 않는다');

SELECT is(record_identity_decision('veriff', 'sess-2', 'declined'), '{"ok": true, "verified": false}'::JSONB, '거절');
SELECT ok(NOT EXISTS (SELECT 1 FROM identity_verifications WHERE user_id = '00000000-0000-4000-a000-000000000ea2'), '거절이면 인증 없음');

-- ---------------------------------------------------------------------
-- 4. 탈퇴하면 세션 기록도 지운다
-- ---------------------------------------------------------------------
SELECT start_identity_verification('00000000-0000-4000-a000-000000000ea4', 'veriff', 'sess-4');
SELECT is((delete_account('00000000-0000-4000-a000-000000000ea4')->>'ok')::BOOLEAN, TRUE, '탈퇴');
SELECT ok(NOT EXISTS (SELECT 1 FROM identity_verification_sessions WHERE user_id = '00000000-0000-4000-a000-000000000ea4'), '세션 기록 삭제');
SELECT is(record_identity_decision('veriff', 'sess-4', 'approved')->>'code', 'REQUEST_NOT_FOUND', '탈퇴 뒤 온 결정은 버린다');
SELECT is(start_identity_verification('00000000-0000-4000-a000-000000000ea4', 'veriff', 'sess-5')->>'code', 'ACCOUNT_DELETED', '탈퇴한 사람은 시작 불가');

SELECT * FROM finish();
ROLLBACK;
