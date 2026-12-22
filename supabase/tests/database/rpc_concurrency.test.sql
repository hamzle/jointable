-- JT-902 동시 합류 테스트 (pgTAP + dblink). 실행: pnpm test:db.
-- 서로 다른 DB 연결 두 개(a, b)가 같은 모임의 마지막 자리에 join_slot을 부른다.
-- 다른 연결이 보려면 픽스처가 커밋되어야 하므로 setup 연결로 넣고 마지막에 지운다(시작할 때도 지운다).
-- 연결 주소는 pg_prove가 접속한 주소(inet_server_addr)이고, 비밀번호는 로컬 Supabase 기본값이다.
-- 시드에 의존하지 않는다: 커밋하는 픽스처에 전용 장소(…c000-0000000009c0)를 직접 넣고 지운다(공용 픽스처는 트랜잭션 안이라
-- 다른 연결에서 보이지 않는다). 그 비밀번호로 접속할 수 없는 DB(스테이징 등)에서는 실패 대신 건너뛰었다고 보고한다.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS dblink WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;

SELECT no_plan();

CREATE SCHEMA tests;
\ir ../helpers/invariants.psql

-- 픽스처 id: 사용자 …0000009a0~9a3, 모임 …0000009b0~9b5, 장소 …0000009c0
-- 접속에 성공하면 true. 실패(비밀번호가 다른 DB, 소켓 접속 등)하면 false
CREATE FUNCTION tests.try_conn(p_name TEXT) RETURNS BOOLEAN LANGUAGE plpgsql AS $$
BEGIN
  IF inet_server_addr() IS NULL THEN
    RETURN FALSE;
  END IF;
  PERFORM dblink_connect(p_name, format('host=%s port=%s dbname=%s user=postgres password=postgres',
                                        host(inet_server_addr()), inet_server_port(), current_database()));
  RETURN TRUE;
EXCEPTION WHEN OTHERS THEN
  RETURN FALSE;
END $$;

CREATE FUNCTION tests.cleanup_sql() RETURNS TEXT LANGUAGE sql AS $$ SELECT $q$
  DELETE FROM notifications WHERE user_id::TEXT LIKE '00000000-0000-4000-a000-0000000009a_';
  DELETE FROM participants WHERE slot_id::TEXT LIKE '00000000-0000-4000-c000-0000000009b_';
  DELETE FROM slots WHERE id::TEXT LIKE '00000000-0000-4000-c000-0000000009b_';
  DELETE FROM venues WHERE id = '00000000-0000-4000-c000-0000000009c0';
  DELETE FROM auth.users WHERE id::TEXT LIKE '00000000-0000-4000-a000-0000000009a_';
$q$ $$;

-- 사용자로 실행할 트랜잭션을 연다(RLS·auth.uid()가 그 사용자 기준)
CREATE FUNCTION tests.begin_as(p_conn TEXT, p_uid UUID) RETURNS VOID LANGUAGE sql AS $$
  SELECT dblink_exec(p_conn, 'BEGIN');
  SELECT dblink_exec(p_conn, format('SET LOCAL request.jwt.claims = %L; SET LOCAL ROLE authenticated',
    json_build_object('sub', p_uid, 'role', 'authenticated')));
$$;

CREATE FUNCTION tests.join_sql(p_slot UUID) RETURNS TEXT LANGUAGE sql AS $$
  SELECT format('SELECT public.join_slot(%L::UUID)::TEXT', p_slot)
$$;

CREATE FUNCTION tests.result(p_conn TEXT) RETURNS JSONB LANGUAGE sql AS $$
  SELECT r::JSONB FROM dblink_get_result(p_conn) AS t(r TEXT)
$$;

-- 활성 참가 수(커밋된 값). 이 세션은 READ COMMITTED라 문장마다 다른 연결의 커밋을 본다
CREATE FUNCTION tests.active(p_slot UUID) RETURNS INT LANGUAGE sql AS $$
  SELECT COUNT(*)::INT FROM participants WHERE slot_id = p_slot AND status IN ('joined','checked_in')
$$;

SELECT tests.try_conn('setup') AND tests.try_conn('a') AND tests.try_conn('b') AS dblink_ok \gset
\if :dblink_ok
SELECT dblink_exec('setup', tests.cleanup_sql());

-- 사용자 h(호스트), x(먼저 앉은 게스트), a, b. 모임 6개: 하루 간격, 각 90분, max 3
SELECT dblink_exec('setup', $q$
  INSERT INTO venues (id, venue_type, source, verification_status, name_ko, name_en, area_code, address,
                      latitude, longitude, max_concurrent_slots)
  VALUES ('00000000-0000-4000-c000-0000000009c0', 'restaurant', 'partner', 'approved', '동시성 테스트', 'Race test',
          'hongdae', 'test only', 37.556, 126.923, 2);
  INSERT INTO auth.users (id, aud, role, email)
  SELECT ('00000000-0000-4000-a000-0000000009a' || n)::UUID, 'authenticated', 'authenticated', 'race' || n || '@test.local'
    FROM generate_series(0, 3) n;
  UPDATE users SET nationality = 'US', age_group = '30s', gender = 'female', languages = '{en}',
                   adult_confirmed_at = NOW(), legal_version = legal_version(), is_onboarded = TRUE
   WHERE id::TEXT LIKE '00000000-0000-4000-a000-0000000009a_';
  INSERT INTO slots (id, host_id, category_code, venue_id, title, start_time, end_time,
                     min_participants, max_participants, cancel_deadline, checkin_method, confirm_deadline,
                     venue_source, joined_count, status)
  SELECT ('00000000-0000-4000-c000-0000000009b' || n)::UUID, '00000000-0000-4000-a000-0000000009a0', 'dining_meal',
         '00000000-0000-4000-c000-0000000009c0', 'race ' || n,
         date_trunc('hour', NOW()) + make_interval(days => 3 + n), date_trunc('hour', NOW()) + make_interval(days => 3 + n, mins => 90),
         2, 3, date_trunc('hour', NOW()) + make_interval(days => 3 + n, hours => -2), 'venue_qr',
         date_trunc('hour', NOW()) + make_interval(days => 3 + n, hours => -1), 'partner', 2, 'confirmed'
    FROM generate_series(0, 5) n;
  INSERT INTO participants (slot_id, user_id, role, during)
  SELECT s.id, u.uid, u.role, tstzrange(s.start_time, s.end_time)
    FROM slots s
   CROSS JOIN (VALUES ('00000000-0000-4000-a000-0000000009a0'::UUID, 'host'),
                      ('00000000-0000-4000-a000-0000000009a1'::UUID, 'guest')) u(uid, role)
   WHERE s.id::TEXT LIKE '00000000-0000-4000-c000-0000000009b_';
$q$);
SELECT is(tests.active('00000000-0000-4000-c000-0000000009b0'), 2, '준비: 자리 1개 남음(커밋됨)');

-- ---------------------------------------------------------------------
-- 1. 결정적 순서: a가 합류하고 커밋하기 전, b는 슬롯 행 잠금에서 기다린다
-- ---------------------------------------------------------------------
SELECT tests.begin_as('a', '00000000-0000-4000-a000-0000000009a2');
SELECT is((SELECT r::JSONB ->> 'ok' FROM dblink('a', tests.join_sql('00000000-0000-4000-c000-0000000009b0')) AS t(r TEXT)),
  'true', 'a: 마지막 자리 합류(아직 커밋 전)');

SELECT tests.begin_as('b', '00000000-0000-4000-a000-0000000009a3');
CREATE TEMP TABLE b_pid AS SELECT pid FROM dblink('b', 'SELECT pg_backend_pid()') AS t(pid INT);
SELECT is(dblink_send_query('b', tests.join_sql('00000000-0000-4000-c000-0000000009b0')), 1, 'b: 같은 자리에 합류 요청');

-- b가 잠금 대기에 들어갈 때까지 최대 5초 기다린다
DO $$
BEGIN
  FOR i IN 1..50 LOOP
    EXIT WHEN EXISTS (SELECT 1 FROM pg_stat_activity
                       WHERE pid = (SELECT pid FROM b_pid) AND wait_event_type = 'Lock');
    PERFORM pg_sleep(0.1);
  END LOOP;
END $$;
SELECT ok(EXISTS (SELECT 1 FROM pg_stat_activity WHERE pid = (SELECT pid FROM b_pid) AND wait_event_type = 'Lock'),
  'b는 a의 슬롯 행 잠금을 기다린다(FOR UPDATE)');
SELECT is(dblink_is_busy('b'), 1, 'b는 아직 끝나지 않았다');

SELECT dblink_exec('a', 'COMMIT');
SELECT is(tests.result('b') ->> 'code', 'SLOT_FULL', 'a가 커밋하자 b는 SLOT_FULL');
SELECT * FROM dblink_get_result('b') AS t(r TEXT);  -- 남은 결과(없음)를 비워야 다음 명령을 보낼 수 있다
SELECT dblink_exec('b', 'COMMIT');

SELECT is(tests.active('00000000-0000-4000-c000-0000000009b0'), 3, '활성 참가는 정원(3)을 넘지 않는다');
SELECT is((SELECT status FROM slots WHERE id = '00000000-0000-4000-c000-0000000009b0'), 'full', '모임은 full');
SELECT is((SELECT joined_count FROM slots WHERE id = '00000000-0000-4000-c000-0000000009b0'), 3, 'joined_count 3');
SELECT is((SELECT COUNT(*)::INT FROM participants WHERE slot_id = '00000000-0000-4000-c000-0000000009b0'
            AND user_id = '00000000-0000-4000-a000-0000000009a3'), 0, 'b의 참가 행은 없다');

-- ---------------------------------------------------------------------
-- 2. 동시에 보낸 요청: 모임 5개에서 매번 정확히 한 명만 성공하고 다른 한 명은 SLOT_FULL
-- ---------------------------------------------------------------------
CREATE TEMP TABLE race (slot_id UUID, a JSONB, b JSONB);
DO $$
DECLARE
  v_slot UUID;
  v_a JSONB;
  v_b JSONB;
BEGIN
  FOR n IN 1..5 LOOP
    v_slot := ('00000000-0000-4000-c000-0000000009b' || n)::UUID;
    PERFORM tests.begin_as('a', '00000000-0000-4000-a000-0000000009a2');
    PERFORM tests.begin_as('b', '00000000-0000-4000-a000-0000000009a3');
    -- 짝수 회차는 b를 먼저 보낸다
    IF n % 2 = 0 THEN
      PERFORM dblink_send_query('b', format('SELECT public.join_slot(%L::UUID)::TEXT; ', v_slot));
      PERFORM dblink_send_query('a', format('SELECT public.join_slot(%L::UUID)::TEXT; ', v_slot));
    ELSE
      PERFORM dblink_send_query('a', format('SELECT public.join_slot(%L::UUID)::TEXT; ', v_slot));
      PERFORM dblink_send_query('b', format('SELECT public.join_slot(%L::UUID)::TEXT; ', v_slot));
    END IF;
    -- 먼저 잠금을 얻은 쪽이 끝나면 커밋해야 다른 쪽이 진행한다
    LOOP
      EXIT WHEN dblink_is_busy('a') = 0 OR dblink_is_busy('b') = 0;
      PERFORM pg_sleep(0.02);
    END LOOP;
    IF dblink_is_busy('a') = 0 THEN
      v_a := tests.result('a');
      PERFORM dblink_get_result('a');  -- 남은 결과(없음)를 비운다
      PERFORM dblink_exec('a', 'COMMIT');
      v_b := tests.result('b');
      PERFORM dblink_get_result('b');
      PERFORM dblink_exec('b', 'COMMIT');
    ELSE
      v_b := tests.result('b');
      PERFORM dblink_get_result('b');
      PERFORM dblink_exec('b', 'COMMIT');
      v_a := tests.result('a');
      PERFORM dblink_get_result('a');
      PERFORM dblink_exec('a', 'COMMIT');
    END IF;
    INSERT INTO race VALUES (v_slot, v_a, v_b);
  END LOOP;
END $$;

SELECT is((SELECT COUNT(*)::INT FROM race
            WHERE ((a ->> 'ok')::BOOLEAN AND b ->> 'code' = 'SLOT_FULL')
               OR ((b ->> 'ok')::BOOLEAN AND a ->> 'code' = 'SLOT_FULL')), 5,
  '5회 모두 정확히 한 명만 성공, 다른 한 명은 SLOT_FULL');
SELECT is((SELECT COUNT(*)::INT FROM race r WHERE tests.active(r.slot_id) <> 3), 0, '어느 모임도 정원을 넘지 않는다');
SELECT is((SELECT COUNT(*)::INT FROM slots
            WHERE id IN (SELECT slot_id FROM race) AND (status <> 'full' OR joined_count <> 3)), 0,
  '모두 full, joined_count 3');

-- 불변식: 픽스처는 이 트랜잭션이 시작된 뒤 커밋되어 기본 범위(created_at >= NOW())에 들어간다
SELECT is_empty($$SELECT * FROM tests.invariant_violations()$$, '불변식: 동시 합류 후');

SELECT dblink_exec('setup', tests.cleanup_sql());
SELECT is((SELECT COUNT(*)::INT FROM slots WHERE id::TEXT LIKE '00000000-0000-4000-c000-0000000009b_'), 0, '정리: 픽스처 삭제');
SELECT dblink_disconnect('setup');
SELECT dblink_disconnect('a');
SELECT dblink_disconnect('b');
\else
SELECT skip('dblink로 같은 DB에 다시 접속할 수 없다(로컬 Supabase 기본 비밀번호가 아님). 동시 합류 테스트를 건너뛴다');
\endif

SELECT * FROM finish();
ROLLBACK;
