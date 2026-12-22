-- 탈퇴(delete_account, 01 BR-14) 검증 (pgTAP). 끝에 롤백한다.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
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

-- d1: 탈퇴하는 사람, d2·d3: 게스트, d4: 다른 호스트, d5: 정지된 사람, d6: 운영자였다가 탈퇴
INSERT INTO auth.users (id, aud, role, email)
SELECT ('00000000-0000-4000-a000-0000000009d' || n)::UUID, 'authenticated', 'authenticated', 'd' || n || '@test.local'
  FROM generate_series(1, 6) n;
UPDATE users SET display_name = 'Dana Kim', nationality = 'US', age_group = '30s', gender = 'female', languages = '{EN}',
                 adult_confirmed_at = NOW(), legal_version = legal_version(), is_onboarded = TRUE, locale = 'en'
 WHERE id::TEXT LIKE '00000000-0000-4000-a000-0000000009d_';
UPDATE users SET is_suspended = TRUE WHERE id = '00000000-0000-4000-a000-0000000009d5';
INSERT INTO operators (user_id) VALUES ('00000000-0000-4000-a000-0000000009d6');

CREATE FUNCTION tests.slot(p_id UUID, p_host UUID, p_hours INT, p_cancel_deadline TIMESTAMPTZ DEFAULT NULL) RETURNS VOID
LANGUAGE plpgsql AS $$
DECLARE
  v_start TIMESTAMPTZ := date_trunc('hour', NOW()) + make_interval(hours => p_hours);
BEGIN
  INSERT INTO slots (id, host_id, category_code, venue_id, title, start_time, end_time,
                     min_participants, max_participants, cancel_deadline, checkin_method, confirm_deadline, venue_source)
  VALUES (p_id, p_host, 'dining_meal', '00000000-0000-4000-8000-000000000201', 'del-' || p_id,
          v_start, v_start + INTERVAL '90 minutes', 2, 6,
          COALESCE(p_cancel_deadline, v_start - INTERVAL '2 hours'), 'venue_qr', v_start - INTERVAL '1 hour', 'partner');
  INSERT INTO participants (slot_id, user_id, role, during)
  VALUES (p_id, p_host, 'host', tstzrange(v_start, v_start + INTERVAL '90 minutes'));
  PERFORM refresh_slot_status(p_id);
END $$;

CREATE FUNCTION tests.add_guest(p_slot UUID, p_user UUID, p_at TIMESTAMPTZ, p_status TEXT DEFAULT 'joined') RETURNS VOID
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO participants (slot_id, user_id, role, during, joined_at, status)
  SELECT p_slot, p_user, 'guest', tstzrange(start_time, end_time), p_at, p_status FROM slots WHERE id = p_slot;
  PERFORM refresh_slot_status(p_slot);
END $$;

CREATE FUNCTION tests.part(p_slot UUID, p_user UUID) RETURNS participants
LANGUAGE sql AS $$ SELECT * FROM participants WHERE slot_id = p_slot AND user_id = p_user $$;

-- A: d1 호스트 + d2(먼저), d3 → d2 승계
SELECT tests.slot('00000000-0000-4000-c000-0000000009a1', '00000000-0000-4000-a000-0000000009d1', 50);
SELECT tests.add_guest('00000000-0000-4000-c000-0000000009a1', '00000000-0000-4000-a000-0000000009d3', NOW() - INTERVAL '1 hour');
SELECT tests.add_guest('00000000-0000-4000-c000-0000000009a1', '00000000-0000-4000-a000-0000000009d2', NOW() - INTERVAL '2 hours');
-- B: d4 호스트, d1 게스트, 취소 마감 지남(늦은 취소 패널티 없어야 함)
SELECT tests.slot('00000000-0000-4000-c000-0000000009a2', '00000000-0000-4000-a000-0000000009d4', 60, NOW() - INTERVAL '1 hour');
SELECT tests.add_guest('00000000-0000-4000-c000-0000000009a2', '00000000-0000-4000-a000-0000000009d1', NOW());
-- C: d1 혼자 호스트 → 취소
SELECT tests.slot('00000000-0000-4000-c000-0000000009a3', '00000000-0000-4000-a000-0000000009d1', 70);
-- D: 지난 모임(d4 호스트, d1 체크인) → 기록 그대로
SELECT tests.slot('00000000-0000-4000-c000-0000000009a4', '00000000-0000-4000-a000-0000000009d4', -5);
SELECT tests.add_guest('00000000-0000-4000-c000-0000000009a4', '00000000-0000-4000-a000-0000000009d1', NOW() - INTERVAL '6 hours', 'checked_in');

-- 개인정보 행과 남길 기록
INSERT INTO social_links (id, user_id, platform, handle) VALUES
  ('00000000-0000-4000-e000-0000000009f1', '00000000-0000-4000-a000-0000000009d1', 'instagram', 'dana.k');
INSERT INTO social_verification_requests (user_id, social_link_id, platform, handle, code, expires_at)
VALUES ('00000000-0000-4000-a000-0000000009d1', '00000000-0000-4000-e000-0000000009f1', 'instagram', 'dana.k', 'JT-ABC123', NOW() + INTERVAL '1 day');
INSERT INTO identity_verifications (user_id, method, provider) VALUES ('00000000-0000-4000-a000-0000000009d1', 'phone', 'test');
INSERT INTO blocks (blocker_id, blocked_id) VALUES
  ('00000000-0000-4000-a000-0000000009d1', '00000000-0000-4000-a000-0000000009d4'),
  ('00000000-0000-4000-a000-0000000009d2', '00000000-0000-4000-a000-0000000009d1');
INSERT INTO venue_requests (id, user_id, category_code, place_name, desired_start, party_size, status) VALUES
  ('00000000-0000-4000-e000-0000000009b1', '00000000-0000-4000-a000-0000000009d1', 'dining_meal', 'Place A', NOW() + INTERVAL '2 days', 4, 'new'),
  ('00000000-0000-4000-e000-0000000009b2', '00000000-0000-4000-a000-0000000009d1', 'dining_meal', 'Place B', NOW() + INTERVAL '2 days', 4, 'expired');
INSERT INTO reviews (slot_id, reviewer_id, reviewee_id, rating) VALUES
  ('00000000-0000-4000-c000-0000000009a4', '00000000-0000-4000-a000-0000000009d4', '00000000-0000-4000-a000-0000000009d1', 5),
  ('00000000-0000-4000-c000-0000000009a4', '00000000-0000-4000-a000-0000000009d1', '00000000-0000-4000-a000-0000000009d4', 4);
INSERT INTO reports (reporter_id, target_user_id, reason) VALUES
  ('00000000-0000-4000-a000-0000000009d4', '00000000-0000-4000-a000-0000000009d1', 'spam');
SELECT is_empty($$SELECT * FROM tests.invariant_violations()$$, '준비: 위반 없음');
DELETE FROM notifications WHERE user_id::TEXT LIKE '00000000-0000-4000-a000-0000000009d_' AND user_id <> '00000000-0000-4000-a000-0000000009d1';

-- 1. 클라이언트는 부를 수 없다
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-0000000009d1');
SELECT throws_ok($$SELECT delete_account('00000000-0000-4000-a000-0000000009d1')$$, '42501', NULL, 'authenticated: 실행 불가');
SELECT tests.act_as('anon');
SELECT throws_ok($$SELECT delete_account('00000000-0000-4000-a000-0000000009d1')$$, '42501', NULL, 'anon: 실행 불가');
-- 사용자는 deleted_at을 직접 바꿀 수 없다
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-0000000009d2');
SELECT throws_ok($$UPDATE users SET deleted_at = NOW() WHERE id = auth.uid()$$, '42501', NULL, 'deleted_at 직접 수정 불가');

-- 2. 입력·대상 검사
SELECT tests.act_as('service_role');
SELECT is(delete_account(NULL)->>'code', 'INVALID_INPUT', 'NULL → INVALID_INPUT');
SELECT is(delete_account('00000000-0000-4000-a000-0000000009ff')->>'code', 'USER_NOT_FOUND', '없는 사용자');
SELECT is(delete_account('00000000-0000-4000-a000-0000000009d5')->>'code', 'ACCOUNT_SUSPENDED', '정지 중 → ACCOUNT_SUSPENDED');
SELECT tests.act_as('postgres');
SELECT ok((SELECT deleted_at IS NULL AND email IS NOT NULL FROM users WHERE id = '00000000-0000-4000-a000-0000000009d5'), '정지된 계정은 그대로');

-- 3. 탈퇴
SELECT tests.act_as('service_role');
SELECT is(delete_account('00000000-0000-4000-a000-0000000009d1')::JSONB,
          '{"ok": true, "left_tables": 3, "cancelled_tables": 1, "cancelled_requests": 1, "already_deleted": false}'::JSONB,
          '탈퇴: 모임 3곳에서 빠지고 1곳 취소, 요청 1건 취소');
SELECT tests.act_as('postgres');

-- 프로필
SELECT is((SELECT row(email, display_name, avatar_url, nationality, age_group, gender, languages, current_hotel_id,
                      email_notifications, locale, is_onboarded)::TEXT
             FROM users WHERE id = '00000000-0000-4000-a000-0000000009d1'),
          row(NULL::TEXT, 'Traveler', NULL::TEXT, NULL::CHAR(2), NULL::TEXT, NULL::TEXT, '{}'::TEXT[], NULL::UUID,
              false, NULL::TEXT, false)::TEXT,
          '개인정보 칸을 비운다');
SELECT ok((SELECT deleted_at IS NOT NULL FROM users WHERE id = '00000000-0000-4000-a000-0000000009d1'), 'deleted_at 기록');

-- 모임
SELECT is((tests.part('00000000-0000-4000-c000-0000000009a1', '00000000-0000-4000-a000-0000000009d1')).status, 'cancelled', 'A: 호스트 참가 취소');
SELECT is((SELECT host_id FROM slots WHERE id = '00000000-0000-4000-c000-0000000009a1'), '00000000-0000-4000-a000-0000000009d2'::UUID, 'A: 먼저 합류한 게스트가 승계');
SELECT is((SELECT count(*)::INT FROM notifications WHERE user_id = '00000000-0000-4000-a000-0000000009d2' AND type = 'host_promoted'), 1, 'A: 승계 알림');
SELECT is((tests.part('00000000-0000-4000-c000-0000000009a2', '00000000-0000-4000-a000-0000000009d1')).late_cancel, false, 'B: 늦은 취소 아님');
SELECT is((SELECT joined_count FROM slots WHERE id = '00000000-0000-4000-c000-0000000009a2'), 1, 'B: 자리 반환');
SELECT is((SELECT status FROM slots WHERE id = '00000000-0000-4000-c000-0000000009a3'), 'cancelled', 'C: 혼자 호스트 → 취소');
SELECT is((tests.part('00000000-0000-4000-c000-0000000009a4', '00000000-0000-4000-a000-0000000009d1')).status, 'checked_in', 'D: 지난 참가 기록 유지');
SELECT is_empty($$SELECT * FROM tests.invariant_violations()$$, '탈퇴 후: 위반 없음');

-- 장소 요청
SELECT is((SELECT status FROM venue_requests WHERE id = '00000000-0000-4000-e000-0000000009b1'), 'cancelled', '처리 전 요청 취소');
SELECT is((SELECT status FROM venue_requests WHERE id = '00000000-0000-4000-e000-0000000009b2'), 'expired', '끝난 요청은 그대로');

-- 지우는 행
SELECT is((SELECT count(*)::INT FROM social_links WHERE user_id = '00000000-0000-4000-a000-0000000009d1'), 0, 'SNS 계정 삭제');
SELECT is((SELECT count(*)::INT FROM social_verification_requests WHERE user_id = '00000000-0000-4000-a000-0000000009d1'), 0, 'SNS 인증 요청 삭제');
SELECT is((SELECT count(*)::INT FROM identity_verifications WHERE user_id = '00000000-0000-4000-a000-0000000009d1'), 0, '본인 인증 결과 삭제');
SELECT is((SELECT count(*)::INT FROM notifications WHERE user_id = '00000000-0000-4000-a000-0000000009d1'), 0, '알림 삭제');
SELECT is((SELECT count(*)::INT FROM blocks WHERE '00000000-0000-4000-a000-0000000009d1' IN (blocker_id, blocked_id)), 0, '차단 관계 양방향 삭제');

-- 남기는 기록
SELECT is((SELECT count(*)::INT FROM reviews WHERE '00000000-0000-4000-a000-0000000009d1' IN (reviewer_id, reviewee_id)), 2, '리뷰 유지');
SELECT is((SELECT count(*)::INT FROM reports WHERE target_user_id = '00000000-0000-4000-a000-0000000009d1'), 1, '신고 유지');

-- 로스터: 지난 모임에서 이름·국적 없이 보인다
SELECT is((SELECT row(first_name, nationality, gender, sns_verified, id_verified)::TEXT FROM slot_roster
            WHERE slot_id = '00000000-0000-4000-c000-0000000009a4' AND user_id = '00000000-0000-4000-a000-0000000009d1'),
          row('Traveler', NULL::CHAR(2), NULL::TEXT, false, false)::TEXT, '로스터: 익명');

-- 리뷰 대상 목록에서 빠진다(d4 기준. 리뷰 기한 안)
DELETE FROM reviews WHERE reviewer_id = '00000000-0000-4000-a000-0000000009d4';
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-0000000009d4');
SELECT is((SELECT count(*)::INT FROM list_my_review_targets() WHERE out_user_id = '00000000-0000-4000-a000-0000000009d1'), 0, '리뷰 대상에서 제외');
SELECT tests.act_as('postgres');

-- 탈퇴 후 개설·합류는 PROFILE_INCOMPLETE(Auth 삭제 전 남은 세션 대비)
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-0000000009d1');
SELECT is(join_slot('00000000-0000-4000-c000-0000000009a1')->>'code', 'PROFILE_INCOMPLETE', '탈퇴 후 합류 불가');
SELECT tests.act_as('postgres');

-- 4. 재시도는 ok, 다시 정리하지 않는다
SELECT tests.act_as('service_role');
SELECT is((delete_account('00000000-0000-4000-a000-0000000009d1')->>'already_deleted')::BOOLEAN, true, '재시도: already_deleted');
SELECT tests.act_as('postgres');

-- 5. 운영자는 권한이 회수된다(행은 남는다)
SELECT tests.act_as('service_role');
SELECT is(delete_account('00000000-0000-4000-a000-0000000009d6')->>'ok', 'true', '운영자 탈퇴');
SELECT tests.act_as('postgres');
SELECT ok((SELECT revoked_at IS NOT NULL FROM operators WHERE user_id = '00000000-0000-4000-a000-0000000009d6'), '운영자 권한 회수, 행 유지');

-- 6. 탈퇴한 계정은 정지할 수 없다(해제는 본체로 넘어간다)
INSERT INTO auth.users (id, aud, role, email)
VALUES ('00000000-0000-4000-a000-0000000009d7', 'authenticated', 'authenticated', 'd7@test.local');
INSERT INTO operators (user_id) VALUES ('00000000-0000-4000-a000-0000000009d7');
SELECT tests.act_as('service_role');
SELECT is(admin_set_user_suspension('00000000-0000-4000-a000-0000000009d1', '00000000-0000-4000-a000-0000000009d7', true, 'x')->>'code',
          'ACCOUNT_DELETED', '탈퇴한 계정 정지 → ACCOUNT_DELETED');
SELECT is(admin_set_user_suspension('00000000-0000-4000-a000-0000000009d1', '00000000-0000-4000-a000-0000000009d2', true, 'x')->>'code',
          'NOT_OPERATOR', '운영자가 아니면 먼저 NOT_OPERATOR');
SELECT is(admin_set_user_suspension('00000000-0000-4000-a000-0000000009d1', '00000000-0000-4000-a000-0000000009d7', false, 'x')->>'code',
          'NOT_SUSPENDED', '해제는 본체 검사(NOT_SUSPENDED)');
SELECT is(admin_set_user_suspension('00000000-0000-4000-a000-0000000009d2', '00000000-0000-4000-a000-0000000009d7', true, 'x')->>'ok',
          'true', '탈퇴하지 않은 사람은 그대로 정지된다');
SELECT tests.act_as('postgres');
SELECT ok((SELECT NOT is_suspended FROM users WHERE id = '00000000-0000-4000-a000-0000000009d1'), '탈퇴한 계정은 정지되지 않음');

-- 7. 권한
SELECT ok(has_function_privilege('service_role', 'delete_account(uuid)', 'EXECUTE'), 'service_role 실행 가능');
SELECT ok(NOT has_function_privilege('authenticated', 'delete_account(uuid)', 'EXECUTE'), 'authenticated 실행 불가');
SELECT ok(NOT has_function_privilege('anon', 'delete_account(uuid)', 'EXECUTE'), 'anon 실행 불가');
SELECT ok(NOT has_function_privilege('service_role', 'admin_set_user_suspension_core(uuid, uuid, boolean, text, uuid)', 'EXECUTE'), '정지 본체는 직접 실행 불가');

SELECT * FROM finish();
ROLLBACK;
