-- JT-805 장소 요청 처리(D-13)와 비제휴 장소 등록(admin_save_curated_venue) 검증 (pgTAP). 끝에 롤백한다.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
\ir ../helpers/seed-fixture.psql

SELECT no_plan();

-- r1: 운영자, r2: 다른 운영자, r3: 회수된 운영자, r4: 요청자(일반 사용자)
INSERT INTO auth.users (id, aud, role, email)
SELECT ('00000000-0000-4000-a000-0000000009a' || n)::UUID, 'authenticated', 'authenticated', 'r' || n || '@test.local'
  FROM generate_series(1, 4) n;
INSERT INTO operators (user_id) VALUES ('00000000-0000-4000-a000-0000000009a1'), ('00000000-0000-4000-a000-0000000009a2');
INSERT INTO operators (user_id, revoked_at) VALUES ('00000000-0000-4000-a000-0000000009a3', NOW());

-- 요청은 RPC 검사(호스트 인증 등)와 무관하게 직접 만든다(처리 함수만 검증)
INSERT INTO venue_requests (id, user_id, category_code, place_name, desired_start, party_size) VALUES
  ('00000000-0000-4000-a000-0000000009b1', '00000000-0000-4000-a000-0000000009a4', 'dining_meal', 'Req One', NOW() + INTERVAL '2 days', 4),
  ('00000000-0000-4000-a000-0000000009b2', '00000000-0000-4000-a000-0000000009a4', 'dining_meal', 'Req Two', NOW() + INTERVAL '2 days', 4);

-- ---------------------------------------------------------------------
-- 1. 처리 함수: 활성 운영자만
-- ---------------------------------------------------------------------
SELECT is(set_venue_request_contacting('00000000-0000-4000-a000-0000000009b1', NULL)->>'code', 'NOT_OPERATOR', 'contacting: 운영자 없음');
SELECT is(set_venue_request_contacting('00000000-0000-4000-a000-0000000009b1', '00000000-0000-4000-a000-0000000009a4')->>'code',
          'NOT_OPERATOR', 'contacting: 일반 사용자');
SELECT is(set_venue_request_contacting('00000000-0000-4000-a000-0000000009b1', '00000000-0000-4000-a000-0000000009a3')->>'code',
          'NOT_OPERATOR', 'contacting: 회수된 운영자');
SELECT is(resolve_venue_request('00000000-0000-4000-a000-0000000009b1', '00000000-0000-4000-a000-0000000009a4', 'reject',
                                p_reject_reason => 'closed')->>'code', 'NOT_OPERATOR', 'resolve: 일반 사용자');
SELECT is(resolve_venue_request('00000000-0000-4000-a000-0000000009b1', '00000000-0000-4000-a000-0000000009a3', 'bogus')->>'code',
          'NOT_OPERATOR', 'resolve: NOT_OPERATOR를 가장 먼저 본다');
SELECT is((SELECT status FROM venue_requests WHERE id = '00000000-0000-4000-a000-0000000009b1'), 'new', '거부된 호출은 바꾸지 않는다');

-- D-13: 누구나 가져가고, 가져간 사람이 기록되고, 다른 운영자가 마무리할 수 있다
SELECT ok((set_venue_request_contacting('00000000-0000-4000-a000-0000000009b1', '00000000-0000-4000-a000-0000000009a1')->>'ok')::BOOLEAN,
          '운영자 1이 확인 시작');
SELECT is((SELECT handled_by FROM venue_requests WHERE id = '00000000-0000-4000-a000-0000000009b1'),
          '00000000-0000-4000-a000-0000000009a1'::UUID, '가져간 운영자가 기록된다');
SELECT is(set_venue_request_contacting('00000000-0000-4000-a000-0000000009b1', '00000000-0000-4000-a000-0000000009a2')->>'code',
          'REQUEST_NOT_OPEN', '이미 확인 중이면 다시 가져갈 수 없다');
SELECT ok((resolve_venue_request('00000000-0000-4000-a000-0000000009b1', '00000000-0000-4000-a000-0000000009a2', 'approve',
                                 '00000000-0000-4000-8000-000000000301', NOW() + INTERVAL '2 days', NOW() + INTERVAL '2 days 3 hours', 4)->>'ok')::BOOLEAN,
          '다른 운영자가 승인으로 마무리');
SELECT is((SELECT row(status, handled_by, approved_party_max)::TEXT FROM venue_requests WHERE id = '00000000-0000-4000-a000-0000000009b1'),
          row('approved', '00000000-0000-4000-a000-0000000009a2'::UUID, 4)::TEXT, '마무리한 운영자와 승인 값');
SELECT is(resolve_venue_request('00000000-0000-4000-a000-0000000009b1', '00000000-0000-4000-a000-0000000009a1', 'reject',
                                p_reject_reason => 'closed')->>'code', 'REQUEST_NOT_OPEN', '끝난 요청은 다시 처리할 수 없다');
SELECT ok((resolve_venue_request('00000000-0000-4000-a000-0000000009b2', '00000000-0000-4000-a000-0000000009a1', 'reject',
                                 p_reject_reason => 'no_answer')->>'ok')::BOOLEAN, 'new에서 바로 거절');
SELECT is((SELECT count(*)::INT FROM notifications WHERE user_id = '00000000-0000-4000-a000-0000000009a4'
            AND type IN ('venue_request_approved', 'venue_request_rejected')), 2, '요청자에게 승인·거절 알림');

-- ---------------------------------------------------------------------
-- 2. 비제휴 장소 등록
-- ---------------------------------------------------------------------
CREATE FUNCTION pg_temp.save(p_operator UUID, p_type TEXT, p_standing BOOLEAN, p_party INT, p_id UUID DEFAULT NULL, p_url TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE sql AS $$
  SELECT admin_save_curated_venue(p_operator, '  테스트 식당  ', '', p_type, 'hongdae', ' Seoul Mapo-gu ', 37.55, 126.92,
                                  p_url, p_standing, p_party, true, p_id)
$$;

SELECT is(pg_temp.save('00000000-0000-4000-a000-0000000009a4', 'restaurant', false, NULL)->>'code', 'NOT_OPERATOR', '일반 사용자: NOT_OPERATOR');
SELECT is(pg_temp.save('00000000-0000-4000-a000-0000000009a3', 'restaurant', false, NULL)->>'code', 'NOT_OPERATOR', '회수된 운영자: NOT_OPERATOR');
-- 장소 유형은 비제휴를 허용하는 카테고리의 allowed_venue_types에서 읽는다(시드: dining_meal → restaurant)
SELECT is(pg_temp.save('00000000-0000-4000-a000-0000000009a1', 'bar', false, NULL)->>'code', 'INVALID_INPUT',
          '비제휴를 허용하는 카테고리에 없는 유형(bar): INVALID_INPUT');
SELECT is(pg_temp.save('00000000-0000-4000-a000-0000000009a1', 'restaurant', true, NULL)->>'code', 'INVALID_INPUT',
          '상시 허용인데 최대 인원 없음: INVALID_INPUT');
SELECT is(pg_temp.save('00000000-0000-4000-a000-0000000009a1', 'restaurant', true, 13)->>'code', 'INVALID_INPUT', '최대 인원 13: INVALID_INPUT');
SELECT is(pg_temp.save('00000000-0000-4000-a000-0000000009a1', 'restaurant', false, NULL, NULL, 'http://x.test')->>'code', 'INVALID_INPUT',
          'https가 아닌 주소: INVALID_INPUT');
SELECT is(admin_save_curated_venue('00000000-0000-4000-a000-0000000009a1', ' ', NULL, 'restaurant', 'hongdae', 'x', 37.5, 126.9,
                                   NULL, false, NULL, true)->>'code', 'INVALID_INPUT', '빈 이름: INVALID_INPUT');
SELECT is(admin_save_curated_venue('00000000-0000-4000-a000-0000000009a1', 'x', NULL, 'restaurant', 'nowhere', 'x', 37.5, 126.9,
                                   NULL, false, NULL, true)->>'code', 'INVALID_INPUT', '모르는 지역: INVALID_INPUT');

CREATE TEMP TABLE ids (k TEXT PRIMARY KEY, v UUID);
INSERT INTO ids SELECT 'v', (pg_temp.save('00000000-0000-4000-a000-0000000009a1', 'restaurant', false, 6)->>'venue_id')::UUID;
SELECT ok((SELECT v FROM ids WHERE k = 'v') IS NOT NULL, '비제휴 장소 만들기');
SELECT is((SELECT row(source, verification_status, max_concurrent_slots, standing_approval, max_party_size IS NULL,
                      name_ko, name_en IS NULL, address)::TEXT FROM venues WHERE id = (SELECT v FROM ids WHERE k = 'v')),
          row('curated', 'approved', 1, false, true, '테스트 식당', true, 'Seoul Mapo-gu')::TEXT,
          'curated, 확인됨, 동시 1, 상시 허용이 아니면 최대 인원을 저장하지 않는다, 공백 정리');
SELECT is((SELECT count(*)::INT FROM venue_secrets WHERE venue_id = (SELECT v FROM ids WHERE k = 'v')), 0, 'QR 키를 만들지 않는다');

SELECT is(pg_temp.save('00000000-0000-4000-a000-0000000009a2', 'restaurant', true, 8, (SELECT v FROM ids WHERE k = 'v'))->>'created',
          'false', '다른 운영자가 고치기(상시 허용으로)');
SELECT is((SELECT row(standing_approval, max_party_size)::TEXT FROM venues WHERE id = (SELECT v FROM ids WHERE k = 'v')),
          row(true, 8)::TEXT, '상시 허용과 최대 인원 저장');
SELECT is(pg_temp.save('00000000-0000-4000-a000-0000000009a1', 'restaurant', false, NULL, '00000000-0000-4000-8000-000000000201')->>'code',
          'VENUE_NOT_FOUND', '제휴 장소는 이 함수로 고칠 수 없다');
SELECT is(pg_temp.save('00000000-0000-4000-a000-0000000009a1', 'restaurant', false, NULL, gen_random_uuid())->>'code',
          'VENUE_NOT_FOUND', '없는 장소: VENUE_NOT_FOUND');

-- 새로 등록한 장소로 승인할 수 있다
INSERT INTO venue_requests (id, user_id, category_code, place_name, desired_start, party_size) VALUES
  ('00000000-0000-4000-a000-0000000009b3', '00000000-0000-4000-a000-0000000009a4', 'dining_meal', 'Req Three', NOW() + INTERVAL '3 days', 4);
SELECT ok((resolve_venue_request('00000000-0000-4000-a000-0000000009b3', '00000000-0000-4000-a000-0000000009a1', 'approve',
                                 (SELECT v FROM ids WHERE k = 'v'), NOW() + INTERVAL '3 days', NOW() + INTERVAL '3 days 2 hours', 6)->>'ok')::BOOLEAN,
          '새로 등록한 장소로 승인');

-- ---------------------------------------------------------------------
-- 3. 권한: service_role만
-- ---------------------------------------------------------------------
SELECT ok(NOT has_function_privilege('authenticated',
  'admin_save_curated_venue(uuid, text, text, text, text, text, double precision, double precision, text, boolean, integer, boolean, uuid)', 'EXECUTE'),
  'authenticated는 admin_save_curated_venue 실행 불가');
SELECT ok(NOT has_function_privilege('anon',
  'admin_save_curated_venue(uuid, text, text, text, text, text, double precision, double precision, text, boolean, integer, boolean, uuid)', 'EXECUTE'),
  'anon은 admin_save_curated_venue 실행 불가');
SELECT ok(has_function_privilege('service_role',
  'admin_save_curated_venue(uuid, text, text, text, text, text, double precision, double precision, text, boolean, integer, boolean, uuid)', 'EXECUTE'),
  'service_role은 admin_save_curated_venue 실행 가능');
SELECT ok(NOT has_function_privilege('authenticated', 'set_venue_request_contacting(uuid, uuid)', 'EXECUTE'),
  '바꾼 뒤에도 set_venue_request_contacting은 서버 전용');
SELECT ok(NOT has_function_privilege('authenticated',
  'resolve_venue_request(uuid, uuid, text, uuid, timestamptz, timestamptz, integer, text)', 'EXECUTE'),
  '바꾼 뒤에도 resolve_venue_request는 서버 전용');

SELECT * FROM finish();
ROLLBACK;
