-- D-9 나가기·교체·호스트 이탈 결정(01 7절 G7·G12·G21) 회귀 테스트 (pgTAP). 끝에 롤백한다.
--  G7  취소 마감 뒤 교체는 늦은 취소(late_cancel, 매너 점수 차감). 합류가 실패하면 차감도 롤백된다
--  G12 코드 체크인(host_code) 모임에서 호스트가 끝까지 체크인하지 않으면 게스트는 패널티 없는 취소, 호스트만 노쇼
--  G21 호스트가 빠지면(나가기·정지·탈퇴) 체크인한 게스트도 승계 대상(가장 먼저 합류한 사람)
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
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

-- 테스트용 모임: 지금부터 p_from분 뒤 시작, p_len분 진행. 취소 마감은 시작 2시간 전
CREATE FUNCTION tests.slot(p_id UUID, p_host UUID, p_from INT, p_len INT,
                           p_method TEXT DEFAULT 'venue_qr', p_status TEXT DEFAULT NULL) RETURNS VOID
LANGUAGE plpgsql AS $$
DECLARE
  v_start TIMESTAMPTZ := date_trunc('minute', NOW()) + make_interval(mins => p_from);
  v_end   TIMESTAMPTZ := v_start + make_interval(mins => p_len);
BEGIN
  INSERT INTO slots (id, host_id, category_code, venue_id, title, start_time, end_time,
                     min_participants, max_participants, cancel_deadline, checkin_method, confirm_deadline, venue_source)
  VALUES (p_id, p_host, 'dining_meal', '00000000-0000-4000-8000-000000000201', 'd9-' || p_id, v_start, v_end,
          2, 6, v_start - INTERVAL '2 hours', p_method, v_start - INTERVAL '1 hour', 'partner');
  INSERT INTO participants (slot_id, user_id, role, during) VALUES (p_id, p_host, 'host', tstzrange(v_start, v_end));
  PERFORM refresh_slot_status(p_id);
END $$;

-- 게스트 추가. p_ago: 합류 시각을 그만큼 앞당긴다(승계 순서 고정)
CREATE FUNCTION tests.add(p_slot UUID, p_user UUID, p_status TEXT DEFAULT 'joined', p_ago INT DEFAULT 0) RETURNS VOID
LANGUAGE sql AS $$
  INSERT INTO participants (slot_id, user_id, role, status, during, joined_at)
  SELECT id, p_user, 'guest', p_status, tstzrange(start_time, end_time), NOW() - make_interval(mins => p_ago)
    FROM slots WHERE id = p_slot;
  SELECT refresh_slot_status(p_slot);
$$;

CREATE FUNCTION tests.part(p_slot UUID, p_user UUID) RETURNS participants
LANGUAGE sql AS $$ SELECT * FROM participants WHERE slot_id = p_slot AND user_id = p_user $$;

CREATE FUNCTION tests.score(p_user UUID) RETURNS NUMERIC
LANGUAGE sql AS $$ SELECT manner_score FROM users WHERE id = p_user $$;

GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA tests TO authenticated;

-- 사용자 0000000d9_ (01~09, 11~19)
INSERT INTO auth.users (id, aud, role, email)
SELECT ('00000000-0000-4000-a000-0000000d90' || n)::UUID, 'authenticated', 'authenticated', 'd9-' || n || '@test.local'
  FROM unnest(ARRAY['01','02','03','04','05','06','07','08','09','11','12','13','14','15','16','17','18','19']) n;
UPDATE users SET nationality = 'US', age_group = '30s', gender = 'female', languages = '{en}',
                 adult_confirmed_at = NOW(), legal_version = legal_version(), is_onboarded = TRUE
 WHERE email LIKE 'd9-%@test.local';
INSERT INTO operators (user_id) VALUES ('00000000-0000-4000-a000-0000000d9019');

-- 반환 형식
SELECT is(late_cancel_penalty(), 0.5::NUMERIC, '늦은 취소 차감값은 0.5(예시값, G11)');
SELECT throws_ok($$SET LOCAL ROLE authenticated; SELECT promote_next_host(gen_random_uuid())$$, '42501', NULL,
  'promote_next_host: authenticated 실행 불가');
RESET ROLE;

-- =====================================================================
-- G7: 교체
-- =====================================================================
-- g=01. A1: 90분 뒤 시작(취소 마감 지남), B1: 100분 뒤 시작(겹침). A2: 6시간 뒤(마감 전), B2: 6시간 10분 뒤
SELECT tests.slot('00000000-0000-4000-8000-000000d9a001', '00000000-0000-4000-a000-0000000d9011', 90, 90);
SELECT tests.slot('00000000-0000-4000-8000-000000d9b001', '00000000-0000-4000-a000-0000000d9012', 100, 90);
SELECT tests.add('00000000-0000-4000-8000-000000d9a001', '00000000-0000-4000-a000-0000000d9001');
SELECT tests.slot('00000000-0000-4000-8000-000000d9a002', '00000000-0000-4000-a000-0000000d9013', 360, 90);
SELECT tests.slot('00000000-0000-4000-8000-000000d9b002', '00000000-0000-4000-a000-0000000d9014', 370, 90);
SELECT tests.add('00000000-0000-4000-8000-000000d9a002', '00000000-0000-4000-a000-0000000d9001');

SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-0000000d9001');

-- 마감 뒤: TIME_CONFLICT가 미리 알린다
SELECT is(join_slot('00000000-0000-4000-8000-000000d9b001', FALSE) ->> 'conflict_late_cancel', 'true',
  'G7: 마감 지난 겹침이면 conflict_late_cancel=true');
SELECT is(join_slot('00000000-0000-4000-8000-000000d9b002', FALSE) ->> 'conflict_late_cancel', 'false',
  'G7: 마감 전 겹침이면 conflict_late_cancel=false');

-- 합류가 실패하면 늦은 취소·차감도 롤백
SELECT tests.act_as('postgres');
CREATE FUNCTION tests.fail_insert() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'forced overlap' USING ERRCODE = 'exclusion_violation';
END $$;
CREATE TRIGGER tests_fail_insert BEFORE INSERT ON participants
  FOR EACH ROW WHEN (NEW.slot_id = '00000000-0000-4000-8000-000000d9b001') EXECUTE FUNCTION tests.fail_insert();
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-0000000d9001');
SELECT is(join_slot('00000000-0000-4000-8000-000000d9b001', TRUE) ->> 'ok', 'false', 'G7: 합류 실패 시 ok=false');
SELECT tests.act_as('postgres');
SELECT is((tests.part('00000000-0000-4000-8000-000000d9a001', '00000000-0000-4000-a000-0000000d9001')).status, 'joined',
  'G7: 합류 실패면 기존 참가 유지');
SELECT is(tests.score('00000000-0000-4000-a000-0000000d9001'), 36.5, 'G7: 합류 실패면 차감도 롤백');
DROP TRIGGER tests_fail_insert ON participants;

-- 마감 뒤 교체 성공: 늦은 취소 + 차감
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-0000000d9001');
SELECT is(join_slot('00000000-0000-4000-8000-000000d9b001', TRUE),
  jsonb_build_object('ok', TRUE, 'slot_id', '00000000-0000-4000-8000-000000d9b001', 'swapped', TRUE, 'swap_late_cancel', TRUE),
  'G7: 마감 뒤 교체 성공, swap_late_cancel=true');
SELECT tests.act_as('postgres');
SELECT is((tests.part('00000000-0000-4000-8000-000000d9a001', '00000000-0000-4000-a000-0000000d9001')).late_cancel, TRUE,
  'G7: 빠진 참가는 late_cancel=true');
SELECT is(tests.score('00000000-0000-4000-a000-0000000d9001'), 36.0, 'G7: 매너 점수 −0.5');

-- 마감 전 교체: 늦은 취소 아님, 차감 없음
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-0000000d9001');
SELECT is(join_slot('00000000-0000-4000-8000-000000d9b002', TRUE) ->> 'swap_late_cancel', 'false',
  'G7: 마감 전 교체는 swap_late_cancel=false');
SELECT tests.act_as('postgres');
SELECT is((tests.part('00000000-0000-4000-8000-000000d9a002', '00000000-0000-4000-a000-0000000d9001')).late_cancel, FALSE,
  'G7: 마감 전 교체는 late_cancel=false');
SELECT is(tests.score('00000000-0000-4000-a000-0000000d9001'), 36.0, 'G7: 마감 전 교체는 차감 없음');

-- =====================================================================
-- G21: 체크인한 게스트도 승계
-- =====================================================================
-- L: 호스트 02, 체크인한 03(먼저 합류), joined 04 → 02가 나가면 03이 승계
SELECT tests.slot('00000000-0000-4000-8000-000000d9c001', '00000000-0000-4000-a000-0000000d9002', 10, 120);
SELECT tests.add('00000000-0000-4000-8000-000000d9c001', '00000000-0000-4000-a000-0000000d9003', 'checked_in', 30);
SELECT tests.add('00000000-0000-4000-8000-000000d9c001', '00000000-0000-4000-a000-0000000d9004', 'joined', 10);
-- L2: 호스트 05, 체크인한 06만 남음 → 모임이 취소되지 않고 06이 승계
SELECT tests.slot('00000000-0000-4000-8000-000000d9c002', '00000000-0000-4000-a000-0000000d9005', 10, 120);
SELECT tests.add('00000000-0000-4000-8000-000000d9c002', '00000000-0000-4000-a000-0000000d9006', 'checked_in', 5);

SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-0000000d9002');
SELECT is(leave_slot('00000000-0000-4000-8000-000000d9c001') ->> 'ok', 'true', 'G21: 호스트 나가기 ok');
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-0000000d9005');
SELECT is(leave_slot('00000000-0000-4000-8000-000000d9c002') ? 'slot_cancelled', FALSE,
  'G21: 체크인한 게스트만 남아도 모임은 취소되지 않는다');
SELECT tests.act_as('postgres');
SELECT is((SELECT host_id FROM slots WHERE id = '00000000-0000-4000-8000-000000d9c001'), '00000000-0000-4000-a000-0000000d9003'::UUID,
  'G21: 먼저 합류한 체크인 게스트가 승계');
SELECT is((tests.part('00000000-0000-4000-8000-000000d9c001', '00000000-0000-4000-a000-0000000d9003')).role, 'host',
  'G21: 승계자 역할 host');
SELECT is((tests.part('00000000-0000-4000-8000-000000d9c001', '00000000-0000-4000-a000-0000000d9003')).status, 'checked_in',
  'G21: 승계자의 체크인은 그대로');
SELECT is((SELECT count(*)::INT FROM notifications WHERE user_id = '00000000-0000-4000-a000-0000000d9003'
            AND type = 'host_promoted' AND payload ->> 'slot_id' = '00000000-0000-4000-8000-000000d9c001'), 1,
  'G21: 승계 알림');
SELECT is((SELECT host_id FROM slots WHERE id = '00000000-0000-4000-8000-000000d9c002'), '00000000-0000-4000-a000-0000000d9006'::UUID,
  'G21: 체크인 게스트 한 명만 남아도 승계');
SELECT isnt((SELECT status FROM slots WHERE id = '00000000-0000-4000-8000-000000d9c002'), 'cancelled',
  'G21: 그 모임은 취소되지 않는다');

-- 정지: 호스트 07, 체크인한 08 → 08 승계
SELECT tests.slot('00000000-0000-4000-8000-000000d9c003', '00000000-0000-4000-a000-0000000d9007', 10, 120);
SELECT tests.add('00000000-0000-4000-8000-000000d9c003', '00000000-0000-4000-a000-0000000d9008', 'checked_in', 5);
SELECT is(admin_set_user_suspension('00000000-0000-4000-a000-0000000d9007', '00000000-0000-4000-a000-0000000d9019', true, 'd9') ->> 'ok',
  'true', 'G21: 정지 ok');
SELECT is((SELECT host_id FROM slots WHERE id = '00000000-0000-4000-8000-000000d9c003'), '00000000-0000-4000-a000-0000000d9008'::UUID,
  'G21: 정지된 호스트의 모임은 체크인 게스트가 승계');

-- 탈퇴: 호스트 09, 체크인한 18 → 18 승계
SELECT tests.slot('00000000-0000-4000-8000-000000d9c004', '00000000-0000-4000-a000-0000000d9009', 10, 120);
SELECT tests.add('00000000-0000-4000-8000-000000d9c004', '00000000-0000-4000-a000-0000000d9018', 'checked_in', 5);
SELECT is(delete_account('00000000-0000-4000-a000-0000000d9009') ->> 'ok', 'true', 'G21: 탈퇴 ok');
SELECT is((SELECT host_id FROM slots WHERE id = '00000000-0000-4000-8000-000000d9c004'), '00000000-0000-4000-a000-0000000d9018'::UUID,
  'G21: 탈퇴한 호스트의 모임은 체크인 게스트가 승계');

-- =====================================================================
-- G12: 호스트가 체크인하지 않은 코드 체크인 모임
-- =====================================================================
-- 세 모임 모두 3시간 전 시작, 2시간 전 종료
-- H1: host_code, 호스트 12 미체크인, 게스트 13 joined → 13 cancelled(패널티 없음), 12 no_show
-- H2: host_code, 호스트 14 체크인, 게스트 15 joined → 15 no_show(대조군)
-- H3: venue_qr, 호스트 16 미체크인, 게스트 17 joined → 17 no_show(대조군: 장소 QR은 호스트와 무관)
SELECT tests.slot('00000000-0000-4000-8000-000000d9d001', '00000000-0000-4000-a000-0000000d9012', -180, 60, 'host_code');
SELECT tests.add('00000000-0000-4000-8000-000000d9d001', '00000000-0000-4000-a000-0000000d9013');
SELECT tests.slot('00000000-0000-4000-8000-000000d9d002', '00000000-0000-4000-a000-0000000d9014', -180, 60, 'host_code');
SELECT tests.add('00000000-0000-4000-8000-000000d9d002', '00000000-0000-4000-a000-0000000d9015');
SELECT tests.slot('00000000-0000-4000-8000-000000d9d003', '00000000-0000-4000-a000-0000000d9016', -180, 60, 'venue_qr');
SELECT tests.add('00000000-0000-4000-8000-000000d9d003', '00000000-0000-4000-a000-0000000d9017');
UPDATE participants SET status = 'checked_in', checked_in_at = NOW()
 WHERE slot_id = '00000000-0000-4000-8000-000000d9d002' AND user_id = '00000000-0000-4000-a000-0000000d9014';
SELECT slot_maintenance();

SELECT is((tests.part('00000000-0000-4000-8000-000000d9d001', '00000000-0000-4000-a000-0000000d9013')).status, 'cancelled',
  'G12: 호스트가 안 온 코드 모임의 게스트는 cancelled');
SELECT is((tests.part('00000000-0000-4000-8000-000000d9d001', '00000000-0000-4000-a000-0000000d9013')).late_cancel, FALSE,
  'G12: 늦은 취소도 아니다');
SELECT is(tests.score('00000000-0000-4000-a000-0000000d9013'), 36.5, 'G12: 게스트는 차감 없음');
SELECT is((tests.part('00000000-0000-4000-8000-000000d9d001', '00000000-0000-4000-a000-0000000d9012')).status, 'no_show',
  'G12: 호스트는 no_show');
SELECT is(tests.score('00000000-0000-4000-a000-0000000d9012'), 35.5, 'G12: 호스트는 노쇼 차감');
SELECT is((tests.part('00000000-0000-4000-8000-000000d9d002', '00000000-0000-4000-a000-0000000d9015')).status, 'no_show',
  'G12 대조: 호스트가 체크인한 코드 모임의 미체크인 게스트는 no_show');
SELECT is((tests.part('00000000-0000-4000-8000-000000d9d003', '00000000-0000-4000-a000-0000000d9017')).status, 'no_show',
  'G12 대조: 장소 QR 모임은 호스트와 상관없이 no_show');

-- 불변식(01 6절, JT-902)
RESET ROLE;
\ir ../helpers/invariants.psql
SELECT is_empty($$SELECT * FROM tests.invariant_violations()$$, '불변식: 이 파일의 모임');

SELECT * FROM finish();
ROLLBACK;
