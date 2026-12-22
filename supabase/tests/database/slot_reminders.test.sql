-- I-7 모임 리마인더(slot_maintenance 5단계) 검증 (pgTAP). 시간 조작: 시작 시각을 NOW() 기준으로 넣고 직접 부른다. 끝에 롤백한다.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
\ir ../helpers/seed-fixture.psql

SELECT no_plan();

INSERT INTO auth.users (id, aud, role, email)
SELECT ('00000000-0000-4000-a000-0000000007' || lpad(n::TEXT, 2, '0'))::UUID, 'authenticated', 'authenticated', 'r' || n || '@test.local'
  FROM generate_series(1, 12) n;
UPDATE users SET nationality = 'US', age_group = '30s', gender = 'female', languages = '{en}',
                 adult_confirmed_at = NOW(), legal_version = legal_version(), is_onboarded = TRUE
 WHERE id::TEXT LIKE '00000000-0000-4000-a000-0000000007__';

CREATE FUNCTION pg_temp.u(n INT) RETURNS UUID LANGUAGE sql AS $$ SELECT ('00000000-0000-4000-a000-0000000007' || lpad(n::TEXT, 2, '0'))::UUID $$;
CREATE FUNCTION pg_temp.s(n INT) RETURNS UUID LANGUAGE sql AS $$ SELECT ('00000000-0000-4000-8000-0000000007f' || n)::UUID $$;
-- 모임 하나: 시작이 지금부터 p_start 뒤, 90분짜리
CREATE FUNCTION pg_temp.slot(n INT, p_host INT, p_start INTERVAL, p_status TEXT) RETURNS VOID LANGUAGE sql AS $$
  INSERT INTO slots (id, host_id, category_code, venue_id, title, start_time, end_time, status,
                     min_participants, max_participants, cancel_deadline, checkin_method, confirm_deadline,
                     venue_source, joined_count)
  VALUES (pg_temp.s(n), pg_temp.u(p_host), 'dining_meal', '00000000-0000-4000-8000-000000000201', 'reminder ' || n,
          NOW() + p_start, NOW() + p_start + INTERVAL '90 minutes', p_status, 2, 6,
          NOW() + p_start - INTERVAL '2 hours', 'venue_qr', NOW() + p_start - INTERVAL '1 hour', 'partner', 2)
$$;
CREATE FUNCTION pg_temp.join(n INT, p_user INT, p_role TEXT, p_status TEXT) RETURNS VOID LANGUAGE sql AS $$
  INSERT INTO participants (slot_id, user_id, role, status, during)
  SELECT id, pg_temp.u(p_user), p_role, p_status, tstzrange(start_time, end_time) FROM slots WHERE id = pg_temp.s(n)
$$;
CREATE FUNCTION pg_temp.reminded(n INT) RETURNS INT[] LANGUAGE sql AS $$
  SELECT COALESCE(array_agg(right(user_id::TEXT, 2)::INT ORDER BY user_id), '{}')
    FROM notifications WHERE type = 'reminder' AND payload->>'slot_id' = pg_temp.s(n)::TEXT
$$;

-- 1: 확정, 90분 뒤 시작(창 안). 호스트 1, 게스트 2(joined), 3(체크인함), 4(취소함)
SELECT pg_temp.slot(1, 1, INTERVAL '90 minutes', 'confirmed');
SELECT pg_temp.join(1, 1, 'host', 'joined');
SELECT pg_temp.join(1, 2, 'guest', 'joined');
SELECT pg_temp.join(1, 3, 'guest', 'checked_in');
SELECT pg_temp.join(1, 4, 'guest', 'cancelled');
-- 2: 확정, 3시간 뒤 시작(아직 창 밖)
SELECT pg_temp.slot(2, 5, INTERVAL '3 hours', 'confirmed');
SELECT pg_temp.join(2, 5, 'host', 'joined');
-- 3: 미확정(open), 100분 뒤 시작, 확정 마감 전(자동 취소되지 않음)
SELECT pg_temp.slot(3, 6, INTERVAL '100 minutes', 'open');
SELECT pg_temp.join(3, 6, 'host', 'joined');
-- 4: 정원 마감(full), 10분 뒤 시작(늦게 확정돼도 시작 전이면 보낸다)
SELECT pg_temp.slot(4, 7, INTERVAL '10 minutes', 'full');
SELECT pg_temp.join(4, 7, 'host', 'joined');
-- 5: 확정, 이미 시작함
SELECT pg_temp.slot(5, 8, INTERVAL '-5 minutes', 'confirmed');
SELECT pg_temp.join(5, 8, 'host', 'joined');

SELECT is(reminder_lead(), INTERVAL '2 hours', '리마인더는 시작 2시간 전부터');
SELECT slot_maintenance();

SELECT is(pg_temp.reminded(1), ARRAY[1, 2], '확정 모임: 참여 중인 호스트·게스트만(체크인한 사람, 취소한 사람 제외)');
SELECT is(pg_temp.reminded(2), '{}'::INT[], '3시간 뒤 시작: 아직 보내지 않는다');
SELECT is(pg_temp.reminded(3), '{}'::INT[], '미확정 모임에는 보내지 않는다');
SELECT is(pg_temp.reminded(4), ARRAY[7], 'full 모임, 2시간 안에 들어와도 시작 전이면 보낸다');
SELECT is(pg_temp.reminded(5), '{}'::INT[], '이미 시작한 모임에는 보내지 않는다');

-- 이메일도 보낸다(수신을 켠 사용자는 pending)
SELECT ok('reminder' = ANY(email_notification_types()), '리마인더는 이메일 대상');
SELECT is((SELECT array_agg(DISTINCT email_state) FROM notifications WHERE type = 'reminder'), ARRAY['pending'], '이메일 발송 대기');

-- 다시 돌려도 한 번만
SELECT slot_maintenance();
SELECT is((SELECT COUNT(*)::INT FROM notifications WHERE type = 'reminder'), 3, '다시 실행해도 같은 사람에게 두 번 보내지 않는다');

-- 늦게 합류한 사람은 다음 실행에서 받는다
SELECT pg_temp.join(1, 9, 'guest', 'joined');
SELECT slot_maintenance();
SELECT is(pg_temp.reminded(1), ARRAY[1, 2, 9], '창 안에 합류한 사람은 다음 실행에서 받는다');

-- 나갔다가 다시 합류해도 두 번 보내지 않는다
UPDATE participants SET status = 'cancelled' WHERE slot_id = pg_temp.s(1) AND user_id = pg_temp.u(2);
UPDATE participants SET status = 'joined' WHERE slot_id = pg_temp.s(1) AND user_id = pg_temp.u(2);
SELECT slot_maintenance();
SELECT is((SELECT COUNT(*)::INT FROM notifications WHERE type = 'reminder' AND user_id = pg_temp.u(2)), 1, '다시 합류해도 한 번');

-- 취소돼도 이미 보낸 리마인더는 남는다
UPDATE slots SET status = 'cancelled' WHERE id = pg_temp.s(4);
SELECT slot_maintenance();
SELECT is(pg_temp.reminded(4), ARRAY[7], '취소된 모임의 리마인더는 지우지 않는다');

-- 미확정 모임이 창 안에서 확정되면 다음 실행에서 보낸다
UPDATE slots SET status = 'confirmed' WHERE id = pg_temp.s(3);
SELECT slot_maintenance();
SELECT is(pg_temp.reminded(3), ARRAY[6], '창 안에서 확정되면 다음 실행에서 보낸다');

-- 다른 종류 알림은 같은 모임에 여러 번 있어도 된다(중복 막기는 리마인더만)
INSERT INTO notifications (user_id, type, payload) VALUES
  (pg_temp.u(1), 'slot_confirmed', jsonb_build_object('slot_id', pg_temp.s(1))),
  (pg_temp.u(1), 'slot_confirmed', jsonb_build_object('slot_id', pg_temp.s(1)));
SELECT pass('다른 종류는 중복 제약이 없다');
SELECT throws_ok($$INSERT INTO notifications (user_id, type, payload) VALUES (pg_temp.u(1), 'reminder', jsonb_build_object('slot_id', pg_temp.s(1)))$$,
                 '23505', NULL, '같은 모임 리마인더를 직접 두 번 넣을 수도 없다');

-- 권한
SELECT ok(NOT has_function_privilege('authenticated', 'reminder_lead()', 'EXECUTE'), 'reminder_lead는 서버 전용');
SELECT ok(NOT has_function_privilege('anon', 'reminder_lead()', 'EXECUTE'), 'anon 실행 불가');

SELECT * FROM finish();
ROLLBACK;
