-- JT-901 크론 등록·감시와 slot_maintenance 통합 테스트 (pgTAP). 실행: pnpm test:db. 끝에 롤백한다.
-- 시간 조작: 지난 시각으로 행을 넣고 slot_maintenance()를 직접 부른다.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
-- 시드의 가상 숙소·장소(고정 id). 시드 없는 DB에서도 트랜잭션 안에서 만들고 끝에 롤백한다
\ir ../helpers/seed-fixture.psql

SELECT no_plan();

-- ---------------------------------------------------------------------
-- 1. 등록
-- ---------------------------------------------------------------------
SELECT is((SELECT schedule FROM cron.job WHERE jobname = 'jt-slot-maintenance'), '*/5 * * * *',
  'jt-slot-maintenance는 5분마다');
SELECT ok((SELECT command LIKE '%slot_maintenance()%' AND active FROM cron.job WHERE jobname = 'jt-slot-maintenance'),
  'jt-slot-maintenance는 slot_maintenance()를 실행(활성)');
SELECT is((SELECT schedule FROM cron.job WHERE jobname = 'jt-email-dispatch'), '* * * * *',
  'jt-email-dispatch는 1분마다');
SELECT ok((SELECT command LIKE '%request_email_dispatch()%' FROM cron.job WHERE jobname = 'jt-email-dispatch'),
  'jt-email-dispatch는 request_email_dispatch()를 실행');
SELECT ok((SELECT command LIKE '%job_run_details%7 days%' FROM cron.job WHERE jobname = 'jt-cron-history-purge'),
  '실행 기록은 7일만 보관');
SELECT is((SELECT COUNT(*)::INT FROM cron.job WHERE jobname LIKE 'jt-%'), 3, '잡은 3개(다시 적용해도 늘지 않음)');
SELECT is(ARRAY(SELECT job_name FROM cron_monitors ORDER BY job_name),
  ARRAY['jt-email-dispatch','jt-slot-maintenance'], '감시 대상은 두 잡');

-- ---------------------------------------------------------------------
-- 2. 권한: 감시 함수·표는 서버 전용
-- ---------------------------------------------------------------------
SELECT ok(NOT has_function_privilege('anon', 'cron_health()', 'EXECUTE'), 'anon은 cron_health 실행 불가');
SELECT ok(NOT has_function_privilege('authenticated', 'cron_health()', 'EXECUTE'), 'authenticated는 cron_health 실행 불가');
SELECT ok(has_function_privilege('service_role', 'cron_health()', 'EXECUTE'), 'service_role은 cron_health 실행 가능');
SELECT ok((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.cron_monitors'::regclass), 'cron_monitors RLS 켜짐');
SELECT ok(NOT has_table_privilege('authenticated', 'cron_monitors', 'SELECT'), 'authenticated는 cron_monitors를 읽을 수 없다');
SELECT ok(NOT has_table_privilege('anon', 'cron_monitors', 'SELECT'), 'anon은 cron_monitors를 읽을 수 없다');

-- ---------------------------------------------------------------------
-- 3. cron_health: 지연·실패·비활성·미등록
--   테스트용 잡은 커밋되지 않아 실제 스케줄러가 실행하지 않는다. 실행 기록은 직접 넣는다
--   (runid 시퀀스는 postgres가 쓸 수 없어 음수 runid를 직접 준다).
-- ---------------------------------------------------------------------
SELECT cron.schedule('jt-test-fresh', '* * * * *', 'SELECT 1');
SELECT cron.schedule('jt-test-late', '* * * * *', 'SELECT 1');
INSERT INTO cron_monitors (job_name, max_lag) VALUES
  ('jt-test-fresh', INTERVAL '5 minutes'), ('jt-test-late', INTERVAL '5 minutes'), ('jt-test-missing', INTERVAL '5 minutes');

CREATE TEMP VIEW h AS SELECT * FROM cron_health() WHERE job_name LIKE 'jt-test-%';

SELECT is((SELECT healthy FROM h WHERE job_name = 'jt-test-fresh'), FALSE, '실행 기록이 없으면 비정상(배포 직후)');
SELECT ok((SELECT last_success_at IS NULL AND last_status IS NULL FROM h WHERE job_name = 'jt-test-fresh'), '기록 없음');

INSERT INTO cron.job_run_details (runid, jobid, status, start_time, end_time)
SELECT -1, jobid, 'succeeded', NOW() - INTERVAL '61 seconds', NOW() - INTERVAL '60 seconds' FROM cron.job WHERE jobname = 'jt-test-fresh';
SELECT is((SELECT healthy FROM h WHERE job_name = 'jt-test-fresh'), TRUE, '1분 전 성공: 정상');
SELECT is((SELECT last_status FROM h WHERE job_name = 'jt-test-fresh'), 'succeeded', '마지막 상태');

INSERT INTO cron.job_run_details (runid, jobid, status, return_message, start_time, end_time)
SELECT -2, jobid, 'failed', 'boom', NOW() - INTERVAL '30 seconds', NOW() - INTERVAL '29 seconds' FROM cron.job WHERE jobname = 'jt-test-fresh';
SELECT is((SELECT healthy FROM h WHERE job_name = 'jt-test-fresh'), FALSE, '가장 최근 실행이 실패면 비정상');
SELECT is((SELECT last_status FROM h WHERE job_name = 'jt-test-fresh'), 'failed', '실패가 보인다');

INSERT INTO cron.job_run_details (runid, jobid, status, start_time, end_time)
SELECT -3, jobid, 'succeeded', NOW() - INTERVAL '5 seconds', NOW() - INTERVAL '4 seconds' FROM cron.job WHERE jobname = 'jt-test-fresh';
SELECT is((SELECT healthy FROM h WHERE job_name = 'jt-test-fresh'), TRUE, '다음 실행이 성공하면 다시 정상');

INSERT INTO cron.job_run_details (runid, jobid, status, start_time, end_time)
SELECT -4, jobid, 'succeeded', NOW() - INTERVAL '10 minutes', NOW() - INTERVAL '10 minutes' FROM cron.job WHERE jobname = 'jt-test-late';
SELECT is((SELECT healthy FROM h WHERE job_name = 'jt-test-late'), FALSE, '마지막 성공이 허용 지연(5분)보다 오래되면 비정상');

INSERT INTO cron.job_run_details (runid, jobid, status, start_time)
SELECT -5, jobid, 'running', NOW() - INTERVAL '9 minutes' FROM cron.job WHERE jobname = 'jt-test-late';
SELECT is((SELECT healthy FROM h WHERE job_name = 'jt-test-late'), FALSE, '멈춘 실행(running)도 지연으로 잡힌다');

SELECT cron.alter_job((SELECT jobid FROM cron.job WHERE jobname = 'jt-test-fresh'), active := FALSE);
SELECT ok((SELECT NOT healthy AND NOT active FROM h WHERE job_name = 'jt-test-fresh'), '비활성 잡은 비정상');

SELECT ok((SELECT NOT healthy AND NOT active AND last_run_at IS NULL FROM h WHERE job_name = 'jt-test-missing'),
  '등록되지 않은 잡은 비정상');

-- ---------------------------------------------------------------------
-- 4. slot_maintenance (인수 조건)
-- ---------------------------------------------------------------------
INSERT INTO auth.users (id, aud, role, email) VALUES
  ('00000000-0000-4000-a000-0000000000c1', 'authenticated', 'authenticated', 'c1@test.local'),
  ('00000000-0000-4000-a000-0000000000c2', 'authenticated', 'authenticated', 'c2@test.local'),
  ('00000000-0000-4000-a000-0000000000c3', 'authenticated', 'authenticated', 'c3@test.local'),
  ('00000000-0000-4000-a000-0000000000c4', 'authenticated', 'authenticated', 'c4@test.local'),
  ('00000000-0000-4000-a000-0000000000c5', 'authenticated', 'authenticated', 'c5@test.local');
UPDATE users SET nationality = 'US', age_group = '30s', gender = 'female', languages = '{en}',
                 adult_confirmed_at = NOW(), legal_version = legal_version(), is_onboarded = TRUE
 WHERE id::TEXT LIKE '00000000-0000-4000-a000-0000000000c_';

-- e1: confirm_deadline(시작 1시간 전)이 지난 open 슬롯, 2명 참가(min 4)
-- e2: 종료된 confirmed 슬롯, 호스트는 체크인, 게스트는 미체크인
-- e3: 아직 confirm_deadline 전인 open 슬롯(대조군)
INSERT INTO slots (id, host_id, category_code, venue_id, title, start_time, end_time, status,
                   min_participants, max_participants, cancel_deadline, checkin_method, confirm_deadline,
                   venue_source, joined_count)
VALUES
  ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-a000-0000000000c1', 'dining_meal',
   '00000000-0000-4000-8000-000000000201', 'deadline passed', NOW() + INTERVAL '50 minutes', NOW() + INTERVAL '140 minutes',
   'open', 4, 6, NOW() - INTERVAL '70 minutes', 'venue_qr', NOW() - INTERVAL '10 minutes', 'partner', 2),
  ('00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-a000-0000000000c3', 'dining_meal',
   '00000000-0000-4000-8000-000000000202', 'finished', NOW() - INTERVAL '3 hours', NOW() - INTERVAL '90 minutes',
   'confirmed', 2, 6, NOW() - INTERVAL '5 hours', 'venue_qr', NOW() - INTERVAL '4 hours', 'partner', 2),
  ('00000000-0000-4000-8000-0000000000e3', '00000000-0000-4000-a000-0000000000c5', 'dining_meal',
   '00000000-0000-4000-8000-000000000201', 'still waiting', NOW() + INTERVAL '5 hours', NOW() + INTERVAL '390 minutes',
   'open', 4, 6, NOW() + INTERVAL '3 hours', 'venue_qr', NOW() + INTERVAL '4 hours', 'partner', 1);
INSERT INTO participants (slot_id, user_id, role, status, during)
VALUES
  ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-a000-0000000000c1', 'host', 'joined',
   tstzrange(NOW() + INTERVAL '50 minutes', NOW() + INTERVAL '140 minutes')),
  ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-a000-0000000000c2', 'guest', 'joined',
   tstzrange(NOW() + INTERVAL '50 minutes', NOW() + INTERVAL '140 minutes')),
  ('00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-a000-0000000000c3', 'host', 'checked_in',
   tstzrange(NOW() - INTERVAL '3 hours', NOW() - INTERVAL '90 minutes')),
  ('00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-a000-0000000000c4', 'guest', 'joined',
   tstzrange(NOW() - INTERVAL '3 hours', NOW() - INTERVAL '90 minutes')),
  ('00000000-0000-4000-8000-0000000000e3', '00000000-0000-4000-a000-0000000000c5', 'host', 'joined',
   tstzrange(NOW() + INTERVAL '5 hours', NOW() + INTERVAL '390 minutes'));

-- 장소 요청: 희망 시작 3시간 전이 지난 처리 중 요청, 승인 시간대가 끝난 미사용 승인,
-- 승인 시간대가 끝났지만 사용한 승인(대조군), 아직 여유가 있는 요청(대조군)
INSERT INTO venue_requests (user_id, category_code, place_name, desired_start, party_size, status,
                            approved_venue_id, approved_start, approved_end, approved_party_max, used_slot_id)
VALUES
  ('00000000-0000-4000-a000-0000000000c1', 'dining_meal', 'too late', NOW() + INTERVAL '2 hours', 4, 'contacting',
   NULL, NULL, NULL, NULL, NULL),
  ('00000000-0000-4000-a000-0000000000c2', 'dining_meal', 'window over', NOW() - INTERVAL '6 hours', 4, 'approved',
   '00000000-0000-4000-8000-000000000301', NOW() - INTERVAL '6 hours', NOW() - INTERVAL '1 minute', 6, NULL),
  ('00000000-0000-4000-a000-0000000000c3', 'dining_meal', 'used', NOW() - INTERVAL '6 hours', 4, 'approved',
   '00000000-0000-4000-8000-000000000301', NOW() - INTERVAL '6 hours', NOW() - INTERVAL '1 minute', 6,
   '00000000-0000-4000-8000-0000000000e2'),
  ('00000000-0000-4000-a000-0000000000c5', 'dining_meal', 'in time', NOW() + INTERVAL '30 hours', 4, 'new',
   NULL, NULL, NULL, NULL, NULL);

SELECT slot_maintenance();

-- 자동 취소: 슬롯과 참가자가 모두 cancelled, slot_auto_cancelled 알림
SELECT is((SELECT status FROM slots WHERE id = '00000000-0000-4000-8000-0000000000e1'), 'cancelled',
  'confirm_deadline이 지난 open 슬롯은 cancelled');
SELECT is(ARRAY(SELECT status FROM participants WHERE slot_id = '00000000-0000-4000-8000-0000000000e1' ORDER BY user_id),
  ARRAY['cancelled','cancelled'], '참가자도 모두 cancelled(시간대 점유 해제)');
SELECT is((SELECT COUNT(*)::INT FROM notifications
            WHERE type = 'slot_auto_cancelled' AND payload ->> 'slot_id' = '00000000-0000-4000-8000-0000000000e1'
              AND user_id IN ('00000000-0000-4000-a000-0000000000c1', '00000000-0000-4000-a000-0000000000c2')),
  2, '호스트와 게스트에게 slot_auto_cancelled 알림');
SELECT is((SELECT status FROM slots WHERE id = '00000000-0000-4000-8000-0000000000e3'), 'open',
  'confirm_deadline 전인 open 슬롯은 그대로');

-- 노쇼 → 완료
SELECT is((SELECT status FROM participants WHERE slot_id = '00000000-0000-4000-8000-0000000000e2'
            AND user_id = '00000000-0000-4000-a000-0000000000c4'), 'no_show', '미체크인 참가자는 no_show');
SELECT is((SELECT status FROM participants WHERE slot_id = '00000000-0000-4000-8000-0000000000e2'
            AND user_id = '00000000-0000-4000-a000-0000000000c3'), 'checked_in', '체크인한 참가자는 그대로');
SELECT is((SELECT manner_score FROM users WHERE id = '00000000-0000-4000-a000-0000000000c4'), 35.5::NUMERIC,
  '노쇼는 매너 점수 차감(예시값 1.0)');
SELECT is((SELECT status FROM slots WHERE id = '00000000-0000-4000-8000-0000000000e2'), 'completed',
  '종료된 confirmed 슬롯은 completed');

-- 장소 요청 만료와 알림
SELECT is(ARRAY(SELECT status FROM venue_requests
                 WHERE user_id::TEXT LIKE '00000000-0000-4000-a000-0000000000c_' ORDER BY place_name),
  ARRAY['new','expired','approved','expired'], '처리 중 요청과 미사용 승인만 만료(in time, too late, used, window over 순)');
SELECT is((SELECT COUNT(*)::INT FROM notifications n JOIN venue_requests r ON r.id::TEXT = n.payload ->> 'request_id'
            WHERE n.type = 'venue_request_expired' AND r.place_name IN ('too late', 'window over')
              AND n.user_id = r.user_id), 2, '만료된 요청마다 본인에게 venue_request_expired 알림');
SELECT is((SELECT COUNT(*)::INT FROM notifications n JOIN venue_requests r ON r.id::TEXT = n.payload ->> 'request_id'
            WHERE r.place_name IN ('used', 'in time')), 0, '만료되지 않은 요청은 알림 없음');

-- 다시 실행해도 같은 알림이 또 생기지 않는다(멱등)
SELECT slot_maintenance();
SELECT is((SELECT COUNT(*)::INT FROM notifications
            WHERE user_id::TEXT LIKE '00000000-0000-4000-a000-0000000000c_'), 4, '두 번째 실행은 알림을 더 만들지 않는다');
SELECT is((SELECT manner_score FROM users WHERE id = '00000000-0000-4000-a000-0000000000c4'), 35.5::NUMERIC,
  '두 번째 실행은 점수를 다시 깎지 않는다');

-- 불변식(01 6절, JT-902): 이 파일에서 만든 모임 기준
RESET ROLE;
\ir ../helpers/invariants.psql
SELECT is_empty($$SELECT * FROM tests.invariant_violations()$$, '불변식: 이 파일의 모임');

SELECT * FROM finish();
ROLLBACK;
