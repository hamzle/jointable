-- JT-808 숙소 도보 시간 교체(admin_replace_walk_times) 검증 (pgTAP). 끝에 롤백한다. 시드에 기대지 않는다.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;

SELECT no_plan();

-- w1: 운영자, w2: 회수된 운영자, w3: 일반 사용자
INSERT INTO auth.users (id, aud, role, email)
SELECT ('00000000-0000-4000-a000-0000000008b' || n)::UUID, 'authenticated', 'authenticated', 'w' || n || '@test.local'
  FROM generate_series(1, 3) n;
INSERT INTO operators (user_id) VALUES ('00000000-0000-4000-a000-0000000008b1');
INSERT INTO operators (user_id, revoked_at) VALUES ('00000000-0000-4000-a000-0000000008b2', NOW());

INSERT INTO hotels (id, name, area_code, address, latitude, longitude, qr_code) VALUES
  ('00000000-0000-4000-8000-0000000081a1', 'Walk Hotel A', 'hongdae', 'Seoul', 37.55, 126.92, 'h-walk-test-a'),
  ('00000000-0000-4000-8000-0000000081a2', 'Walk Hotel B', 'hongdae', 'Seoul', 37.55, 126.92, 'h-walk-test-b');
INSERT INTO venues (id, venue_type, source, verification_status, name_ko, name_en, area_code, address, latitude, longitude)
SELECT ('00000000-0000-4000-8000-0000000081b' || n)::UUID, 'restaurant', 'partner', 'approved', '도보 장소 ' || n, 'Walk Venue ' || n, 'hongdae', 'Seoul', 37.55, 126.92
  FROM generate_series(1, 4) n;
-- 숙소 A: 장소 1(5분), 2(10분), 3(15분). 숙소 B: 장소 1(7분)
INSERT INTO venue_walk_times (hotel_id, venue_id, walk_minutes) VALUES
  ('00000000-0000-4000-8000-0000000081a1', '00000000-0000-4000-8000-0000000081b1', 5),
  ('00000000-0000-4000-8000-0000000081a1', '00000000-0000-4000-8000-0000000081b2', 10),
  ('00000000-0000-4000-8000-0000000081a1', '00000000-0000-4000-8000-0000000081b3', 15),
  ('00000000-0000-4000-8000-0000000081a2', '00000000-0000-4000-8000-0000000081b1', 7);

CREATE FUNCTION pg_temp.put(p_operator UUID, p_rows JSONB, p_hotel UUID DEFAULT '00000000-0000-4000-8000-0000000081a1')
RETURNS JSONB LANGUAGE sql AS $$ SELECT admin_replace_walk_times(p_hotel, p_operator, p_rows) $$;
CREATE FUNCTION pg_temp.row(n INT, m JSONB) RETURNS JSONB LANGUAGE sql AS $$
  SELECT jsonb_build_object('venue_id', '00000000-0000-4000-8000-0000000081b' || n, 'minutes', m)
$$;
CREATE FUNCTION pg_temp.walk(p_hotel UUID DEFAULT '00000000-0000-4000-8000-0000000081a1')
RETURNS TABLE (venue TEXT, minutes INT) LANGUAGE sql AS $$
  SELECT right(venue_id::TEXT, 1), walk_minutes FROM venue_walk_times WHERE hotel_id = p_hotel ORDER BY 1
$$;

-- ---------------------------------------------------------------------
-- 1. 값 범위(CHECK)
-- ---------------------------------------------------------------------
SELECT throws_ok($$INSERT INTO venue_walk_times VALUES ('00000000-0000-4000-8000-0000000081a2', '00000000-0000-4000-8000-0000000081b2', 0)$$,
                 '23514', NULL, '0분은 저장할 수 없다');
SELECT throws_ok($$INSERT INTO venue_walk_times VALUES ('00000000-0000-4000-8000-0000000081a2', '00000000-0000-4000-8000-0000000081b2', 61)$$,
                 '23514', NULL, '61분은 저장할 수 없다');

-- ---------------------------------------------------------------------
-- 2. 검사 순서
-- ---------------------------------------------------------------------
SELECT is(pg_temp.put('00000000-0000-4000-a000-0000000008b3', '[]')->>'code', 'NOT_OPERATOR', '일반 사용자: NOT_OPERATOR');
SELECT is(pg_temp.put('00000000-0000-4000-a000-0000000008b2', '[]')->>'code', 'NOT_OPERATOR', '회수된 운영자: NOT_OPERATOR');
SELECT is(pg_temp.put(NULL, '[]')->>'code', 'NOT_OPERATOR', '운영자 없음: NOT_OPERATOR');
SELECT is(pg_temp.put('00000000-0000-4000-a000-0000000008b3', '[]', gen_random_uuid())->>'code', 'NOT_OPERATOR', '운영자 확인이 숙소 확인보다 먼저');
SELECT is(pg_temp.put('00000000-0000-4000-a000-0000000008b1', '[]', gen_random_uuid())->>'code', 'HOTEL_NOT_FOUND', '없는 숙소: HOTEL_NOT_FOUND');
SELECT is(pg_temp.put('00000000-0000-4000-a000-0000000008b1', '[]', NULL)->>'code', 'HOTEL_NOT_FOUND', '숙소 없음: HOTEL_NOT_FOUND');

SELECT is(pg_temp.put('00000000-0000-4000-a000-0000000008b1', NULL)->>'code', 'INVALID_INPUT', '목록 없음: INVALID_INPUT');
SELECT is(pg_temp.put('00000000-0000-4000-a000-0000000008b1', '{}')->>'code', 'INVALID_INPUT', '배열이 아님: INVALID_INPUT');
SELECT is(pg_temp.put('00000000-0000-4000-a000-0000000008b1', jsonb_build_array(pg_temp.row(1, '0')))->>'code', 'INVALID_INPUT', '0분: INVALID_INPUT');
SELECT is(pg_temp.put('00000000-0000-4000-a000-0000000008b1', jsonb_build_array(pg_temp.row(1, '61')))->>'code', 'INVALID_INPUT', '61분: INVALID_INPUT');
SELECT is(pg_temp.put('00000000-0000-4000-a000-0000000008b1', jsonb_build_array(pg_temp.row(1, '7.5')))->>'code', 'INVALID_INPUT', '소수: INVALID_INPUT');
SELECT is(pg_temp.put('00000000-0000-4000-a000-0000000008b1', jsonb_build_array(pg_temp.row(1, '"7"')))->>'code', 'INVALID_INPUT', '문자열 분: INVALID_INPUT');
SELECT is(pg_temp.put('00000000-0000-4000-a000-0000000008b1', '[{"venue_id": "nope", "minutes": 5}]')->>'code', 'INVALID_INPUT', '장소 id 형식: INVALID_INPUT');
SELECT is(pg_temp.put('00000000-0000-4000-a000-0000000008b1', '[{"minutes": 5}]')->>'code', 'INVALID_INPUT', '장소 id 없음: INVALID_INPUT');
SELECT is(pg_temp.put('00000000-0000-4000-a000-0000000008b1', '[5]')->>'code', 'INVALID_INPUT', '객체가 아님: INVALID_INPUT');
SELECT is(pg_temp.put('00000000-0000-4000-a000-0000000008b1', jsonb_build_array(pg_temp.row(1, '5'), pg_temp.row(1, '6')))->>'code',
          'INVALID_INPUT', '같은 장소 두 번: INVALID_INPUT');
SELECT is(pg_temp.put('00000000-0000-4000-a000-0000000008b1',
            (SELECT jsonb_agg(pg_temp.row(1, '5')) FROM generate_series(1, 501)))->>'code', 'INVALID_INPUT', '501개: INVALID_INPUT');
SELECT is(pg_temp.put('00000000-0000-4000-a000-0000000008b1',
            jsonb_build_array(pg_temp.row(1, '5'), jsonb_build_object('venue_id', gen_random_uuid(), 'minutes', 5)))->>'code',
          'VENUE_NOT_FOUND', '없는 장소: VENUE_NOT_FOUND');
SELECT results_eq('SELECT * FROM pg_temp.walk()', $$VALUES ('1', 5), ('2', 10), ('3', 15)$$, '실패하면 아무것도 바꾸지 않는다');

-- ---------------------------------------------------------------------
-- 3. 교체: 1 그대로, 2 바꿈, 3 지움(파일에 없음), 4 추가
-- ---------------------------------------------------------------------
SELECT is(pg_temp.put('00000000-0000-4000-a000-0000000008b1',
            jsonb_build_array(pg_temp.row(1, '5'), pg_temp.row(2, '12'), pg_temp.row(4, '60'))),
          '{"ok": true, "added": 1, "updated": 1, "removed": 1, "unchanged": 1, "total": 3}'::JSONB, '교체 결과 건수');
SELECT results_eq('SELECT * FROM pg_temp.walk()', $$VALUES ('1', 5), ('2', 12), ('4', 60)$$, '숙소 A가 파일 내용이 됨');
SELECT results_eq($$SELECT * FROM pg_temp.walk('00000000-0000-4000-8000-0000000081a2')$$, $$VALUES ('1', 7)$$, '다른 숙소는 그대로');

SELECT is(pg_temp.put('00000000-0000-4000-a000-0000000008b1', jsonb_build_array(pg_temp.row(1, '5'), pg_temp.row(2, '12'), pg_temp.row(4, '60'))),
          '{"ok": true, "added": 0, "updated": 0, "removed": 0, "unchanged": 3, "total": 3}'::JSONB, '같은 파일을 다시 올리면 바뀌는 것 없음');
-- 같은 트랜잭션에서 두 번 불러도 된다(위 호출과 함께)
SELECT is(pg_temp.put('00000000-0000-4000-a000-0000000008b1', '[]'),
          '{"ok": true, "added": 0, "updated": 0, "removed": 3, "unchanged": 0, "total": 0}'::JSONB, '빈 목록은 모두 지움');
SELECT is((SELECT COUNT(*)::INT FROM venue_walk_times WHERE hotel_id = '00000000-0000-4000-8000-0000000081a1'), 0, '숙소 A 도보 시간 없음');

-- 숨긴 장소도 받는다(피드는 장소 쪽에서 거른다)
UPDATE venues SET active = false WHERE id = '00000000-0000-4000-8000-0000000081b3';
SELECT is(pg_temp.put('00000000-0000-4000-a000-0000000008b1', jsonb_build_array(pg_temp.row(3, '1')))->>'added', '1', '숨긴 장소도 저장, 1분 허용');

-- ---------------------------------------------------------------------
-- 4. 권한
-- ---------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-a000-0000000008b1", "role": "authenticated"}', true);
SELECT throws_ok($$SELECT admin_replace_walk_times('00000000-0000-4000-8000-0000000081a1', auth.uid(), '[]')$$,
                 '42501', NULL, '로그인 사용자(운영자 포함)는 직접 실행할 수 없다');
SELECT throws_ok($$DELETE FROM venue_walk_times$$, '42501', NULL, '클라이언트는 도보 시간을 지울 수 없다');
RESET ROLE;
SET LOCAL ROLE anon;
SELECT throws_ok($$SELECT admin_replace_walk_times('00000000-0000-4000-8000-0000000081a1', NULL, '[]')$$, '42501', NULL, 'anon 실행 불가');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
