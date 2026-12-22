-- JT-902 핵심 RPC 통합 테스트: 호스트 이탈 승계, 재합류(UPSERT), 불변식 검사 헬퍼 (pgTAP).
-- 동시 합류는 rpc_concurrency.test.sql, 교체 롤백은 swap.test.sql. 실행: pnpm test:db. 끝에 롤백한다.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
-- 시드의 가상 숙소·장소(고정 id). 시드 없는 DB에서도 트랜잭션 안에서 만들고 끝에 롤백한다
\ir ../helpers/seed-fixture.psql

SELECT no_plan();

CREATE SCHEMA tests;
GRANT USAGE ON SCHEMA tests TO authenticated;
\ir ../helpers/invariants.psql

CREATE FUNCTION tests.act_as(p_role TEXT, p_uid UUID DEFAULT NULL) RETURNS VOID
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims',
    CASE WHEN p_role = 'postgres' THEN '' ELSE json_build_object('sub', p_uid, 'role', p_role)::TEXT END, TRUE);
  PERFORM set_config('role', p_role, TRUE);
END $$;

-- 사용자 f1~f8 (온보딩·성인 확인 완료)
INSERT INTO auth.users (id, aud, role, email)
SELECT ('00000000-0000-4000-a000-0000000000f' || n)::UUID, 'authenticated', 'authenticated', 'f' || n || '@test.local'
  FROM generate_series(1, 8) n;
UPDATE users SET nationality = 'US', age_group = '30s', gender = 'female', languages = '{en}',
                 adult_confirmed_at = NOW(), legal_version = legal_version(), is_onboarded = TRUE
 WHERE id::TEXT LIKE '00000000-0000-4000-a000-0000000000f_';

-- 테스트용 모임: p_hours 뒤 시작(90분), 호스트 참가 포함, 상태는 서버 함수로 계산
CREATE FUNCTION tests.slot(p_id UUID, p_host UUID, p_hours INT, p_min INT, p_max INT,
                           p_cancel_deadline TIMESTAMPTZ DEFAULT NULL) RETURNS VOID
LANGUAGE plpgsql AS $$
DECLARE
  v_start TIMESTAMPTZ := date_trunc('hour', NOW()) + make_interval(hours => p_hours);
BEGIN
  INSERT INTO slots (id, host_id, category_code, venue_id, title, start_time, end_time,
                     min_participants, max_participants, cancel_deadline, checkin_method, confirm_deadline, venue_source)
  VALUES (p_id, p_host, 'dining_meal', '00000000-0000-4000-8000-000000000201', 'core-' || p_id,
          v_start, v_start + INTERVAL '90 minutes', p_min, p_max,
          COALESCE(p_cancel_deadline, v_start - INTERVAL '2 hours'), 'venue_qr', v_start - INTERVAL '1 hour', 'partner');
  INSERT INTO participants (slot_id, user_id, role, during)
  VALUES (p_id, p_host, 'host', tstzrange(v_start, v_start + INTERVAL '90 minutes'));
  PERFORM refresh_slot_status(p_id);
END $$;

CREATE FUNCTION tests.join(p_slot UUID, p_user UUID, p_share BOOLEAN DEFAULT FALSE) RETURNS JSONB
LANGUAGE plpgsql AS $$
DECLARE v JSONB;
BEGIN
  PERFORM tests.act_as('authenticated', p_user);
  v := join_slot(p_slot, FALSE, p_share);
  PERFORM tests.act_as('postgres');
  RETURN v;
END $$;

CREATE FUNCTION tests.leave(p_slot UUID, p_user UUID) RETURNS JSONB
LANGUAGE plpgsql AS $$
DECLARE v JSONB;
BEGIN
  PERFORM tests.act_as('authenticated', p_user);
  v := leave_slot(p_slot);
  PERFORM tests.act_as('postgres');
  RETURN v;
END $$;

CREATE FUNCTION tests.part(p_slot UUID, p_user UUID) RETURNS participants
LANGUAGE sql AS $$ SELECT * FROM participants WHERE slot_id = p_slot AND user_id = p_user $$;

-- ---------------------------------------------------------------------
-- 0. 헬퍼가 위반을 실제로 찾는다(대조군). 깨뜨린 뒤 확인하고 되돌린다.
-- ---------------------------------------------------------------------
SELECT tests.slot('00000000-0000-4000-c000-0000000000a0', '00000000-0000-4000-a000-0000000000f8', 200, 2, 6);
SELECT is_empty($$SELECT * FROM tests.invariant_violations()$$, '준비: 위반 없음');
SAVEPOINT broken;
UPDATE slots SET joined_count = 3, status = 'confirmed', host_id = '00000000-0000-4000-a000-0000000000f7'
 WHERE id = '00000000-0000-4000-c000-0000000000a0';
UPDATE participants SET status = 'joined' WHERE slot_id = '00000000-0000-4000-c000-0000000000a0';
SELECT results_eq($$SELECT DISTINCT inv FROM tests.invariant_violations() ORDER BY 1$$,
  ARRAY['2','3','4'], '헬퍼: joined_count·status·호스트 불일치를 찾는다');
UPDATE slots SET status = 'cancelled' WHERE id = '00000000-0000-4000-c000-0000000000a0';
SELECT results_eq($$SELECT DISTINCT inv FROM tests.invariant_violations() ORDER BY 1$$,
  ARRAY['5'], '헬퍼: 취소 모임에 남은 joined 참가자를 찾는다');
ROLLBACK TO SAVEPOINT broken;
SELECT is_empty($$SELECT * FROM tests.invariant_violations()$$, '되돌리면 위반 없음');

-- ---------------------------------------------------------------------
-- 1. 호스트 이탈 승계 (02 2.4)
--   b1: 호스트 f1, 게스트 f2(먼저 합류)·f3. min 2, max 6
-- ---------------------------------------------------------------------
SELECT tests.slot('00000000-0000-4000-c000-0000000000b1', '00000000-0000-4000-a000-0000000000f1', 48, 2, 6);
SELECT is(tests.join('00000000-0000-4000-c000-0000000000b1', '00000000-0000-4000-a000-0000000000f2') ->> 'ok', 'true', 'f2 합류');
SELECT is(tests.join('00000000-0000-4000-c000-0000000000b1', '00000000-0000-4000-a000-0000000000f3') ->> 'ok', 'true', 'f3 합류');
-- 한 트랜잭션 안에서는 NOW()가 같으므로 합류 순서를 시각으로 정해 둔다
UPDATE participants SET joined_at = NOW() - INTERVAL '2 minutes'
 WHERE slot_id = '00000000-0000-4000-c000-0000000000b1' AND user_id = '00000000-0000-4000-a000-0000000000f2';
UPDATE participants SET joined_at = NOW() - INTERVAL '1 minute'
 WHERE slot_id = '00000000-0000-4000-c000-0000000000b1' AND user_id = '00000000-0000-4000-a000-0000000000f3';
SELECT is((SELECT status FROM slots WHERE id = '00000000-0000-4000-c000-0000000000b1'), 'confirmed', '3명: 확정');

SELECT is(tests.leave('00000000-0000-4000-c000-0000000000b1', '00000000-0000-4000-a000-0000000000f1'),
  '{"ok": true, "late_cancel": false}'::JSONB, '호스트 f1이 떠난다(마감 전)');
SELECT is((tests.part('00000000-0000-4000-c000-0000000000b1', '00000000-0000-4000-a000-0000000000f2')).role, 'host',
  '가장 먼저 합류한 게스트 f2가 호스트가 된다');
SELECT is((tests.part('00000000-0000-4000-c000-0000000000b1', '00000000-0000-4000-a000-0000000000f3')).role, 'guest',
  'f3은 게스트 그대로');
SELECT is((SELECT host_id FROM slots WHERE id = '00000000-0000-4000-c000-0000000000b1'),
  '00000000-0000-4000-a000-0000000000f2'::UUID, 'slots.host_id도 f2');
SELECT is((SELECT COUNT(*)::INT FROM notifications WHERE user_id = '00000000-0000-4000-a000-0000000000f2'
            AND type = 'host_promoted' AND payload ->> 'slot_id' = '00000000-0000-4000-c000-0000000000b1'), 1,
  'f2에게 host_promoted 알림');
SELECT is((SELECT joined_count FROM slots WHERE id = '00000000-0000-4000-c000-0000000000b1'), 2, '인원 2');
SELECT is((SELECT status FROM slots WHERE id = '00000000-0000-4000-c000-0000000000b1'), 'confirmed', '2명(min 2): 확정 유지');
SELECT is_empty($$SELECT * FROM tests.invariant_violations()$$, '불변식: 첫 승계 후');

SELECT is(tests.leave('00000000-0000-4000-c000-0000000000b1', '00000000-0000-4000-a000-0000000000f2') ->> 'ok', 'true',
  '승계한 호스트 f2도 떠난다');
SELECT is((SELECT host_id FROM slots WHERE id = '00000000-0000-4000-c000-0000000000b1'),
  '00000000-0000-4000-a000-0000000000f3'::UUID, '남은 게스트 f3이 호스트');
SELECT is((SELECT status FROM slots WHERE id = '00000000-0000-4000-c000-0000000000b1'), 'open', '1명: 확정 해제');
SELECT is((SELECT COUNT(*)::INT FROM notifications WHERE user_id = '00000000-0000-4000-a000-0000000000f3'
            AND type IN ('host_promoted', 'slot_unconfirmed')), 2, 'f3에게 승계·확정 해제 알림');
SELECT is_empty($$SELECT * FROM tests.invariant_violations()$$, '불변식: 두 번째 승계 후');

SELECT is(tests.leave('00000000-0000-4000-c000-0000000000b1', '00000000-0000-4000-a000-0000000000f3'),
  '{"ok": true, "slot_cancelled": true}'::JSONB, '혼자 남은 호스트가 떠나면 모임 취소');
SELECT is((SELECT status FROM slots WHERE id = '00000000-0000-4000-c000-0000000000b1'), 'cancelled', '취소됨');
SELECT is((SELECT COUNT(*)::INT FROM participants
            WHERE slot_id = '00000000-0000-4000-c000-0000000000b1' AND status IN ('joined','checked_in')), 0,
  '활성 참가자 없음');
SELECT is_empty($$SELECT * FROM tests.invariant_violations()$$, '불변식: 취소 후');

-- 마감 이후 호스트 이탈: 늦은 취소(−0.5, 예시값)이고 승계는 그대로
SELECT tests.slot('00000000-0000-4000-c000-0000000000b2', '00000000-0000-4000-a000-0000000000f4', 30, 2, 6,
                  NOW() - INTERVAL '1 minute');
SELECT tests.join('00000000-0000-4000-c000-0000000000b2', '00000000-0000-4000-a000-0000000000f5');
SELECT is(tests.leave('00000000-0000-4000-c000-0000000000b2', '00000000-0000-4000-a000-0000000000f4'),
  '{"ok": true, "late_cancel": true}'::JSONB, '마감 이후 호스트 이탈은 늦은 취소');
SELECT is((SELECT manner_score FROM users WHERE id = '00000000-0000-4000-a000-0000000000f4'), 36.0::NUMERIC, '매너 점수 −0.5');
SELECT is((SELECT host_id FROM slots WHERE id = '00000000-0000-4000-c000-0000000000b2'),
  '00000000-0000-4000-a000-0000000000f5'::UUID, '늦은 취소여도 승계');
SELECT is_empty($$SELECT * FROM tests.invariant_violations()$$, '불변식: 늦은 호스트 이탈 후');

-- ---------------------------------------------------------------------
-- 2. 재합류 (UPSERT, 02 2.3 부작용)
--   c1: 호스트 f6, 게스트 f7
-- ---------------------------------------------------------------------
SELECT tests.slot('00000000-0000-4000-c000-0000000000c1', '00000000-0000-4000-a000-0000000000f6', 72, 3, 6);
SELECT tests.join('00000000-0000-4000-c000-0000000000c1', '00000000-0000-4000-a000-0000000000f7');
CREATE TEMP TABLE first_row AS
  SELECT id FROM participants WHERE slot_id = '00000000-0000-4000-c000-0000000000c1'
                                 AND user_id = '00000000-0000-4000-a000-0000000000f7';
SELECT is(tests.join('00000000-0000-4000-c000-0000000000c1', '00000000-0000-4000-a000-0000000000f7') ->> 'code',
  'ALREADY_JOINED', '이미 참여 중이면 ALREADY_JOINED');
SELECT is(tests.leave('00000000-0000-4000-c000-0000000000c1', '00000000-0000-4000-a000-0000000000f7') ->> 'ok', 'true', 'f7이 나간다');
SELECT is((tests.part('00000000-0000-4000-c000-0000000000c1', '00000000-0000-4000-a000-0000000000f7')).status, 'cancelled', 'cancelled');
SELECT is((SELECT joined_count FROM slots WHERE id = '00000000-0000-4000-c000-0000000000c1'), 1, '인원 1');

-- 마감 이후에 나간 것으로 바꿔 두고(late_cancel) 다시 합류하면 새 참가로 복구된다
UPDATE participants SET late_cancel = TRUE
 WHERE slot_id = '00000000-0000-4000-c000-0000000000c1' AND user_id = '00000000-0000-4000-a000-0000000000f7';
SELECT is(tests.join('00000000-0000-4000-c000-0000000000c1', '00000000-0000-4000-a000-0000000000f7', TRUE) ->> 'ok', 'true',
  '나간 모임에 다시 합류');
SELECT is((SELECT COUNT(*)::INT FROM participants WHERE slot_id = '00000000-0000-4000-c000-0000000000c1'
            AND user_id = '00000000-0000-4000-a000-0000000000f7'), 1, '참가 행은 하나(UPSERT)');
SELECT is((tests.part('00000000-0000-4000-c000-0000000000c1', '00000000-0000-4000-a000-0000000000f7')).id,
  (SELECT id FROM first_row), '같은 행을 복구한다');
SELECT ok((SELECT status = 'joined' AND role = 'guest' AND cancelled_at IS NULL AND NOT late_cancel AND share_social
             FROM participants WHERE slot_id = '00000000-0000-4000-c000-0000000000c1'
              AND user_id = '00000000-0000-4000-a000-0000000000f7'),
  '복구: joined, guest, cancelled_at 없음, late_cancel=false, share_social 갱신');
SELECT is((SELECT joined_count FROM slots WHERE id = '00000000-0000-4000-c000-0000000000c1'), 2, '인원 2');
SELECT is_empty($$SELECT * FROM tests.invariant_violations()$$, '불변식: 재합류 후');

-- 승계로 호스트가 바뀐 모임에 원래 호스트가 다시 합류하면 게스트다
SELECT is(tests.join('00000000-0000-4000-c000-0000000000b2', '00000000-0000-4000-a000-0000000000f4') ->> 'ok', 'true',
  '떠난 호스트 f4가 다시 합류');
SELECT is((tests.part('00000000-0000-4000-c000-0000000000b2', '00000000-0000-4000-a000-0000000000f4')).role, 'guest',
  '원래 호스트는 게스트로 돌아온다');
SELECT is((SELECT host_id FROM slots WHERE id = '00000000-0000-4000-c000-0000000000b2'),
  '00000000-0000-4000-a000-0000000000f5'::UUID, '호스트는 승계한 f5 그대로');
SELECT is_empty($$SELECT * FROM tests.invariant_violations()$$, '불변식: 원래 호스트 재합류 후');

-- 취소된 모임에는 다시 합류할 수 없다
SELECT is(tests.join('00000000-0000-4000-c000-0000000000b1', '00000000-0000-4000-a000-0000000000f2') ->> 'code',
  'SLOT_CLOSED', '취소된 모임에 재합류하면 SLOT_CLOSED');

-- 정원이 찬 모임에 재합류하려 하면 SLOT_FULL이고 행은 cancelled 그대로
SELECT tests.slot('00000000-0000-4000-c000-0000000000c2', '00000000-0000-4000-a000-0000000000f8', 96, 2, 2);
SELECT tests.join('00000000-0000-4000-c000-0000000000c2', '00000000-0000-4000-a000-0000000000f1');
SELECT tests.leave('00000000-0000-4000-c000-0000000000c2', '00000000-0000-4000-a000-0000000000f1');
SELECT tests.join('00000000-0000-4000-c000-0000000000c2', '00000000-0000-4000-a000-0000000000f2');
SELECT is((SELECT status FROM slots WHERE id = '00000000-0000-4000-c000-0000000000c2'), 'full', '자리가 다시 찼다');
SELECT is(tests.join('00000000-0000-4000-c000-0000000000c2', '00000000-0000-4000-a000-0000000000f1') ->> 'code',
  'SLOT_FULL', '찬 모임에 재합류하면 SLOT_FULL');
SELECT is((tests.part('00000000-0000-4000-c000-0000000000c2', '00000000-0000-4000-a000-0000000000f1')).status, 'cancelled',
  '거절되면 행은 cancelled 그대로');
SELECT is_empty($$SELECT * FROM tests.invariant_violations()$$, '불변식: 끝');

SELECT * FROM finish();
ROLLBACK;
