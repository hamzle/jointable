-- JT-313 장소 직접 입력 모임(D-21 ③, D-21c·d) 검증 (pgTAP). 시드에 의존하지 않는다. 끝에 롤백한다.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
\ir ../helpers/seed-fixture.psql

SELECT no_plan();

CREATE SCHEMA tests;
GRANT USAGE ON SCHEMA tests TO authenticated;

CREATE FUNCTION tests.mk_user(p_id UUID, p_gender TEXT) RETURNS VOID
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO auth.users (id, aud, role, email) VALUES (p_id, 'authenticated', 'authenticated', p_id || '@test.local');
  UPDATE public.users
     SET nationality = 'KR', age_group = '30s', gender = p_gender, languages = '{ko,en}',
         adult_confirmed_at = NOW(), terms_accepted_at = NOW(), privacy_accepted_at = NOW(), legal_version = legal_version(), is_onboarded = TRUE
   WHERE id = p_id;
END $$;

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

CREATE FUNCTION tests.at(p_days INT, p_hour INT) RETURNS TIMESTAMPTZ
LANGUAGE sql AS $$
  SELECT ((date_trunc('day', NOW() AT TIME ZONE 'Asia/Seoul') + make_interval(days => p_days, hours => p_hour))
          AT TIME ZONE 'Asia/Seoul');
$$;

CREATE FUNCTION tests.free(p_category TEXT, p_name TEXT, p_address TEXT, p_start TIMESTAMPTZ,
                           p_women_only BOOLEAN DEFAULT FALSE, p_area TEXT DEFAULT 'hongdae') RETURNS JSONB
LANGUAGE sql AS $$
  SELECT create_free_venue_slot(p_category, p_name, p_address, p_area, 'free table', NULL, p_start, 90, 4, 6,
                                p_women_only, FALSE, 'EN', NULL, '{}', TRUE);
$$;

GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA tests TO authenticated;

-- e01 호스트(미인증 SNS)  e02 여성 보는 사람  e03 남성 보는 사람  e04 SNS 없음
SELECT tests.mk_user('00000000-0000-4000-a000-000000000e01', 'female');
SELECT tests.mk_user('00000000-0000-4000-a000-000000000e02', 'female');
SELECT tests.mk_user('00000000-0000-4000-a000-000000000e03', 'male');
SELECT tests.mk_user('00000000-0000-4000-a000-000000000e04', 'male');
INSERT INTO social_links (user_id, platform, handle) VALUES ('00000000-0000-4000-a000-000000000e01', 'instagram', 'e01_host');

-- 1. 권한·카테고리 값
SELECT ok(NOT has_table_privilege('authenticated', 'user_added_places', 'SELECT'), '주소 표는 클라이언트가 읽지 못한다');
SELECT ok(NOT has_table_privilege('anon', 'user_added_places', 'SELECT'), '비로그인도 읽지 못한다');
SELECT ok(NOT has_function_privilege('anon', 'create_free_venue_slot(text,text,text,text,text,text,timestamptz,integer,integer,integer,boolean,boolean,text,text,jsonb,boolean)', 'EXECUTE'),
          '비로그인은 직접 입력 개설을 실행하지 못한다');
SELECT ok(NOT has_function_privilege('anon', 'get_slot_place_address(uuid)', 'EXECUTE'), '비로그인은 주소를 열지 못한다');
SELECT set_eq($$SELECT code FROM activity_categories WHERE allow_free_venue$$, ARRAY['dining_meal','dining_drink'],
              '직접 입력 허용 카테고리는 식사·주점(D-21d)');

-- 2. 검사
SELECT tests.login('00000000-0000-4000-a000-000000000e04');
SELECT is(tests.free('dining_meal', 'Home Kitchen', 'Seoul Mapo-gu 9', tests.at(2, 12))->>'code', 'HOST_VERIFICATION_REQUIRED',
          'SNS도 본인 인증도 없으면 호스트가 될 수 없다');
SELECT tests.logout();
SELECT is((SELECT count(*) FROM venues WHERE source = 'user_added')::INT, 0, '실패하면 만든 장소 행을 지운다');

SELECT tests.login('00000000-0000-4000-a000-000000000e01');
SELECT is(tests.free('dining_meal', '  ', 'Seoul Mapo-gu 9', tests.at(2, 12))->>'code', 'INVALID_INPUT', '장소 이름이 비면 거절');
SELECT is(tests.free('dining_meal', 'Home Kitchen', repeat('a', 201), tests.at(2, 12))->>'code', 'INVALID_INPUT', '주소가 200자를 넘으면 거절');
SELECT is(tests.free('dining_meal', 'Home Kitchen', 'Seoul Mapo-gu 9', tests.at(2, 12), FALSE, 'nowhere')->>'code', 'INVALID_INPUT', '없는 지역은 거절');
SELECT is(tests.free('dining_meal', 'Home Kitchen', 'Seoul Mapo-gu 9', NOW() + INTERVAL '2 hours')->>'code', 'START_TOO_SOON',
          '시간 규칙은 제휴 값(최소 3시간, D-21c)');
SELECT is(tests.free('dining_meal', 'Home Kitchen', 'Seoul Mapo-gu 9', NOW() + INTERVAL '4 days')->>'code', 'START_TOO_FAR',
          '최대 72시간 앞(제휴 값)');
SELECT tests.logout();
UPDATE activity_categories SET allow_free_venue = FALSE WHERE code = 'dining_drink';
SELECT tests.login('00000000-0000-4000-a000-000000000e01');
SELECT is(tests.free('dining_drink', 'Home Bar', 'Seoul Mapo-gu 9', tests.at(2, 19))->>'code', 'FREE_VENUE_NOT_ALLOWED',
          '허용되지 않은 카테고리는 거절');
SELECT tests.logout();
UPDATE activity_categories SET allow_free_venue = TRUE WHERE code = 'dining_drink';
SELECT is((SELECT count(*) FROM venues WHERE source = 'user_added')::INT, 0, '거절된 시도는 장소 행을 남기지 않는다');

-- 3. 개설
SELECT tests.login('00000000-0000-4000-a000-000000000e01');
CREATE TEMP TABLE t_slot AS
  SELECT (tests.free('dining_meal', ' Home Kitchen ', ' Seoul Mapo-gu 9 ', tests.at(2, 12))->>'slot_id')::UUID AS id;
SELECT tests.logout();
GRANT SELECT ON t_slot TO authenticated;
SELECT ok((SELECT id FROM t_slot) IS NOT NULL, '허용 카테고리에서 장소 이름·주소로 연다');
SELECT ok((SELECT s.checkin_method = 'host_code' AND s.venue_source = 'user_added' AND s.approval_id IS NULL
               AND s.confirm_deadline = s.start_time - INTERVAL '1 hour'
             FROM slots s WHERE s.id = (SELECT id FROM t_slot)),
          'host_code, 승인 없음, 확정 마감은 제휴 값(1시간 전)');
SELECT ok((SELECT v.source = 'user_added' AND v.owner_user_id = '00000000-0000-4000-a000-000000000e01' AND v.address = ''
               AND v.name_ko = 'Home Kitchen' AND v.latitude IS NULL AND v.max_concurrent_slots = 1 AND NOT v.is_partner
             FROM slots s JOIN venues v ON v.id = s.venue_id WHERE s.id = (SELECT id FROM t_slot)),
          '모임마다 장소 행: 입력한 호스트, 좌표 없음, 공개 주소 칸은 비움, 동시 1개');
SELECT is((SELECT p.address FROM slots s JOIN user_added_places p ON p.venue_id = s.venue_id WHERE s.id = (SELECT id FROM t_slot)),
          'Seoul Mapo-gu 9', '주소는 따로 저장한다(앞뒤 공백 제거)');
SELECT is((SELECT count(*) FROM venue_benefits vb JOIN slots s ON s.venue_id = vb.venue_id WHERE s.id = (SELECT id FROM t_slot))::INT, 0,
          '직접 입력 장소에는 혜택이 없다');

-- 4. 장소 행은 그 모임에만 쓴다
SELECT tests.login('00000000-0000-4000-a000-000000000e01');
SELECT is(create_slot('dining_meal', (SELECT venue_id FROM slots WHERE id = (SELECT id FROM t_slot)), 'again', NULL,
                      tests.at(3, 12), 90, 4, 6, FALSE, FALSE, 'EN', NULL, '{}', TRUE)->>'code', 'VENUE_INVALID',
          '같은 직접 입력 장소로 다시 열 수 없다');
SELECT tests.logout();
INSERT INTO social_links (user_id, platform, handle) VALUES ('00000000-0000-4000-a000-000000000e02', 'instagram', 'e02_other')
  ON CONFLICT DO NOTHING;
SELECT tests.login('00000000-0000-4000-a000-000000000e02');
SELECT is(create_slot('dining_meal', (SELECT venue_id FROM slots WHERE id = (SELECT id FROM t_slot)), 'borrow', NULL,
                      tests.at(3, 12), 90, 4, 6, FALSE, FALSE, 'EN', NULL, '{}', TRUE)->>'code', 'VENUE_INVALID',
          '다른 호스트는 남이 입력한 장소로 열 수 없다');

-- 5. 주소 공개: 로그인 사용자만
SELECT is(get_slot_place_address((SELECT id FROM t_slot)), 'Seoul Mapo-gu 9', '로그인 사용자는 합류 전에도 주소를 본다');
SELECT is((SELECT address FROM venues WHERE id = (SELECT venue_id FROM slots WHERE id = (SELECT id FROM t_slot))), '',
          '장소 표에는 주소가 없다');
SELECT tests.logout();
SELECT tests.login('00000000-0000-4000-a000-000000000e01');
SELECT is(get_slot_place_address((SELECT id FROM t_slot)), 'Seoul Mapo-gu 9', '호스트도 본다');
SELECT tests.logout();
SELECT tests.login('00000000-0000-4000-a000-000000000e03');
INSERT INTO blocks (blocker_id, blocked_id) VALUES ('00000000-0000-4000-a000-000000000e03', '00000000-0000-4000-a000-000000000e01');
SELECT is(get_slot_place_address((SELECT id FROM t_slot)), NULL, '차단 관계에는 보이지 않는다');
SELECT tests.logout();
SELECT is(get_slot_place_address((SELECT id FROM t_slot)), NULL, '로그인하지 않으면 NULL');

-- 6. Women Only 모임의 주소는 비참가 비여성에게 보이지 않는다
SELECT tests.login('00000000-0000-4000-a000-000000000e01');
CREATE TEMP TABLE t_wo AS
  SELECT (tests.free('dining_drink', 'Rooftop', 'Seoul Mapo-gu 10', tests.at(2, 19), TRUE)->>'slot_id')::UUID AS id;
SELECT tests.logout();
GRANT SELECT ON t_wo TO authenticated;
SELECT tests.login('00000000-0000-4000-a000-000000000e04');
SELECT is(get_slot_place_address((SELECT id FROM t_wo)), NULL, 'Women Only: 비참가 남성에게 안 보인다');
SELECT tests.logout();
SELECT tests.login('00000000-0000-4000-a000-000000000e02');
SELECT is(get_slot_place_address((SELECT id FROM t_wo)), 'Seoul Mapo-gu 10', 'Women Only: 여성은 본다(주점도 허용, D-21d)');
SELECT tests.logout();

-- 7. 다른 장소에는 주소 함수가 NULL, 점포 장소는 계정당 하나 그대로
SELECT tests.login('00000000-0000-4000-a000-000000000e02');
SELECT is(get_slot_place_address(gen_random_uuid()), NULL, '없는 모임은 NULL');
SELECT is((save_store_host('Mapo Kitchen', 'restaurant', 'hongdae', 'Seoul Mapo-gu 1', 'https://map.naver.com/p/1'))->>'ok', 'true',
          '직접 입력 장소가 있어도 점포 전환은 그대로 된다');
SELECT tests.logout();
SELECT tests.login('00000000-0000-4000-a000-000000000e01');
SELECT is((save_store_host('Host Kitchen', 'restaurant', 'hongdae', 'Seoul Mapo-gu 2', 'https://map.naver.com/p/2'))->>'ok', 'true',
          '직접 입력 장소를 가진 호스트도 점포 장소를 새로 만든다');
SELECT tests.logout();
SELECT is((SELECT count(*) FROM venues WHERE owner_user_id = '00000000-0000-4000-a000-000000000e01' AND source = 'store')::INT, 1,
          '점포 장소는 하나');
SELECT is((SELECT count(*) FROM venues WHERE owner_user_id = '00000000-0000-4000-a000-000000000e01' AND source = 'user_added')::INT, 2,
          '직접 입력 장소는 그대로 두 개');
SELECT throws_ok($$INSERT INTO venues (venue_type, source, verification_status, name_ko, area_code, address, owner_user_id)
                  VALUES ('restaurant', 'user_added', 'approved', 'x', 'hongdae', 'leak', '00000000-0000-4000-a000-000000000e01')$$,
                 '23514', NULL, '직접 입력 장소의 공개 주소 칸은 비워야 한다');

SELECT * FROM finish();
ROLLBACK;
