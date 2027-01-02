-- JT-312b 점포의 제휴 장소 연결(D-21b, D-21i·j·k) 검증 (pgTAP). 시드에 의존하지 않는다. 끝에 롤백한다.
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

-- d01 점포(SNS 없음)  d02 다른 점포  d03 운영자  d04 보는 사람
SELECT tests.mk_user('00000000-0000-4000-a000-000000000d01', 'female');
SELECT tests.mk_user('00000000-0000-4000-a000-000000000d02', 'female');
SELECT tests.mk_user('00000000-0000-4000-a000-000000000d03', 'male');
SELECT tests.mk_user('00000000-0000-4000-a000-000000000d04', 'male');
INSERT INTO operators (user_id) VALUES ('00000000-0000-4000-a000-000000000d03');

SELECT tests.login('00000000-0000-4000-a000-000000000d01');
CREATE TEMP TABLE t_own AS SELECT (tests.save('https://map.naver.com/p/1')->>'venue_id')::UUID AS id;
SELECT tests.login('00000000-0000-4000-a000-000000000d02');
SELECT ok((tests.save('https://map.kakao.com/?q=2')->>'ok')::BOOLEAN, '두 번째 점포');
SELECT tests.logout();
GRANT SELECT ON t_own TO authenticated;

-- 1. 권한: 운영자 함수는 service role만
SELECT ok(NOT has_function_privilege('authenticated', 'admin_link_store(uuid,uuid,uuid)', 'EXECUTE'), '로그인 사용자는 연결 함수를 못 부른다');
SELECT ok(NOT has_function_privilege('anon', 'admin_unlink_store(uuid,uuid)', 'EXECUTE'), '비로그인은 해제 함수를 못 부른다');
SELECT ok(has_function_privilege('service_role', 'admin_link_store(uuid,uuid,uuid)', 'EXECUTE'), 'service role은 연결 함수를 부른다');

-- 2. 연결 검사
SELECT is(admin_link_store('00000000-0000-4000-a000-000000000d04', '00000000-0000-4000-a000-000000000d01',
                           '00000000-0000-4000-8000-000000000204')->>'code', 'NOT_OPERATOR', '운영자가 아니면 거절');
SELECT is(admin_link_store('00000000-0000-4000-a000-000000000d03', '00000000-0000-4000-a000-000000000d04',
                           '00000000-0000-4000-8000-000000000204')->>'code', 'STORE_NOT_FOUND', '점포 계정이 아니면 거절');
SELECT is(admin_link_store('00000000-0000-4000-a000-000000000d03', '00000000-0000-4000-a000-000000000d01',
                           '00000000-0000-4000-8000-000000000301')->>'code', 'VENUE_NOT_FOUND', '제휴 장소가 아니면 거절');
SELECT is(admin_link_store('00000000-0000-4000-a000-000000000d03', '00000000-0000-4000-a000-000000000d01',
                           (SELECT id FROM t_own))->>'code', 'VENUE_NOT_FOUND', '점포 장소에는 연결하지 않는다');

-- 자기 장소에 예정 모임이 있으면 먼저 끝내야 한다
SELECT tests.login('00000000-0000-4000-a000-000000000d01');
CREATE TEMP TABLE t_own_slot AS SELECT (tests.open((SELECT id FROM t_own))->>'slot_id')::UUID AS id;
SELECT tests.logout();
SELECT is(admin_link_store('00000000-0000-4000-a000-000000000d03', '00000000-0000-4000-a000-000000000d01',
                           '00000000-0000-4000-8000-000000000204')->>'code', 'STORE_HAS_TABLES', '자기 장소의 예정 모임이 있으면 거절');
UPDATE slots SET status = 'cancelled' WHERE id = (SELECT id FROM t_own_slot);

-- 3. 연결
SELECT is(admin_link_store('00000000-0000-4000-a000-000000000d03', '00000000-0000-4000-a000-000000000d01',
                           '00000000-0000-4000-8000-000000000204')->>'ok', 'true', '운영자가 제휴 장소에 연결한다');
SELECT ok((SELECT partner_venue_id = '00000000-0000-4000-8000-000000000204' AND linked_at IS NOT NULL
             FROM store_hosts WHERE user_id = '00000000-0000-4000-a000-000000000d01'), '연결 칸이 채워진다');
SELECT ok(NOT (SELECT active FROM venues WHERE id = (SELECT id FROM t_own)), '자기 점포 장소는 닫힌다');
SELECT is(admin_link_store('00000000-0000-4000-a000-000000000d03', '00000000-0000-4000-a000-000000000d01',
                           '00000000-0000-4000-8000-000000000204')->>'ok', 'true', '같은 장소에 다시 연결하면 그대로 성공');
SELECT is(admin_link_store('00000000-0000-4000-a000-000000000d03', '00000000-0000-4000-a000-000000000d01',
                           '00000000-0000-4000-8000-000000000205')->>'code', 'STORE_ALREADY_LINKED', '다른 장소로 옮기려면 먼저 해제');
SELECT is(admin_link_store('00000000-0000-4000-a000-000000000d03', '00000000-0000-4000-a000-000000000d02',
                           '00000000-0000-4000-8000-000000000204')->>'code', 'VENUE_ALREADY_LINKED', '장소 하나에 점포 하나(1대 1)');

-- 4. 연결된 점포의 개설과 배지
SELECT tests.login('00000000-0000-4000-a000-000000000d02');
SELECT is((SELECT count(*) FROM venues WHERE owner_user_id = '00000000-0000-4000-a000-000000000d01')::INT, 0,
          '다른 사용자는 닫힌 점포 장소를 읽지 못한다(read_all)');
SELECT tests.logout();
SELECT tests.login('00000000-0000-4000-a000-000000000d01');
SELECT is((SELECT count(*) FROM venues WHERE owner_user_id = '00000000-0000-4000-a000-000000000d01' AND NOT active)::INT, 1,
          '주인은 닫힌 자기 점포 장소를 읽는다(read_own_store)');
SELECT is(tests.open((SELECT id FROM t_own), 15)->>'code', 'VENUE_INVALID', '닫힌 자기 장소에서는 열 수 없다');
SELECT is((tests.save('https://map.naver.com/p/1')->>'ok'), 'true', '점포 정보를 고칠 수 있다');
SELECT tests.logout();
SELECT ok(NOT (SELECT active FROM venues WHERE id = (SELECT id FROM t_own)), '연결된 동안은 정보를 고쳐도 자기 장소가 닫혀 있다');
SELECT tests.login('00000000-0000-4000-a000-000000000d01');
CREATE TEMP TABLE t_partner_slot AS SELECT (tests.open('00000000-0000-4000-8000-000000000204', 18)->>'slot_id')::UUID AS id;
SELECT tests.logout();
GRANT SELECT ON t_partner_slot TO authenticated;
SELECT ok((SELECT checkin_method = 'venue_qr' AND venue_source = 'partner' FROM slots WHERE id = (SELECT id FROM t_partner_slot)),
          '연결된 제휴 장소의 모임은 제휴 값(QR 체크인)을 따른다');
SELECT ok(is_trust_verified('00000000-0000-4000-a000-000000000d01'), '제휴 점포는 확인된 호스트다');
SELECT ok(NOT is_trust_verified('00000000-0000-4000-a000-000000000d02'), '연결되지 않은 점포는 확인되지 않은 호스트다');
SELECT tests.login('00000000-0000-4000-a000-000000000d04');
SELECT is((SELECT store_partner FROM slot_roster WHERE slot_id = (SELECT id FROM t_partner_slot) AND role = 'host'), TRUE,
          '참가자 목록에 제휴 점포 표시');
SELECT is((SELECT count(*)::INT FROM get_slot_host_store((SELECT id FROM t_partner_slot))), 1, '점포 주소는 그대로 보인다');
SELECT tests.logout();

-- 5. 해제
SELECT is(admin_unlink_store('00000000-0000-4000-a000-000000000d04', '00000000-0000-4000-a000-000000000d01')->>'code',
          'NOT_OPERATOR', '운영자가 아니면 해제 거절');
SELECT is(admin_unlink_store('00000000-0000-4000-a000-000000000d03', '00000000-0000-4000-a000-000000000d02')->>'code',
          'STORE_NOT_LINKED', '연결되지 않은 점포는 해제할 것이 없다');
SELECT is(admin_unlink_store('00000000-0000-4000-a000-000000000d03', '00000000-0000-4000-a000-000000000d01')->>'ok',
          'true', '운영자가 해제한다');
SELECT ok((SELECT partner_venue_id IS NULL AND linked_at IS NULL FROM store_hosts
            WHERE user_id = '00000000-0000-4000-a000-000000000d01'), '연결 칸이 비워진다');
SELECT ok((SELECT active FROM venues WHERE id = (SELECT id FROM t_own)), '자기 점포 장소가 다시 열린다');
SELECT ok((SELECT status = 'open' FROM slots WHERE id = (SELECT id FROM t_partner_slot)), '이미 연 제휴 장소 모임은 그대로');
SELECT ok(NOT is_trust_verified('00000000-0000-4000-a000-000000000d01'), '해제하면 제휴 점포 배지가 없어진다');
SELECT is(admin_unlink_store('00000000-0000-4000-a000-000000000d03', '00000000-0000-4000-a000-000000000d04')->>'code',
          'STORE_NOT_FOUND', '점포 계정이 아니면 해제 거절');

-- 6. 연결된 점포 계정을 본인이 해제하면 연결도 사라진다
SELECT is(admin_link_store('00000000-0000-4000-a000-000000000d03', '00000000-0000-4000-a000-000000000d02',
                           '00000000-0000-4000-8000-000000000205')->>'ok', 'true', '두 번째 점포 연결');
SELECT tests.login('00000000-0000-4000-a000-000000000d02');
SELECT is(remove_store_host()->>'ok', 'true', '연결된 점포도 본인이 점포 호스트를 그만둘 수 있다');
SELECT tests.logout();
SELECT ok(NOT EXISTS (SELECT 1 FROM store_hosts WHERE partner_venue_id = '00000000-0000-4000-8000-000000000205'),
          '연결이 함께 사라져 그 장소는 다른 점포에 연결할 수 있다');

SELECT * FROM finish();
ROLLBACK;
