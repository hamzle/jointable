-- JT-804 모임 강제 취소(admin_cancel_slot)와 취소 기록 표(slot_cancellations) 검증 (pgTAP). 끝에 롤백한다.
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

-- k1: 호스트, k2: 게스트(joined), k3: 게스트(checked_in), k4: 다른 호스트, k7: 운영자, k8: 회수된 운영자
INSERT INTO auth.users (id, aud, role, email)
SELECT ('00000000-0000-4000-a000-0000000006b' || n)::UUID, 'authenticated', 'authenticated', 'k' || n || '@test.local'
  FROM generate_series(1, 8) n;
UPDATE users SET nationality = 'US', age_group = '30s', gender = 'female', languages = '{en}',
                 adult_confirmed_at = NOW(), legal_version = legal_version(), is_onboarded = TRUE
 WHERE id::TEXT LIKE '00000000-0000-4000-a000-0000000006b_';
INSERT INTO operators (user_id) VALUES ('00000000-0000-4000-a000-0000000006b7');
INSERT INTO operators (user_id, revoked_at) VALUES ('00000000-0000-4000-a000-0000000006b8', NOW());

-- 모임: 시작 시각(p_start)부터 90분, 호스트 참가 포함
CREATE FUNCTION tests.slot(p_id UUID, p_host UUID, p_start TIMESTAMPTZ) RETURNS VOID
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO slots (id, host_id, category_code, venue_id, title, start_time, end_time,
                     min_participants, max_participants, cancel_deadline, checkin_method, confirm_deadline, venue_source)
  VALUES (p_id, p_host, 'dining_meal', '00000000-0000-4000-8000-000000000201', 'fc-' || p_id,
          p_start, p_start + INTERVAL '90 minutes', 2, 6,
          p_start - INTERVAL '2 hours', 'venue_qr', p_start - INTERVAL '1 hour', 'partner');
  INSERT INTO participants (slot_id, user_id, role, during)
  VALUES (p_id, p_host, 'host', tstzrange(p_start, p_start + INTERVAL '90 minutes'));
  PERFORM refresh_slot_status(p_id);
END $$;

CREATE FUNCTION tests.add(p_slot UUID, p_user UUID, p_status TEXT DEFAULT 'joined') RETURNS VOID
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO participants (slot_id, user_id, role, during, status, checked_in_at)
  SELECT p_slot, p_user, 'guest', tstzrange(start_time, end_time), p_status,
         CASE WHEN p_status = 'checked_in' THEN NOW() END
    FROM slots WHERE id = p_slot;
  PERFORM refresh_slot_status(p_slot);
END $$;

CREATE FUNCTION tests.part(p_slot UUID, p_user UUID) RETURNS participants
LANGUAGE sql AS $$ SELECT * FROM participants WHERE slot_id = p_slot AND user_id = p_user $$;

-- X: 진행 중(20분 전 시작), k1 호스트 + k2 joined + k3 checked_in → 확정
SELECT tests.slot('00000000-0000-4000-c000-0000000006a1', '00000000-0000-4000-a000-0000000006b1', date_trunc('minute', NOW()) - INTERVAL '20 minutes');
SELECT tests.add('00000000-0000-4000-c000-0000000006a1', '00000000-0000-4000-a000-0000000006b2');
SELECT tests.add('00000000-0000-4000-c000-0000000006a1', '00000000-0000-4000-a000-0000000006b3', 'checked_in');
-- E: 이미 끝난 모임(종료 시각 지남, 아직 confirmed)
SELECT tests.slot('00000000-0000-4000-c000-0000000006a2', '00000000-0000-4000-a000-0000000006b4', NOW() - INTERVAL '3 hours');
SELECT tests.add('00000000-0000-4000-c000-0000000006a2', '00000000-0000-4000-a000-0000000006b2');
-- W: X와 같은 시간대의 다른 모임(k4 호스트). 취소 후 k2가 합류할 수 있어야 한다
SELECT tests.slot('00000000-0000-4000-c000-0000000006a3', '00000000-0000-4000-a000-0000000006b4', date_trunc('minute', NOW()) + INTERVAL '30 minutes');
INSERT INTO reports (id, reporter_id, target_user_id, slot_id, reason) VALUES
  ('00000000-0000-4000-a000-0000000006e1', '00000000-0000-4000-a000-0000000006b2', '00000000-0000-4000-a000-0000000006b1', '00000000-0000-4000-c000-0000000006a1', 'unsafe'),
  ('00000000-0000-4000-a000-0000000006e2', '00000000-0000-4000-a000-0000000006b2', '00000000-0000-4000-a000-0000000006b4', '00000000-0000-4000-c000-0000000006a3', 'spam');
SELECT is((SELECT status FROM slots WHERE id = '00000000-0000-4000-c000-0000000006a1'), 'confirmed', '준비: X 확정');
SELECT is_empty($$SELECT * FROM tests.invariant_violations() WHERE detail NOT LIKE '%00000000-0000-4000-c000-0000000006a2%'$$, '준비: 위반 없음');
DELETE FROM notifications WHERE user_id::TEXT LIKE '00000000-0000-4000-a000-0000000006b_';

-- 1. 클라이언트는 호출·열람할 수 없다
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-0000000006b7');
SELECT throws_ok($$SELECT admin_cancel_slot('00000000-0000-4000-c000-0000000006a1', auth.uid(), 'safety', 'x')$$,
  '42501', NULL, 'authenticated(운영자 본인이어도): 호출 불가');
SELECT throws_ok($$SELECT * FROM slot_cancellations$$, '42501', NULL, 'authenticated: 취소 기록 열람 불가');
SELECT tests.act_as('anon');
SELECT throws_ok($$SELECT * FROM slot_cancellations$$, '42501', NULL, 'anon: 취소 기록 열람 불가');

-- 2. 운영자 확인과 입력 검사 (아무것도 바뀌지 않는다)
SELECT tests.act_as('service_role');
SELECT throws_ok($$INSERT INTO slot_cancellations (slot_id, operator_id, reason, note, previous_status, cancelled_participants, checked_in_kept)
  VALUES ('00000000-0000-4000-c000-0000000006a1', '00000000-0000-4000-a000-0000000006b7', 'other', 'x', 'open', 0, 0)$$,
  '42501', NULL, 'service_role: 기록 직접 쓰기 불가(RPC만)');
SELECT is(admin_cancel_slot('00000000-0000-4000-c000-0000000006a1', '00000000-0000-4000-a000-0000000006b2', 'safety', 'x') ->> 'code',
  'NOT_OPERATOR', '운영자가 아닌 id 거부');
SELECT is(admin_cancel_slot('00000000-0000-4000-c000-0000000006a1', '00000000-0000-4000-a000-0000000006b8', 'safety', 'x') ->> 'code',
  'NOT_OPERATOR', '회수된 운영자 거부');
SELECT is(admin_cancel_slot('00000000-0000-4000-c000-0000000006a1', '00000000-0000-4000-a000-0000000006b7', 'weather', 'x') ->> 'code',
  'INVALID_INPUT', '모르는 사유 코드 거부');
SELECT is(admin_cancel_slot('00000000-0000-4000-c000-0000000006a1', '00000000-0000-4000-a000-0000000006b7', 'safety', '  ') ->> 'code',
  'INVALID_INPUT', '메모가 비면 거부');
SELECT is(admin_cancel_slot('00000000-0000-4000-c000-0000000006a1', '00000000-0000-4000-a000-0000000006b7', 'safety', repeat('a', 501)) ->> 'code',
  'INVALID_INPUT', '메모 501자 거부');
SELECT is(admin_cancel_slot('00000000-0000-4000-c000-0000000006a1', '00000000-0000-4000-a000-0000000006b7', 'safety', 'x', '00000000-0000-4000-a000-0000000006e2') ->> 'code',
  'INVALID_INPUT', '다른 모임의 신고는 연결할 수 없다');
SELECT is(admin_cancel_slot(gen_random_uuid(), '00000000-0000-4000-a000-0000000006b7', 'safety', 'x') ->> 'code',
  'SLOT_NOT_FOUND', '없는 모임');
SELECT is(admin_cancel_slot('00000000-0000-4000-c000-0000000006a2', '00000000-0000-4000-a000-0000000006b7', 'safety', 'x') ->> 'code',
  'SLOT_CLOSED', '종료 시각이 지난 모임은 취소하지 않는다');
SELECT is((SELECT count(*)::INT FROM slot_cancellations), 0, '실패하면 기록이 없다');
SELECT is((SELECT count(*)::INT FROM notifications WHERE user_id::TEXT LIKE '00000000-0000-4000-a000-0000000006b_'), 0, '실패하면 알림이 없다');

-- 3. 진행 중인 모임 강제 취소
SELECT is(admin_cancel_slot('00000000-0000-4000-c000-0000000006a1', '00000000-0000-4000-a000-0000000006b7', 'safety', '  host reported unsafe  ', '00000000-0000-4000-a000-0000000006e1'),
  '{"ok": true, "cancelled_participants": 2, "checked_in_kept": 1, "notified": 3}'::JSONB, '취소 결과');
SELECT is((SELECT status FROM slots WHERE id = '00000000-0000-4000-c000-0000000006a1'), 'cancelled', '모임 cancelled');
SELECT is((tests.part('00000000-0000-4000-c000-0000000006a1', '00000000-0000-4000-a000-0000000006b1')).status, 'cancelled', '호스트 cancelled');
SELECT is((SELECT row(status, late_cancel)::TEXT FROM participants WHERE slot_id = '00000000-0000-4000-c000-0000000006a1' AND user_id = '00000000-0000-4000-a000-0000000006b2'),
  row('cancelled', false)::TEXT, '게스트 cancelled, 늦은 취소 아님');
SELECT is((tests.part('00000000-0000-4000-c000-0000000006a1', '00000000-0000-4000-a000-0000000006b3')).status, 'checked_in', '체크인한 사람은 그대로');
SELECT is((SELECT count(*)::INT FROM users WHERE id::TEXT LIKE '00000000-0000-4000-a000-0000000006b_' AND manner_score <> (SELECT manner_score FROM users WHERE id = '00000000-0000-4000-a000-0000000006b8')),
  0, '매너 점수 차감 없음');
SELECT results_eq($$SELECT user_id::TEXT, email_state FROM notifications WHERE type = 'slot_cancelled'
                    AND payload = '{"slot_id": "00000000-0000-4000-c000-0000000006a1"}'::JSONB ORDER BY user_id$$,
  $$VALUES ('00000000-0000-4000-a000-0000000006b1', 'pending'), ('00000000-0000-4000-a000-0000000006b2', 'pending'), ('00000000-0000-4000-a000-0000000006b3', 'pending')$$,
  '활성 참가자 전원(체크인 포함)에게 slot_cancelled 알림, 이메일 대기');
SELECT is((SELECT row(operator_id, reason, note, report_id, previous_status, cancelled_participants, checked_in_kept)::TEXT
             FROM slot_cancellations WHERE slot_id = '00000000-0000-4000-c000-0000000006a1'),
  row('00000000-0000-4000-a000-0000000006b7'::UUID, 'safety', 'host reported unsafe', '00000000-0000-4000-a000-0000000006e1'::UUID, 'confirmed', 2, 1)::TEXT,
  '기록: 운영자, 사유, 메모(앞뒤 공백 제거), 신고, 이전 상태, 인원');
SELECT is(admin_cancel_slot('00000000-0000-4000-c000-0000000006a1', '00000000-0000-4000-a000-0000000006b7', 'other', 'again') ->> 'code',
  'SLOT_CLOSED', '이미 취소된 모임');

-- 4. 같은 시간대가 풀려 다른 모임에 합류할 수 있다(인수 조건)
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-0000000006b2');
SELECT is(join_slot('00000000-0000-4000-c000-0000000006a3', false, false) ->> 'ok', 'true', '취소된 모임의 게스트가 같은 시간대 모임에 합류');
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-0000000006b1');
SELECT is(join_slot('00000000-0000-4000-c000-0000000006a3', false, false) ->> 'ok', 'true', '취소된 모임의 호스트도 합류');

SELECT tests.act_as('postgres');
-- E는 일부러 종료 후에도 confirmed로 둔 픽스처(크론 전)라 불변식 검사에서 뺀다
SELECT is_empty($$SELECT * FROM tests.invariant_violations() WHERE detail NOT LIKE '%00000000-0000-4000-c000-0000000006a2%'$$, '불변식: 끝(불변식 5 포함)');

SELECT * FROM finish();
ROLLBACK;
