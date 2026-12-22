-- JT-803 사용자 정지·해제(admin_set_user_suspension)와 이력 표(user_suspensions) 검증 (pgTAP). 끝에 롤백한다.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
-- 시드의 가상 숙소·장소(고정 id). 시드 없는 DB에서도 트랜잭션 안에서 만들고 끝에 롤백한다
\ir ../helpers/seed-fixture.psql

SELECT no_plan();

CREATE SCHEMA tests;
GRANT USAGE ON SCHEMA tests TO authenticated, anon, service_role;
\ir ../helpers/invariants.psql

CREATE FUNCTION tests.act_as(p_role TEXT, p_uid UUID DEFAULT NULL) RETURNS VOID
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims',
    CASE WHEN p_role = 'postgres' THEN '' ELSE json_build_object('sub', p_uid, 'role', p_role)::TEXT END, TRUE);
  PERFORM set_config('role', p_role, TRUE);
END $$;

-- s1: 정지 대상, s2·s3: 게스트, s4: 다른 호스트, op: 운영자(s7), ex: 회수된 운영자(s8)
INSERT INTO auth.users (id, aud, role, email)
SELECT ('00000000-0000-4000-a000-0000000005b' || n)::UUID, 'authenticated', 'authenticated', 's' || n || '@test.local'
  FROM generate_series(1, 8) n;
UPDATE users SET nationality = 'US', age_group = '30s', gender = 'female', languages = '{en}',
                 adult_confirmed_at = NOW(), legal_version = legal_version(), is_onboarded = TRUE
 WHERE id::TEXT LIKE '00000000-0000-4000-a000-0000000005b_';
INSERT INTO operators (user_id) VALUES ('00000000-0000-4000-a000-0000000005b7');
INSERT INTO operators (user_id, revoked_at) VALUES ('00000000-0000-4000-a000-0000000005b8', NOW());
INSERT INTO reports (id, reporter_id, target_user_id, reason) VALUES
  ('00000000-0000-4000-a000-0000000005e1', '00000000-0000-4000-a000-0000000005b2', '00000000-0000-4000-a000-0000000005b1', 'harassment'),
  ('00000000-0000-4000-a000-0000000005e2', '00000000-0000-4000-a000-0000000005b1', '00000000-0000-4000-a000-0000000005b2', 'spam');

-- 모임: p_hours 뒤 시작(90분), 호스트 참가 포함
CREATE FUNCTION tests.slot(p_id UUID, p_host UUID, p_hours INT, p_cancel_deadline TIMESTAMPTZ DEFAULT NULL) RETURNS VOID
LANGUAGE plpgsql AS $$
DECLARE
  v_start TIMESTAMPTZ := date_trunc('hour', NOW()) + make_interval(hours => p_hours);
BEGIN
  INSERT INTO slots (id, host_id, category_code, venue_id, title, start_time, end_time,
                     min_participants, max_participants, cancel_deadline, checkin_method, confirm_deadline, venue_source)
  VALUES (p_id, p_host, 'dining_meal', '00000000-0000-4000-8000-000000000201', 'susp-' || p_id,
          v_start, v_start + INTERVAL '90 minutes', 2, 6,
          COALESCE(p_cancel_deadline, v_start - INTERVAL '2 hours'), 'venue_qr', v_start - INTERVAL '1 hour', 'partner');
  INSERT INTO participants (slot_id, user_id, role, during)
  VALUES (p_id, p_host, 'host', tstzrange(v_start, v_start + INTERVAL '90 minutes'));
  PERFORM refresh_slot_status(p_id);
END $$;

-- 게스트 참가(직접 넣는다: 시작한 모임도 만들기 위해)
CREATE FUNCTION tests.add_guest(p_slot UUID, p_user UUID, p_at TIMESTAMPTZ) RETURNS VOID
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO participants (slot_id, user_id, role, during, joined_at)
  SELECT p_slot, p_user, 'guest', tstzrange(start_time, end_time), p_at FROM slots WHERE id = p_slot;
  PERFORM refresh_slot_status(p_slot);
END $$;

CREATE FUNCTION tests.part(p_slot UUID, p_user UUID) RETURNS participants
LANGUAGE sql AS $$ SELECT * FROM participants WHERE slot_id = p_slot AND user_id = p_user $$;

-- A: s1 호스트 + s2(먼저), s3 게스트 → s2가 승계
SELECT tests.slot('00000000-0000-4000-c000-0000000005a1', '00000000-0000-4000-a000-0000000005b1', 50);
SELECT tests.add_guest('00000000-0000-4000-c000-0000000005a1', '00000000-0000-4000-a000-0000000005b3', NOW() - INTERVAL '1 hour');
SELECT tests.add_guest('00000000-0000-4000-c000-0000000005a1', '00000000-0000-4000-a000-0000000005b2', NOW() - INTERVAL '2 hours');
-- B: s4 호스트, s1 게스트, 취소 마감이 지난 모임(늦은 취소 패널티가 붙지 않아야 한다)
SELECT tests.slot('00000000-0000-4000-c000-0000000005a2', '00000000-0000-4000-a000-0000000005b4', 60, NOW() - INTERVAL '1 hour');
SELECT tests.add_guest('00000000-0000-4000-c000-0000000005a2', '00000000-0000-4000-a000-0000000005b1', NOW());
-- C: s1 혼자 호스트 → 취소
SELECT tests.slot('00000000-0000-4000-c000-0000000005a3', '00000000-0000-4000-a000-0000000005b1', 70);
-- D: 이미 시작한 모임(s4 호스트, s1 게스트) → 그대로
SELECT tests.slot('00000000-0000-4000-c000-0000000005a4', '00000000-0000-4000-a000-0000000005b4', 0);
SELECT tests.add_guest('00000000-0000-4000-c000-0000000005a4', '00000000-0000-4000-a000-0000000005b1', NOW());
SELECT is_empty($$SELECT * FROM tests.invariant_violations()$$, '준비: 위반 없음');
-- 준비 중에 생긴 확정 알림은 지운다(정지가 만든 알림만 보기 위해)
DELETE FROM notifications WHERE user_id::TEXT LIKE '00000000-0000-4000-a000-0000000005b_';

-- 1. 클라이언트는 호출·열람할 수 없다
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-0000000005b7');
SELECT throws_ok($$SELECT admin_set_user_suspension('00000000-0000-4000-a000-0000000005b1', auth.uid(), true, 'x')$$,
  '42501', NULL, 'authenticated(운영자 본인이어도): 호출 불가');
SELECT throws_ok($$SELECT * FROM user_suspensions$$, '42501', NULL, 'authenticated: 이력 열람 불가');
SELECT throws_ok($$UPDATE users SET is_suspended = false WHERE id = auth.uid()$$, '42501', NULL, 'authenticated: 정지 플래그 직접 수정 불가');
SELECT tests.act_as('anon');
SELECT throws_ok($$SELECT * FROM user_suspensions$$, '42501', NULL, 'anon: 이력 열람 불가');

-- 2. 운영자 확인과 입력 검사 (아무것도 바뀌지 않는다)
SELECT tests.act_as('service_role');
SELECT throws_ok($$INSERT INTO user_suspensions (user_id, action, operator_id, note) VALUES ('00000000-0000-4000-a000-0000000005b1', 'suspend', '00000000-0000-4000-a000-0000000005b7', 'x')$$,
  '42501', NULL, 'service_role: 이력 직접 쓰기 불가(RPC만)');
SELECT is(admin_set_user_suspension('00000000-0000-4000-a000-0000000005b1', '00000000-0000-4000-a000-0000000005b2', true, 'x') ->> 'code',
  'NOT_OPERATOR', '운영자가 아닌 id 거부');
SELECT is(admin_set_user_suspension('00000000-0000-4000-a000-0000000005b1', '00000000-0000-4000-a000-0000000005b8', true, 'x') ->> 'code',
  'NOT_OPERATOR', '회수된 운영자 거부');
SELECT is(admin_set_user_suspension('00000000-0000-4000-a000-0000000005b1', '00000000-0000-4000-a000-0000000005b7', true, '   ') ->> 'code',
  'INVALID_INPUT', '사유가 비면 거부');
SELECT is(admin_set_user_suspension('00000000-0000-4000-a000-0000000005b1', '00000000-0000-4000-a000-0000000005b7', true, repeat('a', 501)) ->> 'code',
  'INVALID_INPUT', '사유 501자 거부');
SELECT is(admin_set_user_suspension('00000000-0000-4000-a000-0000000005b1', '00000000-0000-4000-a000-0000000005b7', true, 'x', '00000000-0000-4000-a000-0000000005e2') ->> 'code',
  'INVALID_INPUT', '다른 사람이 대상인 신고는 연결할 수 없다');
SELECT is(admin_set_user_suspension('00000000-0000-4000-a000-0000000005b7', '00000000-0000-4000-a000-0000000005b7', true, 'x') ->> 'code',
  'CANNOT_SUSPEND_SELF', '자기 자신은 정지할 수 없다');
SELECT is(admin_set_user_suspension(gen_random_uuid(), '00000000-0000-4000-a000-0000000005b7', true, 'x') ->> 'code',
  'USER_NOT_FOUND', '없는 사용자');
SELECT is(admin_set_user_suspension('00000000-0000-4000-a000-0000000005b1', '00000000-0000-4000-a000-0000000005b7', false, 'x') ->> 'code',
  'NOT_SUSPENDED', '정지되지 않은 사용자는 해제할 수 없다');
SELECT is((SELECT count(*)::INT FROM user_suspensions WHERE user_id = '00000000-0000-4000-a000-0000000005b1'), 0, '실패하면 이력이 없다');

-- 3. 정지: 시작 전 모임 3개에서 빠지고, 1개는 취소된다
SELECT is(admin_set_user_suspension('00000000-0000-4000-a000-0000000005b1', '00000000-0000-4000-a000-0000000005b7', true, '  repeated harassment  ', '00000000-0000-4000-a000-0000000005e1'),
  '{"ok": true, "suspended": true, "left_tables": 3, "cancelled_tables": 1}'::JSONB, '정지 결과');
SELECT ok((SELECT is_suspended FROM users WHERE id = '00000000-0000-4000-a000-0000000005b1'), '플래그가 켜진다');
SELECT is((SELECT row(action, operator_id, note, report_id, left_tables, cancelled_tables)::TEXT FROM user_suspensions WHERE user_id = '00000000-0000-4000-a000-0000000005b1'),
  row('suspend', '00000000-0000-4000-a000-0000000005b7'::UUID, 'repeated harassment', '00000000-0000-4000-a000-0000000005e1'::UUID, 3, 1)::TEXT,
  '이력: 운영자, 사유(앞뒤 공백 제거), 신고, 정리 수');

-- A: 먼저 합류한 s2가 호스트, 알림, 좌석 2
SELECT is((tests.part('00000000-0000-4000-c000-0000000005a1', '00000000-0000-4000-a000-0000000005b1')).status, 'cancelled', 'A: 정지 대상은 cancelled');
SELECT is((SELECT host_id FROM slots WHERE id = '00000000-0000-4000-c000-0000000005a1'), '00000000-0000-4000-a000-0000000005b2'::UUID, 'A: 먼저 합류한 게스트가 승계');
SELECT is((tests.part('00000000-0000-4000-c000-0000000005a1', '00000000-0000-4000-a000-0000000005b2')).role, 'host', 'A: 승계자 역할 host');
SELECT is((SELECT row(status, joined_count)::TEXT FROM slots WHERE id = '00000000-0000-4000-c000-0000000005a1'), row('confirmed', 2)::TEXT, 'A: 좌석 다시 계산');
SELECT ok(EXISTS (SELECT 1 FROM notifications WHERE user_id = '00000000-0000-4000-a000-0000000005b2' AND type = 'host_promoted'
                  AND payload ->> 'slot_id' = '00000000-0000-4000-c000-0000000005a1'), 'A: 승계 알림');
-- B: 게스트 자리만 비고 늦은 취소 패널티가 없다
SELECT is((SELECT row(status, late_cancel)::TEXT FROM participants WHERE slot_id = '00000000-0000-4000-c000-0000000005a2' AND user_id = '00000000-0000-4000-a000-0000000005b1'),
  row('cancelled', false)::TEXT, 'B: 취소, 늦은 취소 아님');
SELECT is((SELECT manner_score FROM users WHERE id = '00000000-0000-4000-a000-0000000005b1'),
  (SELECT manner_score FROM users WHERE id = '00000000-0000-4000-a000-0000000005b2'), 'B: 매너 점수 차감 없음');
SELECT is((SELECT row(status, joined_count)::TEXT FROM slots WHERE id = '00000000-0000-4000-c000-0000000005a2'), row('open', 1)::TEXT, 'B: 확정 해제');
SELECT ok(EXISTS (SELECT 1 FROM notifications WHERE user_id = '00000000-0000-4000-a000-0000000005b4' AND type = 'slot_unconfirmed'
                  AND payload ->> 'slot_id' = '00000000-0000-4000-c000-0000000005a2'), 'B: 남은 호스트에게 확정 해제 알림');
-- C: 혼자 호스트면 취소
SELECT is((SELECT row(status, joined_count)::TEXT FROM slots WHERE id = '00000000-0000-4000-c000-0000000005a3'), row('cancelled', 0)::TEXT, 'C: 모임 취소');
-- D: 이미 시작한 모임은 그대로
SELECT is((tests.part('00000000-0000-4000-c000-0000000005a4', '00000000-0000-4000-a000-0000000005b1')).status, 'joined', 'D: 시작한 모임은 건드리지 않는다');
-- 정지 대상에게는 알림을 보내지 않는다(사유 비노출)
SELECT is((SELECT count(*)::INT FROM notifications WHERE user_id = '00000000-0000-4000-a000-0000000005b1'), 0, '정지 대상 알림 없음');

-- 4. 정지된 사용자는 합류가 막힌다(기존 join_slot), 다시 정지할 수 없다
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-0000000005b1');
SELECT is(join_slot('00000000-0000-4000-c000-0000000005a2', false, false) ->> 'code', 'PROFILE_INCOMPLETE', '정지: 합류 PROFILE_INCOMPLETE');
SELECT tests.act_as('service_role');
SELECT is(admin_set_user_suspension('00000000-0000-4000-a000-0000000005b1', '00000000-0000-4000-a000-0000000005b7', true, 'again') ->> 'code',
  'ALREADY_SUSPENDED', '이미 정지됨');

-- 5. 해제: 플래그만 되돌리고 빠진 모임은 복구하지 않는다
SELECT is(admin_set_user_suspension('00000000-0000-4000-a000-0000000005b1', '00000000-0000-4000-a000-0000000005b7', false, 'appeal accepted'),
  '{"ok": true, "suspended": false, "left_tables": 0, "cancelled_tables": 0}'::JSONB, '해제 결과');
SELECT ok(NOT (SELECT is_suspended FROM users WHERE id = '00000000-0000-4000-a000-0000000005b1'), '플래그가 꺼진다');
SELECT is((tests.part('00000000-0000-4000-c000-0000000005a2', '00000000-0000-4000-a000-0000000005b1')).status, 'cancelled', '빠진 모임은 그대로');
SELECT results_eq($$SELECT action FROM user_suspensions WHERE user_id = '00000000-0000-4000-a000-0000000005b1' ORDER BY id$$,
  ARRAY['suspend', 'unsuspend'], '이력 2건');
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-0000000005b1');
SELECT is(join_slot('00000000-0000-4000-c000-0000000005a2', false, false) ->> 'ok', 'true', '해제 후 다시 합류할 수 있다');

SELECT tests.act_as('postgres');
SELECT is_empty($$SELECT * FROM tests.invariant_violations()$$, '불변식: 끝');

SELECT * FROM finish();
ROLLBACK;
