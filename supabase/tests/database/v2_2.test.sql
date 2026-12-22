-- v2.2 재구성 마이그레이션 검증 (pgTAP). 실행: pnpm test:db
-- 모든 변경은 트랜잭션 안에서 하고 끝에 롤백한다. 테스트 사용자는 여기서 만든다(시드에 넣지 않음).
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
-- 시드의 가상 숙소·장소(고정 id). 시드 없는 DB에서도 트랜잭션 안에서 만들고 끝에 롤백한다
\ir ../helpers/seed-fixture.psql

SELECT no_plan();

CREATE SCHEMA tests;
GRANT USAGE ON SCHEMA tests TO authenticated;

-- ---------------------------------------------------------------------
-- 헬퍼
-- ---------------------------------------------------------------------
CREATE FUNCTION tests.mk_user(p_id UUID, p_gender TEXT, p_trusted BOOLEAN) RETURNS VOID
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO auth.users (id, aud, role, email) VALUES (p_id, 'authenticated', 'authenticated', p_id || '@test.local');
  UPDATE public.users
     SET nationality = 'US', age_group = '30s', gender = p_gender, languages = '{en}',
         adult_confirmed_at = NOW(), terms_accepted_at = NOW(), privacy_accepted_at = NOW(), legal_version = legal_version(), is_onboarded = TRUE
   WHERE id = p_id;
  IF p_trusted THEN
    INSERT INTO identity_verifications (user_id, method, provider) VALUES (p_id, 'phone', 'test');
  END IF;
END $$;

-- 사용자로 로그인한 것처럼 만든다(트랜잭션 범위)
CREATE FUNCTION tests.login(p_id UUID) RETURNS VOID
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::TEXT, TRUE);
  PERFORM set_config('role', 'authenticated', TRUE);
END $$;

CREATE FUNCTION tests.logout() RETURNS VOID
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', '', TRUE);
  PERFORM set_config('role', 'postgres', TRUE);
END $$;

-- 서울 기준 날짜 d일 뒤 hh:00 (시간 상한·하한 경계를 피하기 위해 정시를 쓴다).
-- dining_meal 상한이 72시간이라 d=2까지만 쓴다(d=3은 서울 16시 전에 돌리면 START_TOO_FAR가 된다).
CREATE FUNCTION tests.at(p_days INT, p_hour INT) RETURNS TIMESTAMPTZ
LANGUAGE sql AS $$
  SELECT ((date_trunc('day', NOW() AT TIME ZONE 'Asia/Seoul') + make_interval(days => p_days, hours => p_hour))
          AT TIME ZONE 'Asia/Seoul');
$$;

GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA tests TO authenticated;

-- id
--  a1 호스트(여성, 인증)  a2 호스트(남성, 인증)  a3 미인증  g1~g4 게스트
SELECT tests.mk_user('00000000-0000-4000-a000-0000000000a1', 'female', TRUE);
SELECT tests.mk_user('00000000-0000-4000-a000-0000000000a2', 'male',   TRUE);
SELECT tests.mk_user('00000000-0000-4000-a000-0000000000a3', 'male',   FALSE);
SELECT tests.mk_user('00000000-0000-4000-a000-0000000000b1', 'female', FALSE);
SELECT tests.mk_user('00000000-0000-4000-a000-0000000000b2', 'male',   FALSE);
SELECT tests.mk_user('00000000-0000-4000-a000-0000000000b3', 'female', FALSE);
SELECT tests.mk_user('00000000-0000-4000-a000-0000000000b4', 'male',   FALSE);

-- ---------------------------------------------------------------------
-- 시드와 카테고리 규칙
-- ---------------------------------------------------------------------
SELECT results_eq(
  $$ SELECT code FROM activity_categories WHERE enabled ORDER BY code $$,
  $$ VALUES ('dining_drink'::TEXT), ('dining_meal') $$,
  'Phase 1에서 enabled 카테고리는 dining_meal, dining_drink 두 개');
SELECT ok((SELECT COUNT(*) >= 3 FROM venues WHERE source = 'partner' AND area_code = 'hongdae')
      AND (SELECT COUNT(*) >= 3 FROM venues WHERE source = 'partner' AND area_code = 'jongno_euljiro'),
  '지역마다 제휴 장소 3곳 이상');
SELECT ok((SELECT bool_and(is_partner = (source = 'partner')) FROM venues), 'is_partner는 source에서 계산');
SELECT is((SELECT allow_non_partner_venue FROM activity_categories WHERE code = 'dining_meal'), TRUE,
  'dining_meal만 비제휴 허용');
SELECT is((SELECT allow_non_partner_venue FROM activity_categories WHERE code = 'dining_drink'), FALSE,
  'dining_drink는 비제휴 불가');
SELECT throws_ok(
  $$ INSERT INTO venues (venue_type, source, verification_status, standing_approval, name_ko, area_code, address, latitude, longitude)
     VALUES ('restaurant', 'curated', 'approved', TRUE, 'x', 'hongdae', 'x', 0, 0) $$,
  '23514', NULL, '상시 허용은 max_party_size가 있어야 한다');

-- ---------------------------------------------------------------------
-- create_slot: 제휴 장소
-- ---------------------------------------------------------------------
SELECT tests.login('00000000-0000-4000-a000-0000000000a1');

SELECT is(create_slot('dining_meal', '00000000-0000-4000-8000-000000000201', 't', NULL,
                      NOW() + INTERVAL '2 hours', 90, 4, 6, FALSE, FALSE, 'EN')->>'code',
  'START_TOO_SOON', '제휴: 3시간 이내 시작은 START_TOO_SOON');
SELECT is(create_slot('dining_meal', '00000000-0000-4000-8000-000000000201', 't', NULL,
                      NOW() + INTERVAL '2 hours', 90, 4, 6, FALSE, FALSE, 'EN')->>'min_lead_hours',
  '3', 'START_TOO_SOON에 min_lead_hours=3');
SELECT is(create_slot('dining_meal', '00000000-0000-4000-8000-000000000201', 't', NULL,
                      NOW() + INTERVAL '80 hours', 90, 4, 6, FALSE, FALSE, 'EN')->>'code',
  'START_TOO_FAR', '제휴 다이닝: 72시간 넘게 앞이면 START_TOO_FAR');
SELECT is(create_slot('dining_drink', '00000000-0000-4000-8000-000000000301', 't', NULL,
                      tests.at(2, 19), 90, 4, 6, FALSE, FALSE, 'EN')->>'code',
  'VENUE_NOT_PARTNER', 'dining_drink는 비제휴 장소에서 VENUE_NOT_PARTNER');

SELECT ok((create_slot('dining_meal', '00000000-0000-4000-8000-000000000201', 'partner', NULL,
                       tests.at(2, 19), 90, 4, 6, FALSE, FALSE, 'EN')->>'ok')::BOOLEAN,
  '제휴 장소 개설 성공');
SELECT tests.logout();

SELECT row_eq(
  $$ SELECT checkin_method, confirm_deadline = start_time - INTERVAL '1 hour', venue_source, approval_id IS NULL
       FROM slots WHERE title = 'partner' $$,
  ROW('venue_qr'::TEXT, TRUE, 'partner'::TEXT, TRUE),
  '제휴 슬롯: venue_qr, 자동 취소는 1시간 전, 승인 없음');
SELECT throws_ok(
  $$ UPDATE slots SET checkin_method = 'host_code' WHERE title = 'partner' $$,
  'P0001', NULL, 'checkin_method는 개설 후 바꿀 수 없다(불변식 14)');

-- ---------------------------------------------------------------------
-- 비제휴 장소: 요청 → 승인 → 개설
-- ---------------------------------------------------------------------
SELECT tests.login('00000000-0000-4000-a000-0000000000a3');
SELECT is(request_venue_slot('dining_meal', 'Some place', NULL, NULL, tests.at(2, 19), 4)->>'code',
  'HOST_VERIFICATION_REQUIRED', '미인증 사용자는 요청할 수 없다');

SELECT tests.login('00000000-0000-4000-a000-0000000000a2');
SELECT is(create_slot('dining_meal', '00000000-0000-4000-8000-000000000301', 't', NULL,
                      tests.at(2, 19), 90, 4, 6, FALSE, FALSE, 'EN')->>'code',
  'VENUE_APPROVAL_REQUIRED', '승인 없이 curated 장소 개설 불가');
SELECT is(request_venue_slot('dining_drink', 'Some bar', NULL, NULL, tests.at(2, 19), 4)->>'code',
  'NON_PARTNER_NOT_ALLOWED', 'dining_drink는 요청 불가');
SELECT is(request_venue_slot('dining_meal', 'Some place', NULL, NULL, NOW() + INTERVAL '10 hours', 4)->>'code',
  'REQUEST_TOO_SOON', '24시간 이내 요청은 REQUEST_TOO_SOON');
SELECT is(request_venue_slot('dining_meal', '   ', NULL, NULL, tests.at(2, 19), 4)->>'code',
  'INVALID_INPUT', '빈 장소 이름은 INVALID_INPUT');
SELECT ok((request_venue_slot('dining_meal', 'Mangwon Noodle House', NULL, NULL, tests.at(2, 19), 4)->>'ok')::BOOLEAN,
  '요청 1 생성');
SELECT ok((request_venue_slot('dining_meal', 'Other place', NULL, NULL, tests.at(2, 21), 4)->>'ok')::BOOLEAN,
  '요청 2 생성');
SELECT is(request_venue_slot('dining_meal', 'Third place', NULL, NULL, tests.at(2, 12), 4)->>'code',
  'TOO_MANY_REQUESTS', '처리 중 요청 2건이면 TOO_MANY_REQUESTS');
SELECT is((SELECT COUNT(*)::INT FROM venue_requests), 2, '본인 요청은 읽을 수 있다');
SELECT throws_ok(
  $$ UPDATE venue_requests SET status = 'approved' $$,
  '42501', NULL, '요청 직접 수정 불가');
SELECT throws_ok(
  $$ SELECT resolve_venue_request(gen_random_uuid(), auth.uid(), 'approve') $$,
  '42501', NULL, '사용자는 resolve_venue_request를 호출할 수 없다');

SELECT tests.login('00000000-0000-4000-a000-0000000000b1');
SELECT is((SELECT COUNT(*)::INT FROM venue_requests), 0, '남의 요청은 보이지 않는다');
SELECT tests.logout();

-- 운영자 처리(service role 상당). JT-805부터 활성 운영자만 처리할 수 있다(NOT_OPERATOR)
INSERT INTO operators (user_id) VALUES ('00000000-0000-4000-a000-0000000000b1');
SELECT is(resolve_venue_request((SELECT id FROM venue_requests WHERE place_name = 'Other place'),
                                NULL, 'reject', p_reject_reason => 'closed')->>'code',
  'NOT_OPERATOR', '운영자 없이는 처리할 수 없다');
SELECT is(resolve_venue_request((SELECT id FROM venue_requests WHERE place_name = 'Other place'),
                                '00000000-0000-4000-a000-0000000000b1', 'reject', p_reject_reason => 'bogus')->>'code',
  'INVALID_REASON', '잘못된 거절 사유');
SELECT ok((resolve_venue_request((SELECT id FROM venue_requests WHERE place_name = 'Other place'),
                                 '00000000-0000-4000-a000-0000000000b1', 'reject', p_reject_reason => 'closed')->>'ok')::BOOLEAN, '요청 2 거절');
SELECT is(resolve_venue_request((SELECT id FROM venue_requests WHERE place_name = 'Mangwon Noodle House'),
                                '00000000-0000-4000-a000-0000000000b1', 'approve', '00000000-0000-4000-8000-000000000201',
                                tests.at(2, 18), tests.at(2, 21), 4)->>'code',
  'VENUE_INVALID', '제휴 장소로는 승인할 수 없다(curated만)');
SELECT ok((set_venue_request_contacting((SELECT id FROM venue_requests WHERE place_name = 'Mangwon Noodle House'), '00000000-0000-4000-a000-0000000000b1')->>'ok')::BOOLEAN,
  'new → contacting');
SELECT ok((resolve_venue_request((SELECT id FROM venue_requests WHERE place_name = 'Mangwon Noodle House'),
                                 '00000000-0000-4000-a000-0000000000b1', 'approve', '00000000-0000-4000-8000-000000000301',
                                 tests.at(2, 18), tests.at(2, 21), 4)->>'ok')::BOOLEAN, '요청 1 승인');
SELECT is((SELECT COUNT(*)::INT FROM notifications
            WHERE user_id = '00000000-0000-4000-a000-0000000000a2'
              AND type IN ('venue_request_approved','venue_request_rejected')), 2, '승인·거절 알림');

SELECT tests.login('00000000-0000-4000-a000-0000000000a2');
SELECT is(create_slot('dining_meal', '00000000-0000-4000-8000-000000000301', 't', NULL,
                      tests.at(2, 19), 90, 4, 6, FALSE, FALSE, 'EN')->>'code',
  'APPROVAL_OUT_OF_RANGE', '승인 인원(4)보다 큰 정원은 APPROVAL_OUT_OF_RANGE');
SELECT is(create_slot('dining_meal', '00000000-0000-4000-8000-000000000301', 't', NULL,
                      tests.at(2, 20), 90, 4, 4, FALSE, FALSE, 'EN')->>'code',
  'APPROVAL_OUT_OF_RANGE', '승인 시간대를 넘기는 종료는 APPROVAL_OUT_OF_RANGE');
SELECT ok((create_slot('dining_meal', '00000000-0000-4000-8000-000000000301', 'approved', NULL,
                       tests.at(2, 19), 90, 3, 4, FALSE, FALSE, 'EN')->>'ok')::BOOLEAN,
  '승인 범위 안에서 개설 성공');
SELECT is(create_slot('dining_meal', '00000000-0000-4000-8000-000000000301', 't', NULL,
                      tests.at(2, 18), 60, 3, 4, FALSE, FALSE, 'EN')->>'code',
  'VENUE_APPROVAL_REQUIRED', '승인은 1회용');
SELECT tests.logout();

SELECT row_eq(
  $$ SELECT s.checkin_method, s.confirm_deadline = s.start_time - INTERVAL '3 hours', s.venue_source,
            s.approval_id = r.id, r.used_slot_id = s.id
       FROM slots s JOIN venue_requests r ON r.place_name = 'Mangwon Noodle House'
      WHERE s.title = 'approved' $$,
  ROW('host_code'::TEXT, TRUE, 'curated'::TEXT, TRUE, TRUE),
  '비제휴 슬롯: host_code, 자동 취소는 3시간 전, 승인 사용 기록');

-- 상시 허용 장소(max_party_size 6, 상한 1)
SELECT tests.login('00000000-0000-4000-a000-0000000000a1');
SELECT is(create_slot('dining_meal', '00000000-0000-4000-8000-000000000302', 't', NULL,
                      NOW() + INTERVAL '4 hours', 90, 4, 6, FALSE, FALSE, 'EN')->>'code',
  'START_TOO_SOON', '비제휴는 6시간 이상 앞이어야 한다');
SELECT is(create_slot('dining_meal', '00000000-0000-4000-8000-000000000302', 't', NULL,
                      tests.at(2, 14), 90, 4, 8, FALSE, FALSE, 'EN')->>'code',
  'APPROVAL_OUT_OF_RANGE', '상시 허용 인원 초과');
SELECT ok((create_slot('dining_meal', '00000000-0000-4000-8000-000000000302', 'standing', NULL,
                       tests.at(2, 14), 90, 4, 6, TRUE, FALSE, 'EN')->>'ok')::BOOLEAN,
  '상시 허용 장소 개설 성공');
SELECT tests.login('00000000-0000-4000-a000-0000000000a2');
SELECT is(create_slot('dining_meal', '00000000-0000-4000-8000-000000000302', 't', NULL,
                      tests.at(2, 14) + INTERVAL '30 minutes', 90, 4, 6, FALSE, FALSE, 'EN')->>'code',
  'VENUE_BUSY', '비제휴 장소는 동시 모임 1개');
SELECT tests.logout();

-- 검증되지 않은 장소는 보이지도, 쓰이지도 않는다
UPDATE venues SET verification_status = 'flagged' WHERE id = '00000000-0000-4000-8000-000000000202';
SELECT tests.login('00000000-0000-4000-a000-0000000000a1');
SELECT is((SELECT COUNT(*)::INT FROM venues WHERE id = '00000000-0000-4000-8000-000000000202'), 0,
  'flagged 장소는 읽을 수 없다');
SELECT is(create_slot('dining_meal', '00000000-0000-4000-8000-000000000202', 't', NULL,
                      tests.at(2, 12), 90, 4, 6, FALSE, FALSE, 'EN')->>'code',
  'VENUE_INVALID', 'flagged 장소는 VENUE_INVALID');
SELECT tests.logout();

-- ---------------------------------------------------------------------
-- 체크인 (BR-21, BR-22)
-- ---------------------------------------------------------------------
-- 지금 체크인 창 안에 있는 확정 슬롯을 직접 만든다(개설 규칙은 위에서 검증했음).
INSERT INTO slots (id, host_id, category_code, venue_id, title, start_time, end_time,
                   min_participants, max_participants, cancel_deadline, checkin_method, confirm_deadline, venue_source)
VALUES
  ('00000000-0000-4000-c000-000000000001', '00000000-0000-4000-a000-0000000000a1', 'dining_meal',
   '00000000-0000-4000-8000-000000000301', 'hc', NOW() - INTERVAL '5 minutes', NOW() + INTERVAL '85 minutes',
   3, 6, NOW() - INTERVAL '2 hours', 'host_code', NOW() - INTERVAL '3 hours', 'curated'),
  ('00000000-0000-4000-c000-000000000002', '00000000-0000-4000-a000-0000000000a2', 'dining_meal',
   '00000000-0000-4000-8000-000000000204', 'qr', NOW() + INTERVAL '10 days', NOW() + INTERVAL '10 days 90 minutes',
   2, 6, NOW() + INTERVAL '10 days', 'venue_qr', NOW() + INTERVAL '10 days', 'partner');

INSERT INTO participants (slot_id, user_id, role, during)
SELECT '00000000-0000-4000-c000-000000000001', u, CASE WHEN u = '00000000-0000-4000-a000-0000000000a1'::UUID THEN 'host' ELSE 'guest' END,
       tstzrange(NOW() - INTERVAL '5 minutes', NOW() + INTERVAL '85 minutes')
  FROM unnest(ARRAY['00000000-0000-4000-a000-0000000000a1', '00000000-0000-4000-a000-0000000000b1',
                    '00000000-0000-4000-a000-0000000000b2', '00000000-0000-4000-a000-0000000000b3']::UUID[]) u;
SELECT refresh_slot_status('00000000-0000-4000-c000-000000000001');

CREATE FUNCTION tests.visits(p UUID) RETURNS INT LANGUAGE sql AS $$ SELECT verified_visits FROM users WHERE id = p $$;

SELECT tests.login('00000000-0000-4000-a000-0000000000a2');
SELECT is(issue_checkin_code('00000000-0000-4000-c000-000000000002')->>'code', 'CHECKIN_METHOD_MISMATCH',
  'venue_qr 슬롯에는 코드를 발급하지 않는다');
SELECT is(check_in_with_code('00000000-0000-4000-c000-000000000002', '000000')->>'code', 'CHECKIN_METHOD_MISMATCH',
  'venue_qr 슬롯은 코드 체크인 불가');
SELECT tests.login('00000000-0000-4000-a000-0000000000a1');
SELECT ok((issue_checkin_code('00000000-0000-4000-c000-000000000001')->>'ok')::BOOLEAN, '호스트 코드 발급');
SELECT tests.logout();

SELECT perform_check_in('00000000-0000-4000-a000-0000000000a1', '00000000-0000-4000-c000-000000000001');
SELECT perform_check_in('00000000-0000-4000-a000-0000000000b1', '00000000-0000-4000-c000-000000000001');
SELECT is(tests.visits('00000000-0000-4000-a000-0000000000a1') + tests.visits('00000000-0000-4000-a000-0000000000b1'), 0,
  'host_code: min 미달이면 방문 인증 없음');
SELECT perform_check_in('00000000-0000-4000-a000-0000000000b2', '00000000-0000-4000-c000-000000000001');
SELECT results_eq(
  $$ SELECT verified_visits FROM users WHERE id IN ('00000000-0000-4000-a000-0000000000a1',
       '00000000-0000-4000-a000-0000000000b1', '00000000-0000-4000-a000-0000000000b2') $$,
  $$ VALUES (1), (1), (1) $$,
  'host_code: min 도달 시 체크인한 전원 +1');
SELECT perform_check_in('00000000-0000-4000-a000-0000000000b3', '00000000-0000-4000-c000-000000000001');
SELECT results_eq(
  $$ SELECT verified_visits FROM users WHERE id IN ('00000000-0000-4000-a000-0000000000a1',
       '00000000-0000-4000-a000-0000000000b1', '00000000-0000-4000-a000-0000000000b2',
       '00000000-0000-4000-a000-0000000000b3') ORDER BY id $$,
  $$ VALUES (1), (1), (1), (1) $$,
  'host_code: min 이후에는 본인만 +1');

-- ---------------------------------------------------------------------
-- slot_maintenance: confirm_deadline 기준 자동 취소, 요청 만료
-- ---------------------------------------------------------------------
INSERT INTO slots (id, host_id, category_code, venue_id, title, start_time, end_time,
                   min_participants, max_participants, cancel_deadline, checkin_method, confirm_deadline, venue_source)
VALUES ('00000000-0000-4000-c000-000000000003', '00000000-0000-4000-a000-0000000000b4', 'dining_meal',
        '00000000-0000-4000-8000-000000000302', 'deadline', NOW() + INTERVAL '2 hours', NOW() + INTERVAL '3 hours',
        4, 6, NOW(), 'host_code', NOW() - INTERVAL '1 hour', 'curated');
INSERT INTO participants (slot_id, user_id, role, during)
VALUES ('00000000-0000-4000-c000-000000000003', '00000000-0000-4000-a000-0000000000b4', 'host',
        tstzrange(NOW() + INTERVAL '2 hours', NOW() + INTERVAL '3 hours'));
INSERT INTO venue_requests (user_id, category_code, place_name, desired_start, party_size)
VALUES ('00000000-0000-4000-a000-0000000000b4', 'dining_meal', 'late', NOW() + INTERVAL '2 hours', 4);

SELECT slot_maintenance();
SELECT is((SELECT status FROM slots WHERE id = '00000000-0000-4000-c000-000000000003'), 'cancelled',
  'confirm_deadline이 지난 open 슬롯은 자동 취소');
SELECT is((SELECT status FROM slots WHERE title = 'approved'), 'open',
  'confirm_deadline 전인 open 슬롯은 유지');
SELECT is((SELECT status FROM venue_requests WHERE place_name = 'late'), 'expired',
  '희망 시작 3시간 전이 지난 요청은 만료');
SELECT ok(EXISTS (SELECT 1 FROM notifications WHERE user_id = '00000000-0000-4000-a000-0000000000b4'
                    AND type = 'venue_request_expired'), '만료 알림');

-- 권한
SELECT ok(NOT has_function_privilege('authenticated', 'set_venue_request_contacting(uuid, uuid)', 'EXECUTE'),
  'set_venue_request_contacting은 서버 전용');
SELECT ok(has_function_privilege('service_role',
  'resolve_venue_request(uuid, uuid, text, uuid, timestamptz, timestamptz, integer, text)', 'EXECUTE'),
  'service_role은 resolve_venue_request 실행 가능');
SELECT ok(NOT has_function_privilege('authenticated', 'perform_check_in(uuid, uuid)', 'EXECUTE'),
  'perform_check_in은 서버 전용');

-- 불변식 검사(JT-902)는 하지 않는다: 장소 규칙만 보려고 호스트 참가 행·승인 요청 없이 직접 넣은 모임이 있다.

SELECT * FROM finish();
ROLLBACK;
