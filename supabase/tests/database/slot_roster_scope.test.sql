-- slot_roster 행 범위(03 3.1, 7절 P-1): 모임을 볼 수 있는 사람만 그 참가자를 본다(slots_read와 같은 조건).
-- open·confirmed·full은 누구나(비로그인 포함, D-2), 취소·완료 모임은 호스트와 그 모임에 참가 행이 있는 사람만. 끝에 롤백한다.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
\ir ../helpers/seed-fixture.psql

SELECT no_plan();

CREATE SCHEMA tests;
GRANT USAGE ON SCHEMA tests TO anon, authenticated;

CREATE FUNCTION tests.act_as(p_role TEXT, p_uid UUID DEFAULT NULL) RETURNS VOID
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims',
    CASE WHEN p_role = 'postgres' THEN '' ELSE json_build_object('sub', p_uid, 'role', p_role)::TEXT END, TRUE);
  PERFORM set_config('role', p_role, TRUE);
END $$;

-- 이 파일의 모임별로 보이는 참가 행 수
CREATE FUNCTION tests.visible(p_slot UUID) RETURNS INT
LANGUAGE sql AS $$ SELECT count(*)::INT FROM slot_roster WHERE slot_id = p_slot $$;

GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA tests TO anon, authenticated;

-- 사용자: h(호스트), g(체크인한 게스트), c(그 모임을 나간 사람), x(관계없는 사람)
INSERT INTO auth.users (id, aud, role, email)
SELECT ('00000000-0000-4000-a000-0000000e00' || n)::UUID, 'authenticated', 'authenticated', 'roster-' || n || '@test.local'
  FROM unnest(ARRAY['01','02','03','04']) n;
UPDATE users SET nationality = 'US', age_group = '30s', gender = 'female', languages = '{en}',
                 adult_confirmed_at = NOW(), legal_version = legal_version(), is_onboarded = TRUE
 WHERE email LIKE 'roster-%@test.local';

-- O: 열린 모임(내일), D: 완료된 모임(어제), X: 취소된 모임(내일)
INSERT INTO slots (id, host_id, category_code, venue_id, title, start_time, end_time, status,
                   min_participants, max_participants, cancel_deadline, checkin_method, confirm_deadline, venue_source)
VALUES
  ('00000000-0000-4000-8000-0000000e0a01', '00000000-0000-4000-a000-0000000e0001', 'dining_meal',
   '00000000-0000-4000-8000-000000000201', 'roster-open', NOW() + INTERVAL '1 day', NOW() + INTERVAL '1 day 90 minutes',
   'open', 2, 6, NOW() + INTERVAL '22 hours', 'venue_qr', NOW() + INTERVAL '23 hours', 'partner'),
  ('00000000-0000-4000-8000-0000000e0a02', '00000000-0000-4000-a000-0000000e0001', 'dining_meal',
   '00000000-0000-4000-8000-000000000201', 'roster-done', NOW() - INTERVAL '1 day', NOW() - INTERVAL '22 hours',
   'completed', 2, 6, NOW() - INTERVAL '26 hours', 'venue_qr', NOW() - INTERVAL '25 hours', 'partner'),
  ('00000000-0000-4000-8000-0000000e0a03', '00000000-0000-4000-a000-0000000e0001', 'dining_meal',
   '00000000-0000-4000-8000-000000000201', 'roster-cancelled', NOW() + INTERVAL '2 days', NOW() + INTERVAL '2 days 90 minutes',
   'cancelled', 2, 6, NOW() + INTERVAL '46 hours', 'venue_qr', NOW() + INTERVAL '47 hours', 'partner');
INSERT INTO participants (slot_id, user_id, role, status, during)
SELECT s.id, v.uid::UUID, v.role, v.status, tstzrange(s.start_time, s.end_time)
  FROM slots s
  JOIN (VALUES
    ('00000000-0000-4000-8000-0000000e0a01', '00000000-0000-4000-a000-0000000e0001', 'host', 'joined'),
    ('00000000-0000-4000-8000-0000000e0a01', '00000000-0000-4000-a000-0000000e0002', 'guest', 'joined'),
    ('00000000-0000-4000-8000-0000000e0a02', '00000000-0000-4000-a000-0000000e0001', 'host', 'checked_in'),
    ('00000000-0000-4000-8000-0000000e0a02', '00000000-0000-4000-a000-0000000e0002', 'guest', 'checked_in'),
    ('00000000-0000-4000-8000-0000000e0a02', '00000000-0000-4000-a000-0000000e0003', 'guest', 'cancelled')
  ) v(slot, uid, role, status) ON s.id = v.slot::UUID;
-- 취소된 모임은 RLS 경계만 보려고 활성 참가 행을 남겨 둔다(실제로는 취소 시 함께 정리된다)
INSERT INTO participants (slot_id, user_id, role, status, during)
SELECT id, '00000000-0000-4000-a000-0000000e0002', 'guest', 'joined', tstzrange(start_time, end_time)
  FROM slots WHERE id = '00000000-0000-4000-8000-0000000e0a03';

-- ---------------------------------------------------------------------
-- 비로그인: 열린 모임만
-- ---------------------------------------------------------------------
SELECT tests.act_as('anon');
SELECT is(tests.visible('00000000-0000-4000-8000-0000000e0a01'), 2, 'anon: 열린 모임의 참가자는 보인다(D-2)');
SELECT is(tests.visible('00000000-0000-4000-8000-0000000e0a02'), 0, 'anon: 완료된 모임의 참가자는 안 보인다');
SELECT is(tests.visible('00000000-0000-4000-8000-0000000e0a03'), 0, 'anon: 취소된 모임의 참가자는 안 보인다');
SELECT is((SELECT count(*)::INT FROM slot_roster WHERE user_id = '00000000-0000-4000-a000-0000000e0002'), 1,
  'anon: 한 사람의 행은 볼 수 있는 모임 것만(참여 이력을 모을 수 없다)');

-- ---------------------------------------------------------------------
-- 관계없는 로그인 사용자: 비로그인과 같다
-- ---------------------------------------------------------------------
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-0000000e0004');
SELECT is(tests.visible('00000000-0000-4000-8000-0000000e0a01'), 2, '관계없는 사용자: 열린 모임은 보인다');
SELECT is(tests.visible('00000000-0000-4000-8000-0000000e0a02'), 0, '관계없는 사용자: 완료된 모임은 안 보인다');
SELECT is(tests.visible('00000000-0000-4000-8000-0000000e0a03'), 0, '관계없는 사용자: 취소된 모임은 안 보인다');

-- ---------------------------------------------------------------------
-- 호스트·참가자: 자기 모임은 상태와 관계없이 보인다(slots_read와 같다)
-- ---------------------------------------------------------------------
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-0000000e0001');
SELECT is(tests.visible('00000000-0000-4000-8000-0000000e0a02'), 2, '호스트: 완료된 자기 모임의 참가자를 본다');
SELECT is(tests.visible('00000000-0000-4000-8000-0000000e0a03'), 1, '호스트: 취소된 자기 모임의 참가자를 본다');
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-0000000e0002');
SELECT is(tests.visible('00000000-0000-4000-8000-0000000e0a02'), 2, '게스트: 완료된 모임의 참가자를 본다');
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-0000000e0003');
SELECT is(tests.visible('00000000-0000-4000-8000-0000000e0a02'), 2,
  '그 모임을 나간 사람: slots_read처럼 모임과 남은 참가자를 본다(자기 행은 활성이 아니라 빠진다)');

-- 같은 사용자에게 slots와 slot_roster의 범위가 같다
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-0000000e0004');
SELECT is_empty(
  $$SELECT slot_id FROM slot_roster WHERE slot_id NOT IN (SELECT id FROM slots)$$,
  '관계없는 사용자: 볼 수 없는 모임의 참가자는 하나도 없다');
SELECT tests.act_as('anon');
SELECT is_empty(
  $$SELECT slot_id FROM slot_roster WHERE slot_id NOT IN (SELECT id FROM slots)$$,
  'anon: 볼 수 없는 모임의 참가자는 하나도 없다');

-- ---------------------------------------------------------------------
-- 쓰기 권한 없음(P-2). 조인 뷰라 쓰기는 권한 확인 전에 55000으로 막히므로 GRANT를 직접 본다
-- ---------------------------------------------------------------------
SELECT tests.act_as('postgres');
SELECT ok(NOT has_table_privilege(r, 'slot_roster', p), r || ': slot_roster ' || p || ' 권한 없음')
  FROM unnest(ARRAY['anon', 'authenticated', 'service_role']) r,
       unnest(ARRAY['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p;
SELECT ok(has_table_privilege(r, 'slot_roster', 'SELECT'), r || ': slot_roster 읽기 가능')
  FROM unnest(ARRAY['anon', 'authenticated', 'service_role']) r;
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-0000000e0004');
SELECT throws_ok($$UPDATE slot_roster SET gender = 'male'$$, '55000', NULL, 'authenticated: slot_roster는 수정할 수 없다');

SELECT tests.act_as('postgres');
SELECT * FROM finish();
ROLLBACK;
