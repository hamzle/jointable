-- JT-312a 점포 호스트(D-21 ②, D-21a·b·f·g·h) 검증 (pgTAP). 시드에 의존하지 않는다. 끝에 롤백한다.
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

CREATE FUNCTION tests.save(p_url TEXT, p_type TEXT DEFAULT 'restaurant') RETURNS JSONB
LANGUAGE sql AS $$
  SELECT save_store_host('Mapo Kitchen', p_type, 'hongdae', 'Seoul Mapo-gu 1', p_url);
$$;

CREATE FUNCTION tests.open(p_venue UUID, p_hour INT DEFAULT 12) RETURNS JSONB
LANGUAGE sql AS $$
  SELECT create_slot('dining_meal', p_venue, 'store table', NULL, tests.at(2, p_hour), 90, 4, 6,
                     FALSE, FALSE, 'EN', NULL, '{}', TRUE);
$$;

GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA tests TO authenticated;

-- 1. 주소 검사
SELECT is(store_url_kind('https://map.naver.com/p/entry/place/123'), 'naver_map', '네이버 지도');
SELECT is(store_url_kind('https://place.map.kakao.com/123'), 'kakao_map', '카카오맵');
SELECT is(store_url_kind('https://www.google.com/maps/place/x'), 'google_maps', '구글 지도');
SELECT is(store_url_kind('https://maps.google.com/?q=x'), 'google_maps', '구글 지도(maps 호스트)');
SELECT is(store_url_kind('https://Mapo-Kitchen.co.kr/about'), 'website', 'https 홈페이지');
SELECT is(store_url_kind('http://mapo-kitchen.co.kr'), NULL, 'http는 거절');
SELECT is(store_url_kind('https://maps.app.goo.gl/abc'), NULL, '구글 지도 단축 URL 거절');
SELECT is(store_url_kind('https://naver.me/abc'), NULL, '네이버 단축 URL 거절');
SELECT is(store_url_kind('https://bit.ly/abc'), NULL, '단축 URL 거절');
SELECT is(store_url_kind('https://user@example.com'), NULL, '사용자 정보 거절');
SELECT is(store_url_kind('https://example.com:8443/'), NULL, '포트 거절');
SELECT is(store_url_kind('https://127.0.0.1/'), NULL, 'IP 거절');
SELECT is(store_url_kind('https://localhost/'), NULL, '점 없는 호스트 거절');
SELECT is(store_url_kind('https://www.google.com/search?q=x'), NULL, '구글 지도가 아닌 구글 주소 거절');
SELECT is(store_url_kind('https://exa mple.com'), NULL, '공백 거절');
SELECT is(store_url_kind('javascript:alert(1)'), NULL, 'https가 아닌 스킴 거절');

-- s1 점포(SNS 없음)  s2 다른 점포  g 게스트(남)  o 참가 안 한 사람  w 참가 안 한 여성
SELECT tests.mk_user('00000000-0000-4000-a000-000000000c01', 'female');
SELECT tests.mk_user('00000000-0000-4000-a000-000000000c02', 'male');
SELECT tests.mk_user('00000000-0000-4000-a000-000000000c03', 'male');
SELECT tests.mk_user('00000000-0000-4000-a000-000000000c04', 'male');

-- 2. 전환
SELECT tests.login('00000000-0000-4000-a000-000000000c01');
SELECT is(tests.save('http://mapo.example.com')->>'code', 'INVALID_STORE_URL', '허용되지 않는 주소는 저장되지 않는다');
SELECT is(tests.save('https://naver.me/x')->>'code', 'INVALID_STORE_URL', '단축 URL은 저장되지 않는다');
SELECT is(tests.save('https://mapo.example.com', 'palace')->>'code', 'INVALID_INPUT', '점포 유형이 아니면 거절');
SELECT is((SELECT count(*)::INT FROM store_hosts), 0, '거절되면 아무것도 저장되지 않는다');
SELECT is((tests.open('00000000-0000-4000-8000-000000000201'))->>'code', 'HOST_VERIFICATION_REQUIRED',
          '전환 전, SNS·본인 인증이 없으면 열 수 없다');

CREATE TEMP TABLE t_store AS SELECT (tests.save('https://MAP.naver.com/p/1')->>'venue_id')::UUID AS id;
GRANT SELECT ON t_store TO authenticated;
SELECT isnt((SELECT id FROM t_store), NULL, '허용 주소로 전환하면 점포 장소가 생긴다');
SELECT is((SELECT store_url FROM store_hosts), 'https://map.naver.com/p/1', '호스트 부분은 소문자로 저장');
SELECT is((SELECT count(*)::INT FROM store_hosts), 1, '본인 점포 행만 보인다');
SELECT tests.logout();
SELECT ok((SELECT source = 'store' AND owner_user_id = '00000000-0000-4000-a000-000000000c01' AND latitude IS NULL
                  AND max_concurrent_slots = 1 AND active FROM venues WHERE id = (SELECT id FROM t_store)),
          '점포 장소: source=store, 소유자, 좌표 없음, 동시 1개');

-- 다시 저장하면 같은 장소를 고친다
SELECT tests.login('00000000-0000-4000-a000-000000000c01');
SELECT is((tests.save('https://mapo.example.com', 'hotel')->>'venue_id')::UUID, (SELECT id FROM t_store), '다시 저장해도 같은 장소');
SELECT is((SELECT url_kind FROM store_hosts), 'website', '주소 종류가 갱신된다');

-- 3. 자기 점포에서 개설: host_code, 승인 불필요, 제휴 시간 규칙
CREATE TEMP TABLE t_slot AS SELECT (tests.open((SELECT id FROM t_store))->>'slot_id')::UUID AS id;
GRANT SELECT ON t_slot TO authenticated;
SELECT isnt((SELECT id FROM t_slot), NULL, '점포 계정은 SNS 없이 자기 점포에서 연다');
SELECT tests.logout();
SELECT ok((SELECT checkin_method = 'host_code' AND venue_source = 'store' AND approval_id IS NULL
                  AND confirm_deadline = start_time - INTERVAL '1 hour'
             FROM slots WHERE id = (SELECT id FROM t_slot)),
          '점포 모임: host_code, 승인 없음, 확정 마감은 제휴 값(1시간 전)');
SELECT tests.login('00000000-0000-4000-a000-000000000c01');
SELECT is(tests.open((SELECT id FROM t_store), 12)->>'code', 'VENUE_BUSY', '점포 장소는 같은 시간에 모임 하나만');

-- 점포 계정은 SNS가 없어도 호스트 자격이 있어 다른 장소에서도 연다(D-21h)
SELECT ok((tests.open('00000000-0000-4000-8000-000000000201', 17)->>'ok')::BOOLEAN, '점포 계정은 제휴 장소에서도 연다');

-- 4. 다른 사람은 그 점포에서 못 연다
SELECT tests.logout();
INSERT INTO social_links (user_id, platform, handle) VALUES ('00000000-0000-4000-a000-000000000c02', 'instagram', 'other');
SELECT tests.login('00000000-0000-4000-a000-000000000c02');
SELECT is(tests.open((SELECT id FROM t_store), 15)->>'code', 'VENUE_INVALID', '남의 점포에서는 열 수 없다');

-- 5. 점포 주소 열람
SELECT tests.logout();
SELECT is_empty($$SELECT * FROM get_slot_host_store((SELECT id FROM t_slot))$$, '비로그인은 점포 주소를 못 본다');
SELECT tests.login('00000000-0000-4000-a000-000000000c03');
SELECT results_eq($$SELECT out_name, out_url, out_kind FROM get_slot_host_store((SELECT id FROM t_slot))$$,
                  $$VALUES ('Mapo Kitchen'::TEXT, 'https://mapo.example.com'::TEXT, 'website'::TEXT)$$,
                  '합류 전 로그인 사용자는 점포 이름·주소를 본다');
SELECT tests.login('00000000-0000-4000-a000-000000000c01');
SELECT is_empty($$SELECT * FROM get_slot_host_store((SELECT id FROM t_slot))$$, '호스트 본인에게는 돌려주지 않는다');
SELECT tests.logout();
UPDATE slots SET women_only = TRUE WHERE id = (SELECT id FROM t_slot);
SELECT tests.login('00000000-0000-4000-a000-000000000c03');
SELECT is_empty($$SELECT * FROM get_slot_host_store((SELECT id FROM t_slot))$$, '여성 전용 모임은 비참가 남성에게 비공개');
SELECT tests.logout();
UPDATE slots SET women_only = FALSE WHERE id = (SELECT id FROM t_slot);
INSERT INTO blocks (blocker_id, blocked_id) VALUES ('00000000-0000-4000-a000-000000000c01', '00000000-0000-4000-a000-000000000c04');
SELECT tests.login('00000000-0000-4000-a000-000000000c04');
SELECT is_empty($$SELECT * FROM get_slot_host_store((SELECT id FROM t_slot))$$, '차단 관계면 비공개');

-- 6. 해제: 열린 모임이 있으면 거절, 없으면 장소를 닫는다
SELECT tests.login('00000000-0000-4000-a000-000000000c03');
SELECT is(remove_store_host()->>'code', 'NOT_STORE_HOST', '점포가 아니면 해제할 것이 없다');
SELECT tests.login('00000000-0000-4000-a000-000000000c01');
SELECT is(remove_store_host()->>'code', 'STORE_HAS_TABLES', '열린 점포 모임이 있으면 해제할 수 없다');
SELECT tests.logout();
UPDATE slots SET status = 'cancelled' WHERE id = (SELECT id FROM t_slot);
SELECT tests.login('00000000-0000-4000-a000-000000000c01');
SELECT ok((remove_store_host()->>'ok')::BOOLEAN, '모임이 없으면 해제된다');
SELECT is((SELECT count(*)::INT FROM store_hosts), 0, '점포 행이 지워진다');
SELECT is(tests.open((SELECT id FROM t_store), 19)->>'code', 'HOST_VERIFICATION_REQUIRED', '해제하면 SNS 없는 계정은 호스트 자격도 없어진다');
SELECT tests.logout();
SELECT ok(NOT (SELECT active FROM venues WHERE id = (SELECT id FROM t_store)), '점포 장소는 닫힌다');

-- 다시 전환하면 같은 장소가 다시 열린다
SELECT tests.login('00000000-0000-4000-a000-000000000c01');
SELECT is((tests.save('https://map.kakao.com/?q=x')->>'venue_id')::UUID, (SELECT id FROM t_store), '다시 전환하면 같은 장소');
SELECT tests.logout();
SELECT ok((SELECT active FROM venues WHERE id = (SELECT id FROM t_store)), '장소가 다시 열린다');

-- 7. 호텔·게스트하우스 점포는 카테고리 허용 유형으로 연다(D-21g)
SELECT ok((SELECT 'hotel' = ANY (allowed_venue_types) AND 'guesthouse' = ANY (allowed_venue_types)
             FROM activity_categories WHERE code = 'dining_meal'), '식사 카테고리는 호텔·게스트하우스를 허용');

-- 8. 탈퇴하면 점포가 닫힌다
UPDATE users SET deleted_at = NOW() WHERE id = '00000000-0000-4000-a000-000000000c01';
SELECT is((SELECT count(*)::INT FROM store_hosts WHERE user_id = '00000000-0000-4000-a000-000000000c01'), 0, '탈퇴하면 점포 행이 지워진다');
SELECT ok(NOT (SELECT active FROM venues WHERE id = (SELECT id FROM t_store)), '탈퇴하면 점포 장소가 닫힌다');

-- 9. 비로그인은 저장할 수 없다
SELECT is(save_store_host('x', 'restaurant', 'hongdae', 'x', 'https://x.example.com')->>'code', 'AUTH_REQUIRED', '비로그인 저장 거절');

SELECT * FROM finish();
ROLLBACK;
