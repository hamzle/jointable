-- JT-209 교체(스왑) 회귀 테스트: join_slot(p_swap=true) (01 BR-04, 02 2.3).
-- 성공하면 기존 참가는 cancelled, 새 참가는 joined이고 두 모임의 인원·상태가 갱신된다.
-- 거절(SLOT_FULL·MULTIPLE_CONFLICTS·HOST_CANNOT_SWAP·ALREADY_CHECKED_IN_ELSEWHERE)이나 합류 실패면 기존 일정은 그대로다.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
-- 시드의 가상 숙소·장소(고정 id). 시드 없는 DB에서도 트랜잭션 안에서 만들고 끝에 롤백한다
\ir ../helpers/seed-fixture.psql

SELECT no_plan();

CREATE SCHEMA tests;
GRANT USAGE ON SCHEMA tests TO authenticated;

CREATE FUNCTION tests.act_as(p_role TEXT, p_uid UUID DEFAULT NULL) RETURNS VOID
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims',
    CASE WHEN p_role = 'postgres' THEN '' ELSE json_build_object('sub', p_uid, 'role', p_role)::TEXT END, TRUE);
  PERFORM set_config('role', p_role, TRUE);
END $$;

-- 테스트용 슬롯: p_day일 뒤 p_from분에 시작해 p_len분 진행
CREATE FUNCTION tests.slot(p_id UUID, p_host UUID, p_day INT, p_from INT, p_len INT, p_max INT DEFAULT 6) RETURNS VOID
LANGUAGE plpgsql AS $$
DECLARE
  v_start TIMESTAMPTZ := date_trunc('day', NOW()) + make_interval(days => p_day, mins => p_from);
  v_end   TIMESTAMPTZ := v_start + make_interval(mins => p_len);
BEGIN
  INSERT INTO slots (id, host_id, category_code, venue_id, title, start_time, end_time,
                     min_participants, max_participants, cancel_deadline, checkin_method, confirm_deadline, venue_source)
  VALUES (p_id, p_host, 'dining_meal', '00000000-0000-4000-8000-000000000201', 'swap-' || p_id, v_start, v_end,
          2, p_max, v_start - INTERVAL '2 hours', 'venue_qr', v_start - INTERVAL '1 hour', 'partner');
  INSERT INTO participants (slot_id, user_id, role, during) VALUES (p_id, p_host, 'host', tstzrange(v_start, v_end));
  PERFORM refresh_slot_status(p_id);  -- 서버가 갱신하는 인원·상태도 맞춰 둔다(불변식 2·3)
END $$;

CREATE FUNCTION tests.add(p_slot UUID, p_user UUID, p_status TEXT DEFAULT 'joined') RETURNS VOID
LANGUAGE sql AS $$
  INSERT INTO participants (slot_id, user_id, role, status, during)
  SELECT id, p_user, 'guest', p_status, tstzrange(start_time, end_time) FROM slots WHERE id = p_slot;
  SELECT refresh_slot_status(p_slot);
$$;

CREATE FUNCTION tests.status_of(p_slot UUID, p_user UUID) RETURNS TEXT
LANGUAGE sql AS $$ SELECT status FROM participants WHERE slot_id = p_slot AND user_id = p_user $$;

GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA tests TO authenticated;

-- 사용자: g(게스트), o(다른 게스트), h1~h6(호스트)
INSERT INTO auth.users (id, aud, role, email)
SELECT ('00000000-0000-4000-a000-0000000000' || n)::UUID, 'authenticated', 'authenticated', 'swap' || n || '@test.local'
  FROM unnest(ARRAY['01','02','11','12','13','14','15','16']) n;
UPDATE users SET nationality = 'US', age_group = '30s', gender = 'female', languages = '{en}',
                 adult_confirmed_at = NOW(), legal_version = legal_version(), is_onboarded = TRUE
 WHERE email LIKE 'swap%@test.local';

-- 1) 성공: g는 A(18:00~19:30)에 참여, B(18:30~20:00)로 교체
SELECT tests.slot('00000000-0000-4000-8000-0000000005a1', '00000000-0000-4000-a000-000000000011', 2, 1080, 90);
SELECT tests.slot('00000000-0000-4000-8000-0000000005b1', '00000000-0000-4000-a000-000000000012', 2, 1110, 90);
SELECT tests.add('00000000-0000-4000-8000-0000000005a1', '00000000-0000-4000-a000-000000000001');
-- 2) SLOT_FULL: 같은 시간대 C(정원 2, 이미 o가 참여해 마감)
SELECT tests.slot('00000000-0000-4000-8000-0000000005c1', '00000000-0000-4000-a000-000000000013', 2, 1110, 90, 2);
SELECT tests.add('00000000-0000-4000-8000-0000000005c1', '00000000-0000-4000-a000-000000000002');
-- 3) HOST_CANNOT_SWAP: g가 호스트인 D와 겹치는 E
SELECT tests.slot('00000000-0000-4000-8000-0000000005d1', '00000000-0000-4000-a000-000000000001', 4, 1080, 90);
SELECT tests.slot('00000000-0000-4000-8000-0000000005e1', '00000000-0000-4000-a000-000000000014', 4, 1110, 90);
-- 4) MULTIPLE_CONFLICTS: g는 F1(18:00~19:30)과 F2(19:30~21:00)에 참여, 둘 다와 겹치는 X(19:00~20:00)
SELECT tests.slot('00000000-0000-4000-8000-0000000005f1', '00000000-0000-4000-a000-000000000011', 6, 1080, 90);
SELECT tests.slot('00000000-0000-4000-8000-0000000005f2', '00000000-0000-4000-a000-000000000012', 6, 1170, 90);
SELECT tests.slot('00000000-0000-4000-8000-0000000005f3', '00000000-0000-4000-a000-000000000015', 6, 1140, 60);
SELECT tests.add('00000000-0000-4000-8000-0000000005f1', '00000000-0000-4000-a000-000000000001');
SELECT tests.add('00000000-0000-4000-8000-0000000005f2', '00000000-0000-4000-a000-000000000001');
-- 5) ALREADY_CHECKED_IN_ELSEWHERE: g가 체크인한 K와 겹치는 L
SELECT tests.slot('00000000-0000-4000-8000-0000000005a2', '00000000-0000-4000-a000-000000000013', 8, 1080, 90);
SELECT tests.slot('00000000-0000-4000-8000-0000000005a3', '00000000-0000-4000-a000-000000000016', 8, 1110, 90);
SELECT tests.add('00000000-0000-4000-8000-0000000005a2', '00000000-0000-4000-a000-000000000001', 'checked_in');

SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-000000000001');

-- ---------------------------------------------------------------------
-- 마감된 모임으로의 교체: SLOT_FULL, 기존 일정 유지
-- ---------------------------------------------------------------------
SELECT is(join_slot('00000000-0000-4000-8000-0000000005c1', TRUE) ->> 'code', 'SLOT_FULL', 'SLOT_FULL로 거절');
SELECT is(tests.status_of('00000000-0000-4000-8000-0000000005a1', '00000000-0000-4000-a000-000000000001'), 'joined',
  'SLOT_FULL: 기존 참가는 그대로 joined');
SELECT is(tests.status_of('00000000-0000-4000-8000-0000000005c1', '00000000-0000-4000-a000-000000000001'), NULL,
  'SLOT_FULL: 마감된 모임에 참가 행이 생기지 않는다');

-- ---------------------------------------------------------------------
-- 합류가 실패하면 기존 일정 취소도 롤백된다(같은 블록)
-- ---------------------------------------------------------------------
SELECT tests.act_as('postgres');
CREATE FUNCTION tests.fail_insert() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'forced overlap' USING ERRCODE = 'exclusion_violation';
END $$;
CREATE TRIGGER tests_fail_insert BEFORE INSERT ON participants
  FOR EACH ROW WHEN (NEW.slot_id = '00000000-0000-4000-8000-0000000005b1') EXECUTE FUNCTION tests.fail_insert();
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-000000000001');

SELECT is(join_slot('00000000-0000-4000-8000-0000000005b1', TRUE) ->> 'ok', 'false', '합류 실패 시 ok=false');
SELECT is(tests.status_of('00000000-0000-4000-8000-0000000005a1', '00000000-0000-4000-a000-000000000001'), 'joined',
  '합류 실패: 기존 참가 취소가 롤백돼 joined로 남는다');

SELECT tests.act_as('postgres');
DROP TRIGGER tests_fail_insert ON participants;
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-000000000001');

-- ---------------------------------------------------------------------
-- 성공: 기존 cancelled, 새 참가 joined, 두 모임 인원 갱신
-- ---------------------------------------------------------------------
SELECT is(join_slot('00000000-0000-4000-8000-0000000005b1', FALSE) ->> 'code', 'TIME_CONFLICT', 'swap 없이는 TIME_CONFLICT');
SELECT is(join_slot('00000000-0000-4000-8000-0000000005b1', TRUE),
  jsonb_build_object('ok', TRUE, 'slot_id', '00000000-0000-4000-8000-0000000005b1', 'swapped', TRUE,
                     'swap_late_cancel', FALSE), '교체 성공(마감 전이라 늦은 취소 아님)');
SELECT is(tests.status_of('00000000-0000-4000-8000-0000000005a1', '00000000-0000-4000-a000-000000000001'), 'cancelled',
  '기존 참가는 cancelled');
SELECT is((SELECT late_cancel FROM participants WHERE slot_id = '00000000-0000-4000-8000-0000000005a1'
            AND user_id = '00000000-0000-4000-a000-000000000001'), FALSE, '교체 취소는 늦은 취소가 아니다');
SELECT is(tests.status_of('00000000-0000-4000-8000-0000000005b1', '00000000-0000-4000-a000-000000000001'), 'joined',
  '새 참가는 joined');
SELECT tests.act_as('postgres');
SELECT is((SELECT joined_count FROM slots WHERE id = '00000000-0000-4000-8000-0000000005a1'), 1, '기존 모임 인원 2 → 1');
SELECT is((SELECT status FROM slots WHERE id = '00000000-0000-4000-8000-0000000005a1'), 'open', '기존 모임은 다시 open');
SELECT is((SELECT joined_count FROM slots WHERE id = '00000000-0000-4000-8000-0000000005b1'), 2, '새 모임 인원 1 → 2');
SELECT is((SELECT status FROM slots WHERE id = '00000000-0000-4000-8000-0000000005b1'), 'confirmed', '새 모임은 confirmed');
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-000000000001');

-- ---------------------------------------------------------------------
-- 교체 거절 코드: 기존 일정은 그대로
-- ---------------------------------------------------------------------
SELECT is(join_slot('00000000-0000-4000-8000-0000000005e1', TRUE) ->> 'code', 'HOST_CANNOT_SWAP', 'HOST_CANNOT_SWAP');
SELECT is(tests.status_of('00000000-0000-4000-8000-0000000005d1', '00000000-0000-4000-a000-000000000001'), 'joined',
  'HOST_CANNOT_SWAP: 호스트 참가 유지');

SELECT is(join_slot('00000000-0000-4000-8000-0000000005f3', TRUE) ->> 'code', 'MULTIPLE_CONFLICTS', 'MULTIPLE_CONFLICTS');
SELECT is(
  (SELECT array_agg(status ORDER BY slot_id) FROM participants
    WHERE user_id = '00000000-0000-4000-a000-000000000001'
      AND slot_id IN ('00000000-0000-4000-8000-0000000005f1', '00000000-0000-4000-8000-0000000005f2')),
  ARRAY['joined', 'joined'], 'MULTIPLE_CONFLICTS: 두 참가 모두 유지');

SELECT is(join_slot('00000000-0000-4000-8000-0000000005a3', TRUE) ->> 'code', 'ALREADY_CHECKED_IN_ELSEWHERE',
  'ALREADY_CHECKED_IN_ELSEWHERE');
SELECT is(tests.status_of('00000000-0000-4000-8000-0000000005a2', '00000000-0000-4000-a000-000000000001'), 'checked_in',
  'ALREADY_CHECKED_IN_ELSEWHERE: 체크인 유지');

SELECT tests.act_as('postgres');
-- 불변식(01 6절, JT-902): 이 파일에서 만든 모임 기준
RESET ROLE;
\ir ../helpers/invariants.psql
SELECT is_empty($$SELECT * FROM tests.invariant_violations()$$, '불변식: 이 파일의 모임');

SELECT * FROM finish();
ROLLBACK;
