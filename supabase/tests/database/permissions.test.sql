-- JT-007 권한 회귀 테스트(동작). 기준은 docs/03-permissions.md, 카탈로그 스냅샷은 permissions_catalog.test.sql.
-- anon·authenticated·service_role 각각으로 테이블·뷰·RPC 접근을 검사한다. 끝에 롤백한다.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
-- 시드의 가상 숙소·장소(고정 id). 시드 없는 DB에서도 트랜잭션 안에서 만들고 끝에 롤백한다
\ir ../helpers/seed-fixture.psql

SELECT no_plan();

CREATE SCHEMA tests;
GRANT USAGE ON SCHEMA tests TO anon, authenticated, service_role;

-- 역할 전환: 'anon' | 'authenticated' | 'service_role' | 'postgres'
CREATE FUNCTION tests.act_as(p_role TEXT, p_uid UUID DEFAULT NULL) RETURNS VOID
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims',
    CASE WHEN p_role = 'postgres' THEN '' ELSE json_build_object('sub', p_uid, 'role', p_role)::TEXT END, TRUE);
  PERFORM set_config('role', p_role, TRUE);
END $$;

-- 행 수를 세되, 권한 오류면 'denied'
CREATE FUNCTION tests.rows_or_denied(p_query TEXT) RETURNS TEXT
LANGUAGE plpgsql AS $$
DECLARE n INT;
BEGIN
  EXECUTE format('SELECT count(*) FROM (%s) q', p_query) INTO n;
  RETURN n::TEXT;
EXCEPTION WHEN insufficient_privilege THEN
  RETURN 'denied';
END $$;

GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA tests TO anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 준비: 사용자 A, B와 B의 데이터 (postgres로 직접 넣는다)
-- ---------------------------------------------------------------------
INSERT INTO auth.users (id, aud, role, email) VALUES
  ('00000000-0000-4000-a000-00000000000a', 'authenticated', 'authenticated', 'a@test.local'),
  ('00000000-0000-4000-a000-00000000000b', 'authenticated', 'authenticated', 'b@test.local');
UPDATE users SET nationality = 'US', age_group = '30s', gender = 'female', languages = '{en}',
                 adult_confirmed_at = NOW(), legal_version = legal_version(), is_onboarded = TRUE
 WHERE id IN ('00000000-0000-4000-a000-00000000000a', '00000000-0000-4000-a000-00000000000b');

INSERT INTO slots (id, host_id, category_code, venue_id, title, start_time, end_time,
                   min_participants, max_participants, cancel_deadline, checkin_method, confirm_deadline, venue_source)
VALUES ('00000000-0000-4000-8000-00000000c001', '00000000-0000-4000-a000-00000000000b', 'dining_meal',
        '00000000-0000-4000-8000-000000000201', 'b-slot', NOW() + INTERVAL '2 days', NOW() + INTERVAL '2 days 90 minutes',
        2, 6, NOW() + INTERVAL '2 days', 'venue_qr', NOW() + INTERVAL '2 days', 'partner'),
       ('00000000-0000-4000-8000-00000000c002', '00000000-0000-4000-a000-00000000000a', 'dining_meal',
        '00000000-0000-4000-8000-000000000204', 'a-slot', NOW() + INTERVAL '3 days', NOW() + INTERVAL '3 days 90 minutes',
        2, 6, NOW() + INTERVAL '3 days', 'venue_qr', NOW() + INTERVAL '3 days', 'partner');
INSERT INTO participants (slot_id, user_id, role, during) VALUES
  ('00000000-0000-4000-8000-00000000c001', '00000000-0000-4000-a000-00000000000b', 'host',
   tstzrange(NOW() + INTERVAL '2 days', NOW() + INTERVAL '2 days 90 minutes')),
  ('00000000-0000-4000-8000-00000000c002', '00000000-0000-4000-a000-00000000000a', 'host',
   tstzrange(NOW() + INTERVAL '3 days', NOW() + INTERVAL '3 days 90 minutes'));
INSERT INTO slot_checkin_codes (slot_id, code, expires_at)
VALUES ('00000000-0000-4000-8000-00000000c001', '123456', NOW() + INTERVAL '10 minutes');
INSERT INTO social_links (user_id, platform, handle) VALUES
  ('00000000-0000-4000-a000-00000000000b', 'instagram', 'b.handle'),
  ('00000000-0000-4000-a000-00000000000a', 'instagram', 'a.handle');
INSERT INTO identity_verifications (user_id, method, provider)
VALUES ('00000000-0000-4000-a000-00000000000b', 'phone', 'test');
INSERT INTO notifications (user_id, type) VALUES
  ('00000000-0000-4000-a000-00000000000b', 'test'),
  ('00000000-0000-4000-a000-00000000000a', 'test');
INSERT INTO venue_requests (user_id, category_code, place_name, desired_start, party_size)
VALUES ('00000000-0000-4000-a000-00000000000b', 'dining_meal', 'b-request', NOW() + INTERVAL '2 days', 4);

-- 비밀 테이블에 실제로 행이 있어야 '0행'이 의미가 있다
SELECT ok((SELECT count(*) FROM venue_secrets) > 0 AND (SELECT count(*) FROM slot_checkin_codes) > 0,
  '준비: 비밀 테이블에 행이 있다');

-- ---------------------------------------------------------------------
-- 1. 비밀 테이블: 클라이언트는 0행 또는 권한 오류 (불변식 10)
-- ---------------------------------------------------------------------
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-00000000000b');
SELECT ok(tests.rows_or_denied('SELECT * FROM ' || t) IN ('0', 'denied'), 'authenticated: ' || t || ' 읽기 불가')
  FROM unnest(ARRAY['venue_secrets', 'slot_checkin_codes']) t;
SELECT tests.act_as('anon');
SELECT ok(tests.rows_or_denied('SELECT * FROM ' || t) IN ('0', 'denied'), 'anon: ' || t || ' 읽기 불가')
  FROM unnest(ARRAY['venue_secrets', 'slot_checkin_codes']) t;
SELECT tests.act_as('service_role');
SELECT ok(tests.rows_or_denied('SELECT * FROM venue_secrets') NOT IN ('0', 'denied'),
  'service_role: venue_secrets 읽기 가능(대조군)');

-- 운영자 목록과 감사 로그도 클라이언트가 읽을 수 없다(JT-801)
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-00000000000b');
SELECT ok(tests.rows_or_denied('SELECT * FROM ' || t) IN ('0', 'denied'), 'authenticated: ' || t || ' 읽기 불가')
  FROM unnest(ARRAY['operators', 'admin_audit_log', 'user_suspensions', 'slot_cancellations']) t;
SELECT tests.act_as('anon');
SELECT ok(tests.rows_or_denied('SELECT * FROM ' || t) IN ('0', 'denied'), 'anon: ' || t || ' 읽기 불가')
  FROM unnest(ARRAY['operators', 'admin_audit_log', 'user_suspensions', 'slot_cancellations']) t;

-- 크론 감시 대상과 pg_cron 잡·실행 기록도 클라이언트가 읽을 수 없다(JT-901)
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-00000000000b');
SELECT ok(tests.rows_or_denied('SELECT * FROM ' || t) IN ('0', 'denied'), 'authenticated: ' || t || ' 읽기 불가')
  FROM unnest(ARRAY['cron_monitors', 'cron.job', 'cron.job_run_details']) t;
SELECT tests.act_as('anon');
SELECT ok(tests.rows_or_denied('SELECT * FROM ' || t) IN ('0', 'denied'), 'anon: ' || t || ' 읽기 불가')
  FROM unnest(ARRAY['cron_monitors', 'cron.job', 'cron.job_run_details']) t;

-- ---------------------------------------------------------------------
-- 2. slots·participants 직접 쓰기 금지 (설계 원칙 3)
-- ---------------------------------------------------------------------
CREATE TEMP TABLE write_cases (role TEXT, stmt TEXT);
GRANT SELECT ON write_cases TO anon, authenticated;
INSERT INTO write_cases
SELECT r, s FROM unnest(ARRAY['authenticated', 'anon']) r, unnest(ARRAY[
  $$INSERT INTO slots (host_id, category_code, venue_id, title, start_time, end_time, min_participants, max_participants,
      cancel_deadline, checkin_method, confirm_deadline, venue_source)
    VALUES (auth.uid(), 'dining_meal', '00000000-0000-4000-8000-000000000201', 'x', NOW() + INTERVAL '1 day',
      NOW() + INTERVAL '1 day 1 hour', 2, 6, NOW(), 'venue_qr', NOW(), 'partner')$$,
  $$UPDATE slots SET joined_count = 99$$,
  $$UPDATE slots SET status = 'confirmed' WHERE host_id = auth.uid()$$,
  $$DELETE FROM slots$$,
  $$INSERT INTO participants (slot_id, user_id, during)
    VALUES ('00000000-0000-4000-8000-00000000c001', auth.uid(), tstzrange(NOW(), NOW() + INTERVAL '1 hour'))$$,
  $$UPDATE participants SET status = 'checked_in' WHERE user_id = auth.uid()$$,
  $$DELETE FROM participants WHERE user_id = auth.uid()$$
]) s;

SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-00000000000a');
SELECT throws_ok(stmt, '42501', NULL, 'authenticated: ' || left(regexp_replace(stmt, '\s+', ' ', 'g'), 50))
  FROM write_cases WHERE role = 'authenticated';
SELECT tests.act_as('anon');
SELECT throws_ok(stmt, '42501', NULL, 'anon: ' || left(regexp_replace(stmt, '\s+', ' ', 'g'), 50))
  FROM write_cases WHERE role = 'anon';

-- ---------------------------------------------------------------------
-- 3. 본인 프로필의 보호 필드 수정 금지 (불변식 9)
-- ---------------------------------------------------------------------
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-00000000000a');
SELECT throws_ok(format('UPDATE users SET %s WHERE id = auth.uid()', s), '42501', NULL, 'users.' || split_part(s, ' ', 1) || ' 수정 불가')
  FROM unnest(ARRAY[
    $$gender = 'male'$$, $$nationality = 'KR'$$, $$age_group = '20s'$$,
    $$verified_visits = 99$$, $$manner_score = 99$$, $$is_suspended = FALSE$$, $$is_onboarded = TRUE$$,
    $$adult_confirmed_at = NOW()$$, $$legal_version = 'x'$$, $$terms_accepted_at = NOW()$$, $$deleted_at = NOW()$$
  ]) s;
-- 대조군: 허용된 컬럼은 본인 행만 바뀐다
SELECT lives_ok($$UPDATE users SET display_name = 'Alex' WHERE id IS NOT NULL$$, 'display_name 수정 가능');
SELECT tests.act_as('postgres');
SELECT results_eq(
  $$SELECT display_name FROM users WHERE id IN ('00000000-0000-4000-a000-00000000000a', '00000000-0000-4000-a000-00000000000b') ORDER BY id$$,
  $$VALUES ('Alex'::TEXT), ('Traveler')$$,
  'display_name 수정은 본인 행에만 적용된다');

-- ---------------------------------------------------------------------
-- 4. 서버 전용·내부 함수는 클라이언트가 호출할 수 없다
-- ---------------------------------------------------------------------
CREATE TEMP TABLE server_only_calls (stmt TEXT, sig TEXT);
GRANT SELECT ON server_only_calls TO anon, authenticated;
INSERT INTO server_only_calls VALUES
  ($$SELECT perform_check_in(auth.uid(), '00000000-0000-4000-8000-00000000c001')$$, 'perform_check_in(uuid, uuid)'),
  ($$SELECT redeem_benefit(gen_random_uuid())$$, 'redeem_benefit(uuid)'),
  ($$SELECT mark_social_verified(auth.uid(), 'instagram', 'verified_manual')$$, 'mark_social_verified(uuid, text, text)'),
  ($$SELECT resolve_venue_request(gen_random_uuid(), auth.uid(), 'approve')$$,
     'resolve_venue_request(uuid, uuid, text, uuid, timestamptz, timestamptz, integer, text)'),
  ($$SELECT set_venue_request_contacting(gen_random_uuid(), auth.uid())$$, 'set_venue_request_contacting(uuid, uuid)'),
  ($$SELECT refresh_slot_status('00000000-0000-4000-8000-00000000c001')$$, 'refresh_slot_status(uuid)'),
  ($$SELECT slot_maintenance()$$, 'slot_maintenance()'),
  ($$SELECT is_trust_verified(auth.uid())$$, 'is_trust_verified(uuid)'),
  ($$SELECT can_host(auth.uid())$$, 'can_host(uuid)'),
  ($$SELECT store_url_kind('https://example.com')$$, 'store_url_kind(text)'),
  ($$SELECT * FROM cron_health()$$, 'cron_health()'),
  ($$SELECT log_admin_action(auth.uid(), 'session.mfa_verified', 'ok')$$, 'log_admin_action(uuid, text, text, text, text, jsonb)'),
  ($$SELECT admin_set_report_status(gen_random_uuid(), auth.uid(), 'new', 'reviewing')$$, 'admin_set_report_status(uuid, uuid, text, text, text)'),
  ($$SELECT admin_set_user_suspension(gen_random_uuid(), auth.uid(), true, 'x')$$, 'admin_set_user_suspension(uuid, uuid, boolean, text, uuid)'),
  ($$SELECT admin_cancel_slot(gen_random_uuid(), auth.uid(), 'other', 'x')$$, 'admin_cancel_slot(uuid, uuid, text, text, uuid)'),
  ($$SELECT admin_save_venue(auth.uid(), 'x', NULL, 'restaurant', 'hongdae', 'x', 37.5, 126.9, NULL, 2, true)$$,
     'admin_save_venue(uuid, text, text, text, text, text, double precision, double precision, text, integer, boolean, uuid)'),
  ($$SELECT admin_rotate_venue_qr(gen_random_uuid(), auth.uid())$$, 'admin_rotate_venue_qr(uuid, uuid)'),
  ($$SELECT admin_set_staff_pin(gen_random_uuid(), auth.uid(), 'x')$$, 'admin_set_staff_pin(uuid, uuid, text)'),
  ($$SELECT admin_save_benefit(gen_random_uuid(), auth.uid(), '{}', 4, true)$$,
     'admin_save_benefit(uuid, uuid, jsonb, integer, boolean, timestamptz, timestamptz, uuid)'),
  ($$SELECT benefit_text_valid('{}')$$, 'benefit_text_valid(jsonb)'),
  ($$SELECT admin_save_hotel(auth.uid(), 'x', 'hongdae', 'x', 37.5, 126.9, true)$$,
     'admin_save_hotel(uuid, text, text, text, double precision, double precision, boolean, uuid)'),
  ($$SELECT admin_rotate_hotel_code(gen_random_uuid(), auth.uid())$$, 'admin_rotate_hotel_code(uuid, uuid)'),
  ($$SELECT admin_link_store(auth.uid(), auth.uid(), gen_random_uuid())$$, 'admin_link_store(uuid, uuid, uuid)'),
  ($$SELECT admin_unlink_store(auth.uid(), auth.uid())$$, 'admin_unlink_store(uuid, uuid)'),
  ($$SELECT admin_replace_walk_times(gen_random_uuid(), auth.uid(), '[]'::jsonb)$$, 'admin_replace_walk_times(uuid, uuid, jsonb)'),
  ($$SELECT reminder_lead()$$, 'reminder_lead()'),
  ($$SELECT new_hotel_code()$$, 'new_hotel_code()'),
  ($$SELECT admin_save_curated_venue(auth.uid(), 'x', NULL, 'restaurant', 'hongdae', 'x', 37.5, 126.9, NULL, false, NULL, true)$$,
     'admin_save_curated_venue(uuid, text, text, text, text, text, double precision, double precision, text, boolean, integer, boolean, uuid)'),
  ($$SELECT admin_resolve_social_verification(gen_random_uuid(), auth.uid(), 'approve')$$,
     'admin_resolve_social_verification(uuid, uuid, text, text)'),
  ($$SELECT new_verification_code()$$, 'new_verification_code()'),
  ($$SELECT manual_verification_platforms()$$, 'manual_verification_platforms()'),
  ($$SELECT legal_consent_outdated(auth.uid())$$, 'legal_consent_outdated(uuid)'),
  ($$SELECT delete_account(auth.uid())$$, 'delete_account(uuid)'),
  ($$SELECT admin_set_user_suspension_core(gen_random_uuid(), auth.uid(), true, 'x')$$,
     'admin_set_user_suspension_core(uuid, uuid, boolean, text, uuid)'),
  ($$SELECT join_slot_core(gen_random_uuid(), false, false)$$, 'join_slot_core(uuid, boolean, boolean)'),
  ($$SELECT create_slot_core('dining_meal', gen_random_uuid(), 't', NULL, NOW(), 120, 4, 6, false, false, 'en', NULL, '{}', false)$$,
     'create_slot_core(text, uuid, text, text, timestamp with time zone, integer, integer, integer, boolean, boolean, text, text, jsonb, boolean)'),
  ($$SELECT request_venue_slot_core('dining_meal', 'p', 'a', NULL, NOW(), 4, NULL)$$,
     'request_venue_slot_core(text, text, text, text, timestamp with time zone, integer, text)');

SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-00000000000a');
SELECT throws_ok(stmt, '42501', NULL, 'authenticated: ' || split_part(sig, '(', 1) || ' 호출 불가') FROM server_only_calls;
SELECT tests.act_as('anon');
SELECT throws_ok(stmt, '42501', NULL, 'anon: ' || split_part(sig, '(', 1) || ' 호출 불가') FROM server_only_calls;
SELECT tests.act_as('postgres');
SELECT ok(has_function_privilege('service_role', sig, 'EXECUTE'), 'service_role: ' || split_part(sig, '(', 1) || ' 실행 권한')
  FROM server_only_calls WHERE sig NOT IN ('refresh_slot_status(uuid)', 'slot_maintenance()', 'is_trust_verified(uuid)', 'benefit_text_valid(jsonb)', 'new_hotel_code()')
    AND sig NOT LIKE '%\_core(%';  -- 이름을 바꾼 합류·개설·요청 본체는 바깥 함수만 부른다

-- ---------------------------------------------------------------------
-- 5. 다른 사용자의 데이터는 보이지 않는다 (A가 B의 행을 조회)
-- ---------------------------------------------------------------------
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-00000000000a');
SELECT is(tests.rows_or_denied(format('SELECT * FROM %I WHERE %I = %L', t, c, '00000000-0000-4000-a000-00000000000b')), '0',
          'A는 B의 ' || t || ' 행을 볼 수 없다')
  FROM (VALUES ('social_links', 'user_id'), ('notifications', 'user_id'), ('participants', 'user_id'),
               ('users', 'id'), ('identity_verifications', 'user_id'), ('venue_requests', 'user_id')) v(t, c);
-- 대조군: 본인 행은 보인다(0행이 RLS 때문이지 데이터가 없어서가 아님을 확인)
SELECT is(tests.rows_or_denied(format('SELECT * FROM %I WHERE %I = auth.uid()', t, c)), '1', 'A는 본인 ' || t || ' 행을 본다')
  FROM (VALUES ('social_links', 'user_id'), ('notifications', 'user_id'), ('participants', 'user_id'), ('users', 'id')) v(t, c);
-- B의 데이터가 실제로 있는지(postgres로 확인)
SELECT tests.act_as('postgres');
SELECT is((SELECT count(*)::INT FROM participants WHERE user_id = '00000000-0000-4000-a000-00000000000b'), 1,
  '준비: B의 참가 행이 있다');

-- 익명 사용자는 개인 테이블을 볼 수 없다
SELECT tests.act_as('anon');
SELECT ok(tests.rows_or_denied('SELECT * FROM ' || t) IN ('0', 'denied'), 'anon: ' || t || ' 0행 또는 거부')
  FROM unnest(ARRAY['users', 'participants', 'social_links', 'notifications', 'identity_verifications', 'venue_requests']) t;

-- ---------------------------------------------------------------------
-- 6. 직접 쓰기가 허용된 곳은 본인 행·허용 컬럼으로 묶인다 (03 3.3)
-- ---------------------------------------------------------------------
SELECT tests.act_as('postgres');
INSERT INTO reports (reporter_id, target_user_id, reason)
VALUES ('00000000-0000-4000-a000-00000000000b', '00000000-0000-4000-a000-00000000000a', 'spam');
INSERT INTO blocks (blocker_id, blocked_id)
VALUES ('00000000-0000-4000-a000-00000000000b', '00000000-0000-4000-a000-00000000000a');
INSERT INTO identity_verification_sessions (user_id, provider, provider_session_id)
VALUES ('00000000-0000-4000-a000-00000000000b', 'veriff', 'b-session');
INSERT INTO social_verification_requests (user_id, social_link_id, platform, handle, code, expires_at)
SELECT user_id, id, platform, handle, 'JT-B', NOW() + INTERVAL '7 days' FROM social_links
 WHERE user_id = '00000000-0000-4000-a000-00000000000b';

SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-00000000000a');
-- 신고: 본인 이름으로만, 처리 상태는 못 정한다
SELECT lives_ok($$INSERT INTO reports (reporter_id, target_user_id, reason)
                  VALUES (auth.uid(), '00000000-0000-4000-a000-00000000000b', 'spam')$$, 'reports: 본인 신고 가능');
SELECT throws_ok($$INSERT INTO reports (reporter_id, target_user_id, reason)
                   VALUES ('00000000-0000-4000-a000-00000000000b', auth.uid(), 'spam')$$, '42501', NULL,
  'reports: 다른 사람 이름으로 신고 불가');
SELECT throws_ok($$INSERT INTO reports (reporter_id, reason, status) VALUES (auth.uid(), 'spam', 'resolved')$$, '42501', NULL,
  'reports: status 지정 불가');
SELECT throws_ok($$SELECT resolution_note FROM reports$$, '42501', NULL, 'reports: 운영자 메모 읽기 불가');
SELECT throws_ok($$UPDATE reports SET reason = 'other'$$, '42501', NULL, 'reports: 수정 불가');
-- 차단: 본인이 차단한 행만
SELECT throws_ok($$INSERT INTO blocks (blocker_id, blocked_id) VALUES ('00000000-0000-4000-a000-00000000000b', auth.uid())$$,
  '42501', NULL, 'blocks: 다른 사람 대신 차단 불가');
SELECT lives_ok($$INSERT INTO blocks (blocker_id, blocked_id) VALUES (auth.uid(), '00000000-0000-4000-a000-00000000000b')$$,
  'blocks: 본인 차단 가능');
SELECT throws_ok($$UPDATE blocks SET created_at = NOW()$$, '42501', NULL, 'blocks: 수정 불가');
SELECT is(tests.rows_or_denied('SELECT * FROM blocks'), '1', 'blocks: 본인이 차단한 행만 보인다(차단당한 행은 안 보임)');
-- 알림: read_at만, 본인 행만
SELECT throws_ok($$UPDATE notifications SET type = 'x' WHERE user_id = auth.uid()$$, '42501', NULL, 'notifications: read_at 외 수정 불가');
UPDATE notifications SET read_at = NOW() WHERE read_at IS NULL;
SELECT tests.act_as('postgres');
SELECT results_eq(
  $$SELECT read_at IS NOT NULL FROM notifications
     WHERE user_id IN ('00000000-0000-4000-a000-00000000000a', '00000000-0000-4000-a000-00000000000b') AND type = 'test' ORDER BY user_id$$,
  $$VALUES (TRUE), (FALSE)$$,
  'notifications: 읽음 표시는 본인 행에만 적용된다');

-- 다른 사람의 행은 보이지 않는다(위 5절에 더해)
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-00000000000a');
-- reports는 컬럼 GRANT라 *가 아니라 허용 컬럼으로 읽는다
SELECT is(tests.rows_or_denied(format('SELECT %I FROM %I WHERE %I = %L', c, t, c, '00000000-0000-4000-a000-00000000000b')), '0',
          'A는 B의 ' || t || ' 행을 볼 수 없다')
  FROM (VALUES ('reports', 'reporter_id'), ('blocks', 'blocker_id'), ('identity_verification_sessions', 'user_id'),
               ('social_verification_requests', 'user_id')) v(t, c);

-- 익명 사용자는 쓸 수 없다
SELECT tests.act_as('anon');
SELECT throws_ok(stmt, '42501', NULL, 'anon: ' || left(stmt, 40))
  FROM unnest(ARRAY[
    $$INSERT INTO reports (reporter_id, reason) VALUES (gen_random_uuid(), 'spam')$$,
    $$INSERT INTO blocks (blocker_id, blocked_id) VALUES (gen_random_uuid(), gen_random_uuid())$$,
    $$UPDATE notifications SET read_at = NOW()$$,
    $$UPDATE users SET display_name = 'x'$$
  ]) stmt;
SELECT ok(tests.rows_or_denied('SELECT * FROM ' || t) IN ('0', 'denied'), 'anon: ' || t || ' 0행 또는 거부')
  FROM unnest(ARRAY['reports', 'blocks', 'reviews', 'benefit_redemptions', 'identity_verification_sessions',
                    'social_verification_requests']) t;

-- slot_roster는 읽기 전용이다(SELECT만 GRANT는 카탈로그 테스트, 조인 뷰라 쓰기는 55000)
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-00000000000a');
SELECT throws_ok($$UPDATE slot_roster SET gender = 'male'$$, '55000', NULL, 'slot_roster: 수정 불가');

SELECT tests.act_as('postgres');
SELECT * FROM finish();
ROLLBACK;
