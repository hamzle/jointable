-- JT-403 rate limit 저장소 검증 (pgTAP). 실행: pnpm test:db. 끝에 롤백한다.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;

SELECT no_plan();

CREATE SCHEMA tests;
GRANT USAGE ON SCHEMA tests TO anon, authenticated, service_role;
CREATE FUNCTION tests.act_as(p_role TEXT) RETURNS VOID
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims',
    CASE WHEN p_role = 'postgres' THEN '' ELSE json_build_object('sub', gen_random_uuid(), 'role', p_role)::TEXT END, TRUE);
  PERFORM set_config('role', p_role, TRUE);
END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA tests TO anon, authenticated, service_role;

-- 1. 클라이언트는 테이블도 함수도 쓸 수 없다
SELECT tests.act_as('authenticated');
SELECT throws_ok($$SELECT * FROM rate_limits$$, '42501', NULL, 'authenticated: rate_limits 읽기 불가');
SELECT throws_ok($$INSERT INTO rate_limits VALUES ('x', NOW(), 1)$$, '42501', NULL, 'authenticated: rate_limits 쓰기 불가');
SELECT throws_ok($$SELECT hit_rate_limit('x', 5, 60)$$, '42501', NULL, 'authenticated: hit_rate_limit 호출 불가');
SELECT tests.act_as('anon');
SELECT throws_ok($$SELECT * FROM rate_limits$$, '42501', NULL, 'anon: rate_limits 읽기 불가');
SELECT throws_ok($$SELECT hit_rate_limit('x', 5, 60)$$, '42501', NULL, 'anon: hit_rate_limit 호출 불가');
SELECT tests.act_as('postgres');
SELECT ok(has_function_privilege('service_role', 'hit_rate_limit(text, integer, integer)', 'EXECUTE'),
  'service_role: hit_rate_limit 실행 권한');

-- 2. 창 안에서 max번까지 허용, 그다음은 거부
SELECT tests.act_as('service_role');
SELECT is((SELECT array_agg((hit_rate_limit('t:a', 3, 60) ->> 'allowed')::BOOLEAN ORDER BY g) FROM generate_series(1, 4) g),
  ARRAY[TRUE, TRUE, TRUE, FALSE], '3회까지 허용, 4번째 거부');
SELECT ok((hit_rate_limit('t:a', 3, 60) ->> 'retry_after_seconds')::INT BETWEEN 1 AND 60, '거부 시 남은 초(1~60)');
SELECT is(hit_rate_limit('t:a-other', 3, 60) ->> 'allowed', 'true', '다른 키는 따로 센다');

-- 3. 창이 지나면 다시 1부터
SELECT tests.act_as('postgres');
UPDATE rate_limits SET window_start = NOW() - INTERVAL '61 seconds' WHERE key = 't:a';
SELECT tests.act_as('service_role');
SELECT is(hit_rate_limit('t:a', 3, 60), '{"ok": true, "allowed": true, "retry_after_seconds": 0}'::JSONB, '창이 지나면 다시 허용');
SELECT tests.act_as('postgres');
SELECT is((SELECT hits FROM rate_limits WHERE key = 't:a'), 1, '창이 지나면 횟수가 1로 초기화');

-- 4. 잘못된 입력
SELECT tests.act_as('service_role');
SELECT is(hit_rate_limit('', 3, 60) ->> 'code', 'INVALID_INPUT', '빈 키');
SELECT is(hit_rate_limit(repeat('k', 201), 3, 60) ->> 'code', 'INVALID_INPUT', '201자 키');
SELECT is(hit_rate_limit('t:b', 0, 60) ->> 'code', 'INVALID_INPUT', 'max 0');
SELECT is(hit_rate_limit('t:b', 3, 0) ->> 'code', 'INVALID_INPUT', '창 0초');

SELECT * FROM finish();
ROLLBACK;
