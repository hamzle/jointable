-- JT-404b 호스트 자동 체크인 검증 (pgTAP). 실행: pnpm test:db. 끝에 롤백한다.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
-- 시드의 가상 숙소·장소(고정 id). 시드 없는 DB에서도 트랜잭션 안에서 만들고 끝에 롤백한다
\ir ../helpers/seed-fixture.psql

SELECT no_plan();

CREATE SCHEMA tests;
GRANT USAGE ON SCHEMA tests TO authenticated;
CREATE FUNCTION tests.login(p_id UUID) RETURNS VOID
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::TEXT, TRUE);
  PERFORM set_config('role', 'authenticated', TRUE);
END $$;
CREATE FUNCTION tests.logout() RETURNS VOID
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', '', TRUE);
  PERFORM set_config('role', 'postgres', TRUE);
END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA tests TO authenticated;

-- 사용자: 호스트 H, 게스트 G (min=2인 host_code 모임). 두 번째 호스트 H2는 확정 전 모임
INSERT INTO auth.users (id, aud, role, email) VALUES
  ('00000000-0000-4000-a000-0000000000a1', 'authenticated', 'authenticated', 'h@test.local'),
  ('00000000-0000-4000-a000-0000000000a2', 'authenticated', 'authenticated', 'g@test.local'),
  ('00000000-0000-4000-a000-0000000000a3', 'authenticated', 'authenticated', 'h2@test.local');
UPDATE users SET nationality = 'US', age_group = '30s', gender = 'female', languages = '{en}',
                 adult_confirmed_at = NOW(), legal_version = legal_version(), is_onboarded = TRUE
 WHERE id IN ('00000000-0000-4000-a000-0000000000a1', '00000000-0000-4000-a000-0000000000a2',
              '00000000-0000-4000-a000-0000000000a3');

INSERT INTO slots (id, host_id, category_code, venue_id, title, start_time, end_time, status,
                   min_participants, max_participants, cancel_deadline, checkin_method, confirm_deadline, venue_source)
VALUES ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-a000-0000000000a1', 'dining_meal',
        '00000000-0000-4000-8000-000000000302', 'confirmed', NOW() + INTERVAL '10 minutes', NOW() + INTERVAL '100 minutes',
        'confirmed', 2, 6, NOW(), 'host_code', NOW(), 'curated'),
       ('00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-a000-0000000000a3', 'dining_meal',
        '00000000-0000-4000-8000-000000000301', 'open', NOW() + INTERVAL '10 minutes', NOW() + INTERVAL '100 minutes',
        'open', 4, 6, NOW(), 'host_code', NOW(), 'curated');
INSERT INTO participants (slot_id, user_id, role, during) VALUES
  ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-a000-0000000000a1', 'host',
   tstzrange(NOW() + INTERVAL '10 minutes', NOW() + INTERVAL '100 minutes')),
  ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-a000-0000000000a2', 'guest',
   tstzrange(NOW() + INTERVAL '10 minutes', NOW() + INTERVAL '100 minutes')),
  ('00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-a000-0000000000a3', 'host',
   tstzrange(NOW() + INTERVAL '10 minutes', NOW() + INTERVAL '100 minutes'));

-- 1. 확정된 모임: 코드를 받으면 호스트가 체크인한다
SELECT tests.login('00000000-0000-4000-a000-0000000000a1');
CREATE TEMP TABLE r1 AS SELECT issue_checkin_code('00000000-0000-4000-8000-0000000000c1') AS r;
SELECT is((SELECT r ->> 'ok' FROM r1), 'true', '코드 발급 성공');
SELECT ok((SELECT r ->> 'code' FROM r1) ~ '^\d{6}$', '6자리 코드');
SELECT is((SELECT r ->> 'host_checked_in' FROM r1), 'true', '응답: 호스트 체크인됨');
SELECT tests.logout();
SELECT is((SELECT status FROM participants WHERE slot_id = '00000000-0000-4000-8000-0000000000c1'
            AND user_id = '00000000-0000-4000-a000-0000000000a1'), 'checked_in', '호스트 참가 상태 checked_in');
SELECT is((SELECT verified_visits FROM users WHERE id = '00000000-0000-4000-a000-0000000000a1'), 0,
  'BR-22: min(2) 미만이면 방문 인증 없음');

-- 2. 다시 발급해도 성공하고 호스트 상태는 그대로(두 번 체크인되지 않음)
SELECT tests.login('00000000-0000-4000-a000-0000000000a1');
CREATE TEMP TABLE r2 AS SELECT issue_checkin_code('00000000-0000-4000-8000-0000000000c1') AS r;
SELECT is((SELECT r ->> 'ok' FROM r2), 'true', '재발급 성공');
SELECT is((SELECT r ->> 'host_checked_in' FROM r2), 'true', '재발급: 여전히 체크인됨');
SELECT isnt((SELECT r ->> 'code' FROM r2), NULL, '재발급 코드');

-- 3. 게스트가 코드로 체크인하면 min(2) 도달: 호스트와 게스트 모두 +1 (BR-22 소급)
SELECT tests.login('00000000-0000-4000-a000-0000000000a2');
SELECT is(check_in_with_code('00000000-0000-4000-8000-0000000000c1', (SELECT r ->> 'code' FROM r2)) ->> 'checked_in_count', '2',
  '게스트 체크인, 체크인 인원 2');
SELECT tests.logout();
SELECT results_eq(
  $$SELECT verified_visits FROM users WHERE id IN ('00000000-0000-4000-a000-0000000000a1', '00000000-0000-4000-a000-0000000000a2') ORDER BY id$$,
  $$VALUES (1), (1)$$,
  'min 도달 시 호스트·게스트 모두 방문 인증 +1');

-- 4. 확정 전 모임: 코드는 발급되지만 호스트는 체크인되지 않는다
SELECT tests.login('00000000-0000-4000-a000-0000000000a3');
CREATE TEMP TABLE r3 AS SELECT issue_checkin_code('00000000-0000-4000-8000-0000000000c2') AS r;
SELECT is((SELECT r ->> 'ok' FROM r3), 'true', '확정 전: 코드 발급은 성공(G9, UI에서 숨김)');
SELECT is((SELECT r ->> 'host_checked_in' FROM r3), 'false', '확정 전: 호스트 체크인 안 됨');
SELECT tests.logout();
SELECT is((SELECT status FROM participants WHERE slot_id = '00000000-0000-4000-8000-0000000000c2'), 'joined',
  '확정 전: 참가 상태 joined');

-- 5. 호스트가 아니면 기존처럼 HOST_ONLY, 게스트는 체크인되지 않는다
SELECT tests.login('00000000-0000-4000-a000-0000000000a2');
SELECT is(issue_checkin_code('00000000-0000-4000-8000-0000000000c2') ->> 'code', 'HOST_ONLY', '게스트는 발급 불가');

-- 불변식 검사(JT-902)는 하지 않는다: 체크인만 보려고 인원·승인 요청을 맞추지 않고 직접 넣은 모임이 있다.

SELECT * FROM finish();
ROLLBACK;
