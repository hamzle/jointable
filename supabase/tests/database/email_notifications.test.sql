-- JT-605 이메일 알림 발송 상태 회귀 테스트 (02 3.8~3.10). 끝에 롤백한다.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;

SELECT no_plan();

CREATE SCHEMA tests;
GRANT USAGE ON SCHEMA tests TO authenticated, anon, service_role;
CREATE FUNCTION tests.act_as(p_role TEXT, p_uid UUID DEFAULT NULL) RETURNS VOID
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims',
    CASE WHEN p_role = 'postgres' THEN '' ELSE json_build_object('sub', p_uid, 'role', p_role)::TEXT END, TRUE);
  PERFORM set_config('role', p_role, TRUE);
END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA tests TO authenticated, anon, service_role;

-- d1: 받는 사람, d2: 이메일 알림을 끈 사람, d3: 이메일 주소 없음
INSERT INTO auth.users (id, aud, role, email) VALUES
  ('00000000-0000-4000-a000-0000000000d1', 'authenticated', 'authenticated', 'mail1@test.local'),
  ('00000000-0000-4000-a000-0000000000d2', 'authenticated', 'authenticated', 'mail2@test.local'),
  ('00000000-0000-4000-a000-0000000000d3', 'authenticated', 'authenticated', NULL);
UPDATE users SET email_notifications = FALSE WHERE id = '00000000-0000-4000-a000-0000000000d2';
UPDATE users SET email = NULL WHERE id = '00000000-0000-4000-a000-0000000000d3';
-- 다른 테스트 데이터와 섞이지 않게 기존 대기 행을 닫아 둔다
UPDATE notifications SET email_state = 'none' WHERE email_state IN ('pending','sending');

-- 1. 이메일 대상 종류만 pending
INSERT INTO notifications (id, user_id, type, payload) VALUES
  ('00000000-0000-4000-9000-0000000000e1', '00000000-0000-4000-a000-0000000000d1', 'slot_confirmed', '{"slot_id":"00000000-0000-4000-8000-000000000001"}'),
  ('00000000-0000-4000-9000-0000000000e2', '00000000-0000-4000-a000-0000000000d1', 'slot_unconfirmed', '{}'),  -- 인앱만(리마인더는 I-7부터 이메일 대상)
  ('00000000-0000-4000-9000-0000000000e3', '00000000-0000-4000-a000-0000000000d2', 'host_promoted', '{}'),
  ('00000000-0000-4000-9000-0000000000e4', '00000000-0000-4000-a000-0000000000d3', 'host_promoted', '{}');
INSERT INTO notifications (id, user_id, type, payload, created_at, email_state) VALUES
  ('00000000-0000-4000-9000-0000000000e5', '00000000-0000-4000-a000-0000000000d1', 'venue_request_expired', '{}', NOW() - INTERVAL '2 days', 'sent');
SELECT results_eq(
  $$SELECT id::TEXT, email_state FROM notifications WHERE id::TEXT LIKE '00000000-0000-4000-9000-0000000000e%' ORDER BY id$$,
  $$VALUES ('00000000-0000-4000-9000-0000000000e1', 'pending'), ('00000000-0000-4000-9000-0000000000e2', 'none'),
           ('00000000-0000-4000-9000-0000000000e3', 'pending'), ('00000000-0000-4000-9000-0000000000e4', 'pending'),
           ('00000000-0000-4000-9000-0000000000e5', 'pending')$$,
  '이메일 대상만 pending(넣을 때 지정한 값은 무시)');

-- 2. 사용자는 수신 설정과 언어만 바꾼다. 발송 상태는 못 바꾼다
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-0000000000d1');
SELECT lives_ok($$UPDATE users SET email_notifications = TRUE, locale = 'ko' WHERE id = auth.uid()$$, '수신 설정·언어 수정');
SELECT throws_ok($$UPDATE users SET locale = 'fr' WHERE id = auth.uid()$$, '23514', NULL, '지원하지 않는 언어');
SELECT throws_ok($$UPDATE notifications SET email_state = 'sent' WHERE user_id = auth.uid()$$, '42501', NULL, '발송 상태 수정 불가');
SELECT throws_ok($$SELECT * FROM claim_email_notifications(10)$$, '42501', NULL, '사용자는 가져갈 수 없다');
SELECT throws_ok($$SELECT disable_email_notifications(auth.uid())$$, '42501', NULL, '해제 함수는 서버 전용');
SELECT tests.act_as('anon');
SELECT throws_ok($$SELECT finish_email_notification('00000000-0000-4000-9000-0000000000e1', TRUE)$$, '42501', NULL, 'anon 불가');

-- 3. 서버가 가져가면: 끈 사람·주소 없음·하루 지난 알림은 skipped, 나머지는 sending
SELECT tests.act_as('service_role');
SELECT results_eq(
  $$SELECT out_id::TEXT, out_type, out_email, out_locale FROM claim_email_notifications(10)$$,
  $$VALUES ('00000000-0000-4000-9000-0000000000e1', 'slot_confirmed', 'mail1@test.local', 'ko')$$,
  '받을 수 있는 알림만, 앱 언어와 함께');
SELECT tests.act_as('postgres');
SELECT results_eq(
  $$SELECT id::TEXT, email_state, email_attempts FROM notifications WHERE id::TEXT LIKE '00000000-0000-4000-9000-0000000000e%' AND email_state <> 'none' ORDER BY id$$,
  $$VALUES ('00000000-0000-4000-9000-0000000000e1', 'sending', 1), ('00000000-0000-4000-9000-0000000000e3', 'skipped', 0),
           ('00000000-0000-4000-9000-0000000000e4', 'skipped', 0), ('00000000-0000-4000-9000-0000000000e5', 'skipped', 0)$$,
  '상태 갱신');
SELECT tests.act_as('service_role');
SELECT is_empty($$SELECT * FROM claim_email_notifications(10)$$, '가져간 행은 다시 가져가지 않는다');

-- 4. 실패하면 다시 시도하고, 세 번째 실패면 failed
SELECT finish_email_notification('00000000-0000-4000-9000-0000000000e1', FALSE);
SELECT is((SELECT count(*)::INT FROM claim_email_notifications(10)), 1, '실패 후 다시 가져간다(2회)');
SELECT finish_email_notification('00000000-0000-4000-9000-0000000000e1', FALSE);
SELECT is((SELECT count(*)::INT FROM claim_email_notifications(10)), 1, '3회');
SELECT finish_email_notification('00000000-0000-4000-9000-0000000000e1', FALSE);
SELECT is((SELECT email_state FROM notifications WHERE id = '00000000-0000-4000-9000-0000000000e1'), 'failed', '세 번 실패하면 failed');
SELECT is_empty($$SELECT * FROM claim_email_notifications(10)$$, 'failed는 가져가지 않는다');

-- 5. 성공 기록, 멈춘 발송 회수
SELECT tests.act_as('postgres');
INSERT INTO notifications (id, user_id, type, payload) VALUES
  ('00000000-0000-4000-9000-0000000000e6', '00000000-0000-4000-a000-0000000000d1', 'venue_request_approved', '{}');
SELECT tests.act_as('service_role');
SELECT is((SELECT count(*)::INT FROM claim_email_notifications(10)), 1, '새 알림');
SELECT finish_email_notification('00000000-0000-4000-9000-0000000000e6', TRUE);
SELECT tests.act_as('postgres');
SELECT ok((SELECT email_state = 'sent' AND emailed_at IS NOT NULL FROM notifications WHERE id = '00000000-0000-4000-9000-0000000000e6'), 'sent 기록');
INSERT INTO notifications (id, user_id, type, payload) VALUES
  ('00000000-0000-4000-9000-0000000000e7', '00000000-0000-4000-a000-0000000000d1', 'slot_auto_cancelled', '{}');
UPDATE notifications SET email_state = 'sending', email_attempts = 1, email_claimed_at = NOW() - INTERVAL '11 minutes'
 WHERE id = '00000000-0000-4000-9000-0000000000e7';
SELECT tests.act_as('service_role');
SELECT results_eq($$SELECT out_id::TEXT FROM claim_email_notifications(10)$$,
                  $$VALUES ('00000000-0000-4000-9000-0000000000e7')$$, '10분 넘게 멈춘 발송은 다시 가져간다');

-- 6. 원클릭 해제와 Vault 미설정 시 호출 없음
SELECT disable_email_notifications('00000000-0000-4000-a000-0000000000d1');
SELECT tests.act_as('postgres');
SELECT is((SELECT email_notifications FROM users WHERE id = '00000000-0000-4000-a000-0000000000d1'), FALSE, '해제');
SELECT is(request_email_dispatch(), NULL, 'Vault 값이 없으면 호출하지 않는다');

-- 불변식(01 6절, JT-902): 이 파일에서 만든 모임 기준
RESET ROLE;
\ir ../helpers/invariants.psql
SELECT is_empty($$SELECT * FROM tests.invariant_violations()$$, '불변식: 이 파일의 모임');

SELECT * FROM finish();
ROLLBACK;
