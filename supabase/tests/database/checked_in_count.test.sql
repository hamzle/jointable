-- JT-406 slots.checked_in_count 검증 (pgTAP). 실행: pnpm test:db. 끝에 롤백한다.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
-- 시드의 가상 숙소·장소(고정 id). 시드 없는 DB에서도 트랜잭션 안에서 만들고 끝에 롤백한다
\ir ../helpers/seed-fixture.psql

SELECT no_plan();

-- 사용자 4명, 제휴 장소(201, 혜택 기준 4명)의 확정된 venue_qr 모임
INSERT INTO auth.users (id, aud, role, email) VALUES
  ('00000000-0000-4000-a000-0000000000b1', 'authenticated', 'authenticated', 'b1@test.local'),
  ('00000000-0000-4000-a000-0000000000b2', 'authenticated', 'authenticated', 'b2@test.local'),
  ('00000000-0000-4000-a000-0000000000b3', 'authenticated', 'authenticated', 'b3@test.local'),
  ('00000000-0000-4000-a000-0000000000b4', 'authenticated', 'authenticated', 'b4@test.local'),
  ('00000000-0000-4000-a000-0000000000b5', 'authenticated', 'authenticated', 'b5@test.local');
UPDATE users SET nationality = 'US', age_group = '30s', gender = 'female', languages = '{en}',
                 adult_confirmed_at = NOW(), legal_version = legal_version(), is_onboarded = TRUE
 WHERE id::TEXT LIKE '00000000-0000-4000-a000-0000000000b_';

INSERT INTO slots (id, host_id, category_code, venue_id, title, start_time, end_time, status,
                   min_participants, max_participants, cancel_deadline, checkin_method, confirm_deadline,
                   venue_source, joined_count)
VALUES ('00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-a000-0000000000b1', 'dining_meal',
        '00000000-0000-4000-8000-000000000201', 'count', NOW() + INTERVAL '10 minutes', NOW() + INTERVAL '100 minutes',
        'confirmed', 2, 6, NOW(), 'venue_qr', NOW(), 'partner', 5);
INSERT INTO participants (slot_id, user_id, role, during)
SELECT '00000000-0000-4000-8000-0000000000d1', u.id, CASE WHEN u.id::TEXT LIKE '%b1' THEN 'host' ELSE 'guest' END,
       tstzrange(NOW() + INTERVAL '10 minutes', NOW() + INTERVAL '100 minutes')
  FROM users u WHERE u.id::TEXT LIKE '00000000-0000-4000-a000-0000000000b_';

SELECT is((SELECT checked_in_count FROM slots WHERE id = '00000000-0000-4000-8000-0000000000d1'), 0, '처음에는 0');

-- 1. 체크인할 때마다 slots.checked_in_count가 RPC의 checked_in_count와 같다
SELECT is(perform_check_in('00000000-0000-4000-a000-0000000000b1', '00000000-0000-4000-8000-0000000000d1') ->> 'checked_in_count', '1', 'RPC 1');
SELECT is((SELECT checked_in_count FROM slots WHERE id = '00000000-0000-4000-8000-0000000000d1'), 1, '슬롯 1');
SELECT perform_check_in('00000000-0000-4000-a000-0000000000b2', '00000000-0000-4000-8000-0000000000d1');
SELECT perform_check_in('00000000-0000-4000-a000-0000000000b3', '00000000-0000-4000-8000-0000000000d1');
SELECT is((SELECT checked_in_count FROM slots WHERE id = '00000000-0000-4000-8000-0000000000d1'), 3, '슬롯 3');
SELECT is((SELECT COUNT(*)::INT FROM benefit_redemptions br JOIN participants p ON p.id = br.participant_id
            WHERE p.slot_id = '00000000-0000-4000-8000-0000000000d1'), 0, '기준(4) 미만: 혜택 없음');

-- 2. 이미 체크인한 사람이 다시 시도해도 그대로
SELECT is(perform_check_in('00000000-0000-4000-a000-0000000000b3', '00000000-0000-4000-8000-0000000000d1') ->> 'code', 'ALREADY_CHECKED_IN', '중복');
SELECT is((SELECT checked_in_count FROM slots WHERE id = '00000000-0000-4000-8000-0000000000d1'), 3, '중복 후에도 3');

-- 3. 체크인하지 않은 참가자의 상태 변화(joined → cancelled)는 체크인 인원과 관계없다
UPDATE participants SET status = 'cancelled'
 WHERE slot_id = '00000000-0000-4000-8000-0000000000d1' AND user_id = '00000000-0000-4000-a000-0000000000b5';
SELECT refresh_slot_status('00000000-0000-4000-8000-0000000000d1');  -- leave_slot처럼 인원을 다시 센다
SELECT is((SELECT checked_in_count FROM slots WHERE id = '00000000-0000-4000-8000-0000000000d1'), 3, '취소 후에도 3');

-- 4. 기준 도달: 같은 트랜잭션에서 4명 모두 혜택 발급, 인원 4
SELECT perform_check_in('00000000-0000-4000-a000-0000000000b4', '00000000-0000-4000-8000-0000000000d1');
SELECT is((SELECT checked_in_count FROM slots WHERE id = '00000000-0000-4000-8000-0000000000d1'), 4, '슬롯 4');
SELECT is((SELECT COUNT(*)::INT FROM benefit_redemptions br JOIN participants p ON p.id = br.participant_id
            WHERE p.slot_id = '00000000-0000-4000-8000-0000000000d1'), 4, '기준 도달: 체크인한 4명에게 혜택');

-- 5. 클라이언트는 checked_in_count를 쓸 수 없다(슬롯 쓰기 차단)
SET LOCAL role authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-a000-0000000000b1', 'role', 'authenticated')::TEXT, TRUE);
SELECT throws_ok(
  $$UPDATE slots SET checked_in_count = 99 WHERE id = '00000000-0000-4000-8000-0000000000d1'$$,
  '42501', NULL, '클라이언트 직접 갱신 차단');
SELECT is((SELECT checked_in_count FROM slots WHERE id = '00000000-0000-4000-8000-0000000000d1'), 4, '참가자는 인원을 읽을 수 있다');
RESET role;

-- 불변식(01 6절, JT-902): 이 파일에서 만든 모임 기준
RESET ROLE;
\ir ../helpers/invariants.psql
SELECT is_empty($$SELECT * FROM tests.invariant_violations()$$, '불변식: 이 파일의 모임');

SELECT * FROM finish();
ROLLBACK;
