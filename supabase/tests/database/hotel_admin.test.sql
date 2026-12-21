-- JT-809 숙소 등록·로비 코드 관리(admin_save_hotel, admin_rotate_hotel_code) 검증 (pgTAP). 끝에 롤백한다.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;

SELECT no_plan();

-- h1: 운영자, h2: 회수된 운영자, h3: 일반 사용자
INSERT INTO auth.users (id, aud, role, email)
SELECT ('00000000-0000-4000-a000-0000000008a' || n)::UUID, 'authenticated', 'authenticated', 'h' || n || '@test.local'
  FROM generate_series(1, 3) n;
INSERT INTO operators (user_id) VALUES ('00000000-0000-4000-a000-0000000008a1');
INSERT INTO operators (user_id, revoked_at) VALUES ('00000000-0000-4000-a000-0000000008a2', NOW());

CREATE TEMP TABLE ids (k TEXT PRIMARY KEY, v UUID, c TEXT);
GRANT SELECT ON ids TO authenticated;

CREATE FUNCTION pg_temp.save(p_operator UUID, p_name TEXT, p_area TEXT, p_lat DOUBLE PRECISION, p_active BOOLEAN, p_id UUID DEFAULT NULL)
RETURNS JSONB LANGUAGE sql AS $$
  SELECT admin_save_hotel(p_operator, p_name, p_area, '  Seoul Mapo-gu  ', p_lat, 126.92, p_active, p_id)
$$;

-- ---------------------------------------------------------------------
-- 1. 숙소 만들기
-- ---------------------------------------------------------------------
SELECT is(pg_temp.save('00000000-0000-4000-a000-0000000008a3', 'Test Hotel', 'hongdae', 37.55, true)->>'code', 'NOT_OPERATOR', '일반 사용자: NOT_OPERATOR');
SELECT is(pg_temp.save('00000000-0000-4000-a000-0000000008a2', 'Test Hotel', 'hongdae', 37.55, true)->>'code', 'NOT_OPERATOR', '회수된 운영자: NOT_OPERATOR');
SELECT is(pg_temp.save(NULL, 'Test Hotel', 'hongdae', 37.55, true)->>'code', 'NOT_OPERATOR', '운영자 없음: NOT_OPERATOR');

SELECT is(pg_temp.save('00000000-0000-4000-a000-0000000008a1', '   ', 'hongdae', 37.55, true)->>'code', 'INVALID_INPUT', '빈 이름: INVALID_INPUT');
SELECT is(pg_temp.save('00000000-0000-4000-a000-0000000008a1', repeat('a', 101), 'hongdae', 37.55, true)->>'code', 'INVALID_INPUT', '101자 이름: INVALID_INPUT');
SELECT is(pg_temp.save('00000000-0000-4000-a000-0000000008a1', 'Test Hotel', 'nowhere', 37.55, true)->>'code', 'INVALID_INPUT', '모르는 지역: INVALID_INPUT');
SELECT is(pg_temp.save('00000000-0000-4000-a000-0000000008a1', 'Test Hotel', 'hongdae', 91, true)->>'code', 'INVALID_INPUT', '위도 범위 밖: INVALID_INPUT');
SELECT is(admin_save_hotel('00000000-0000-4000-a000-0000000008a1', 'Test Hotel', 'hongdae', ' ', 37.5, 126.9, true)->>'code',
          'INVALID_INPUT', '빈 주소: INVALID_INPUT');
SELECT is(admin_save_hotel('00000000-0000-4000-a000-0000000008a1', 'Test Hotel', 'hongdae', 'x', 37.5, 181, true)->>'code',
          'INVALID_INPUT', '경도 범위 밖: INVALID_INPUT');
SELECT is(admin_save_hotel('00000000-0000-4000-a000-0000000008a1', 'Test Hotel', 'hongdae', 'x', 37.5, 126.9, NULL)->>'code',
          'INVALID_INPUT', '표시 여부 없음: INVALID_INPUT');

INSERT INTO ids (k, v) SELECT 'hotel', (pg_temp.save('00000000-0000-4000-a000-0000000008a1', '  Test Hotel ', 'hongdae', 37.55, true)->>'hotel_id')::UUID;
SELECT isnt((SELECT v FROM ids WHERE k = 'hotel'), NULL, '만들기 성공: hotel_id');
SELECT results_eq(
  $$SELECT name, area_code, address, active FROM hotels WHERE id = (SELECT v FROM ids WHERE k = 'hotel')$$,
  $$VALUES ('Test Hotel'::TEXT, 'hongdae'::TEXT, 'Seoul Mapo-gu'::TEXT, true)$$,
  '만든 숙소: 공백 제거, 표시');
SELECT ok((SELECT qr_code ~ '^h-[A-Za-z0-9_-]{16}$' FROM hotels WHERE id = (SELECT v FROM ids WHERE k = 'hotel')),
          '로비 코드: h- + base64url 16자(앱의 hotelCodeSchema 형식)');
UPDATE ids SET c = (SELECT qr_code FROM hotels WHERE id = v) WHERE k = 'hotel';
INSERT INTO ids (k, v) SELECT 'hotel2', (pg_temp.save('00000000-0000-4000-a000-0000000008a1', 'Second Hotel', 'hongdae', 37.55, true)->>'hotel_id')::UUID;
UPDATE ids SET c = (SELECT qr_code FROM hotels WHERE id = v) WHERE k = 'hotel2';
SELECT isnt((SELECT c FROM ids WHERE k = 'hotel2'), (SELECT c FROM ids WHERE k = 'hotel'), '숙소마다 다른 로비 코드');

-- ---------------------------------------------------------------------
-- 2. 숙소 고치기·숨기기
-- ---------------------------------------------------------------------
SELECT is(pg_temp.save('00000000-0000-4000-a000-0000000008a1', 'Renamed', 'hongdae', 37.55, true, gen_random_uuid())->>'code', 'HOTEL_NOT_FOUND', '없는 숙소: HOTEL_NOT_FOUND');

-- 이 숙소를 현재 숙소로 둔 사용자 1명
UPDATE users SET current_hotel_id = (SELECT v FROM ids WHERE k = 'hotel') WHERE id = '00000000-0000-4000-a000-0000000008a3';
SELECT is(pg_temp.save('00000000-0000-4000-a000-0000000008a1', 'Renamed Hotel', 'jongno_euljiro', 37.57, false, (SELECT v FROM ids WHERE k = 'hotel')),
          jsonb_build_object('ok', true, 'hotel_id', (SELECT v FROM ids WHERE k = 'hotel'), 'created', false, 'guests', 1),
          '숨기기: 현재 숙소로 둔 사용자 수를 돌려준다');
SELECT results_eq(
  $$SELECT name, area_code, latitude, active, qr_code FROM hotels WHERE id = (SELECT v FROM ids WHERE k = 'hotel')$$,
  $$SELECT 'Renamed Hotel'::TEXT, 'jongno_euljiro'::TEXT, 37.57::DOUBLE PRECISION, false, (SELECT c FROM ids WHERE k = 'hotel')$$,
  '고친 숙소: 값이 바뀌고 로비 코드는 그대로');
SELECT is((SELECT current_hotel_id FROM users WHERE id = '00000000-0000-4000-a000-0000000008a3'), (SELECT v FROM ids WHERE k = 'hotel'),
          '숨겨도 사용자의 current_hotel_id는 그대로');

-- 숨긴 숙소는 클라이언트(RLS read_all: active만)에 보이지 않아 로비 코드 진입이 멈춘다
SELECT set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-a000-0000000008a3', 'role', 'authenticated')::TEXT, TRUE);
SET LOCAL ROLE authenticated;
SELECT is_empty(format('SELECT id FROM hotels WHERE qr_code = %L', (SELECT c FROM ids WHERE k = 'hotel')), '숨긴 숙소는 로비 코드로 찾을 수 없다');
SELECT isnt_empty(format('SELECT id FROM hotels WHERE id = %L', (SELECT v FROM ids WHERE k = 'hotel2')), '표시 중인 숙소는 보인다');
RESET ROLE;

-- ---------------------------------------------------------------------
-- 3. 로비 코드 재발급
-- ---------------------------------------------------------------------
SELECT is(admin_rotate_hotel_code((SELECT v FROM ids WHERE k = 'hotel'), '00000000-0000-4000-a000-0000000008a3')->>'code', 'NOT_OPERATOR', '재발급: 일반 사용자 NOT_OPERATOR');
SELECT is(admin_rotate_hotel_code(NULL, '00000000-0000-4000-a000-0000000008a1')->>'code', 'INVALID_INPUT', '재발급: id 없음 INVALID_INPUT');
SELECT is(admin_rotate_hotel_code(gen_random_uuid(), '00000000-0000-4000-a000-0000000008a1')->>'code', 'HOTEL_NOT_FOUND', '재발급: 없는 숙소 HOTEL_NOT_FOUND');
SELECT is(admin_rotate_hotel_code((SELECT v FROM ids WHERE k = 'hotel'), '00000000-0000-4000-a000-0000000008a1'), '{"ok": true}'::JSONB, '재발급 성공');
SELECT ok((SELECT qr_code ~ '^h-[A-Za-z0-9_-]{16}$' AND qr_code <> (SELECT c FROM ids WHERE k = 'hotel') FROM hotels WHERE id = (SELECT v FROM ids WHERE k = 'hotel')),
          '재발급하면 새 코드로 바뀐다');
SELECT is((SELECT current_hotel_id FROM users WHERE id = '00000000-0000-4000-a000-0000000008a3'), (SELECT v FROM ids WHERE k = 'hotel'),
          '재발급해도 이미 찍은 사용자의 숙소는 그대로');
SELECT is((SELECT qr_code FROM hotels WHERE id = (SELECT v FROM ids WHERE k = 'hotel2')), (SELECT c FROM ids WHERE k = 'hotel2'), '다른 숙소의 코드는 그대로');

-- ---------------------------------------------------------------------
-- 4. 클라이언트는 쓸 수 없다(직접 쓰기·함수 호출 모두)
-- ---------------------------------------------------------------------
SELECT set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-a000-0000000008a1', 'role', 'authenticated')::TEXT, TRUE);
SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT admin_rotate_hotel_code(gen_random_uuid(), auth.uid())$$, '42501', NULL, '운영자 계정이라도 클라이언트로는 호출 불가');
SELECT throws_ok($$SELECT new_hotel_code()$$, '42501', NULL, '클라이언트는 코드 생성 함수를 부를 수 없다');
SELECT throws_ok($$UPDATE hotels SET qr_code = 'mine' WHERE id IS NOT NULL$$, '42501', NULL, '클라이언트 hotels 직접 수정 불가');
SELECT throws_ok($$INSERT INTO hotels (name, area_code, address, latitude, longitude, qr_code) VALUES ('x', 'hongdae', 'x', 37.5, 126.9, 'x')$$,
                 '42501', NULL, '클라이언트 hotels 직접 추가 불가');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
