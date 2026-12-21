-- JT-801 운영자 역할·감사 로그 검증 (pgTAP). 실행: pnpm test:db. 끝에 롤백한다.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;

SELECT no_plan();

-- o1: 운영자, o2: 일반 사용자, o3: 회수된 운영자
INSERT INTO auth.users (id, aud, role, email) VALUES
  ('00000000-0000-4000-a000-0000000000f1', 'authenticated', 'authenticated', 'o1@test.local'),
  ('00000000-0000-4000-a000-0000000000f2', 'authenticated', 'authenticated', 'o2@test.local'),
  ('00000000-0000-4000-a000-0000000000f3', 'authenticated', 'authenticated', 'o3@test.local');
INSERT INTO operators (user_id) VALUES ('00000000-0000-4000-a000-0000000000f1');
INSERT INTO operators (user_id, granted_by, revoked_at)
  VALUES ('00000000-0000-4000-a000-0000000000f3', '00000000-0000-4000-a000-0000000000f1', NOW());

CREATE FUNCTION pg_temp.act_as(p_role TEXT, p_sub UUID) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims',
    CASE WHEN p_sub IS NULL THEN json_build_object('role', p_role) ELSE json_build_object('sub', p_sub, 'role', p_role) END::TEXT, TRUE);
  PERFORM set_config('role', p_role, TRUE);
END $$;

-- 1. 클라이언트는 두 표를 읽지도 쓰지도 못하고, 감사 함수도 부를 수 없다
SELECT pg_temp.act_as('authenticated', '00000000-0000-4000-a000-0000000000f1');
SELECT throws_ok($$SELECT * FROM operators$$, '42501', NULL, 'authenticated: operators 읽기 불가');
SELECT throws_ok($$INSERT INTO operators (user_id) VALUES (auth.uid())$$, '42501', NULL, 'authenticated: 스스로 운영자 등록 불가');
SELECT throws_ok($$SELECT * FROM admin_audit_log$$, '42501', NULL, 'authenticated: 감사 로그 읽기 불가');
SELECT throws_ok($$SELECT log_admin_action(auth.uid(), 'session.mfa_verified', 'ok')$$, '42501', NULL, 'authenticated: log_admin_action 호출 불가');
SELECT pg_temp.act_as('anon', NULL);
SELECT throws_ok($$SELECT * FROM operators$$, '42501', NULL, 'anon: operators 읽기 불가');
SELECT throws_ok($$SELECT am_i_operator()$$, '42501', NULL, 'anon: am_i_operator 호출 불가');

-- 2. am_i_operator: 자기 자신만, 회수되면 false
SELECT pg_temp.act_as('authenticated', '00000000-0000-4000-a000-0000000000f1');
SELECT is(am_i_operator(), TRUE, '운영자 본인은 true');
SELECT pg_temp.act_as('authenticated', '00000000-0000-4000-a000-0000000000f2');
SELECT is(am_i_operator(), FALSE, '일반 사용자는 false');
SELECT pg_temp.act_as('authenticated', '00000000-0000-4000-a000-0000000000f3');
SELECT is(am_i_operator(), FALSE, '회수된 운영자는 false');

-- 3. log_admin_action: 활성 운영자만 기록된다
SELECT pg_temp.act_as('service_role', NULL);
SELECT is(log_admin_action('00000000-0000-4000-a000-0000000000f1', 'session.mfa_verified', 'ok') ->> 'ok', 'true', '운영자 행동 기록');
SELECT is(log_admin_action('00000000-0000-4000-a000-0000000000f1', 'report.resolve', 'REQUEST_NOT_OPEN',
  'report', '00000000-0000-4000-a000-000000000099', '{"decision": "dismissed"}') ->> 'ok', 'true', '실패 결과와 대상도 기록');
SELECT is(log_admin_action('00000000-0000-4000-a000-0000000000f2', 'session.mfa_verified', 'ok') ->> 'code', 'NOT_OPERATOR', '일반 사용자 id는 거부');
SELECT is(log_admin_action('00000000-0000-4000-a000-0000000000f3', 'session.mfa_verified', 'ok') ->> 'code', 'NOT_OPERATOR', '회수된 운영자 id는 거부');
SELECT is(log_admin_action(NULL, 'session.mfa_verified', 'ok') ->> 'code', 'NOT_OPERATOR', 'NULL 운영자 거부');
SELECT is(log_admin_action('00000000-0000-4000-a000-0000000000f1', 'Bad Action', 'ok') ->> 'code', 'INVALID_INPUT', '행동 형식 검사');
SELECT is(log_admin_action('00000000-0000-4000-a000-0000000000f1', 'session.mfa_verified', 'not ok') ->> 'code', 'INVALID_INPUT', '결과 형식 검사');
SELECT is(log_admin_action('00000000-0000-4000-a000-0000000000f1', 'session.mfa_verified', 'ok', NULL, NULL, '[]') ->> 'code', 'INVALID_INPUT', 'detail은 객체만');
SELECT is((SELECT count(*)::INT FROM admin_audit_log WHERE operator_id = '00000000-0000-4000-a000-0000000000f1'), 2, '두 건만 남았다');
SELECT is((SELECT result FROM admin_audit_log WHERE action = 'report.resolve' AND operator_id = '00000000-0000-4000-a000-0000000000f1'),
  'REQUEST_NOT_OPEN', '결과 코드 보존');

-- 4. 감사 로그는 추가만: service role도 직접 쓰거나 고치거나 지울 수 없다
SELECT throws_ok($$INSERT INTO admin_audit_log (operator_id, action, result) VALUES ('00000000-0000-4000-a000-0000000000f1', 'x.y', 'ok')$$,
  '42501', NULL, 'service_role: 직접 추가 불가');
SELECT throws_ok($$UPDATE admin_audit_log SET result = 'ok'$$, '42501', NULL, 'service_role: 수정 불가');
SELECT throws_ok($$DELETE FROM admin_audit_log$$, '42501', NULL, 'service_role: 삭제 불가');

-- 5. 계정이 지워져도 감사 기록은 남는다
SELECT pg_temp.act_as('postgres', NULL);
RESET role;
DELETE FROM auth.users WHERE id = '00000000-0000-4000-a000-0000000000f1';
SELECT is((SELECT count(*)::INT FROM operators WHERE user_id = '00000000-0000-4000-a000-0000000000f1'), 0, '운영자 행은 계정과 함께 지워진다');
SELECT is((SELECT count(*)::INT FROM admin_audit_log WHERE operator_id = '00000000-0000-4000-a000-0000000000f1'), 2, '감사 기록은 남는다');

SELECT * FROM finish();
ROLLBACK;
