-- JT-310 호스트 자격(D-21) 검증 (pgTAP). 시드에 의존하지 않는다. 끝에 롤백한다.
-- 자격: SNS 연결(미인증 포함) 또는 본인 인증 1건(can_host). 인증 여부(is_trust_verified)는 배지로만 쓴다.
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
     SET nationality = 'US', age_group = '30s', gender = p_gender, languages = '{en}',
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

-- 제휴 장소(시드 고정 id)에 정시로 개설
CREATE FUNCTION tests.open(p_title TEXT, p_hour INT, p_women_only BOOLEAN DEFAULT FALSE) RETURNS JSONB
LANGUAGE sql AS $$
  SELECT create_slot('dining_meal', '00000000-0000-4000-8000-000000000201', p_title, NULL,
                     tests.at(2, p_hour), 90, 4, 6, p_women_only, FALSE, 'EN');
$$;

GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA tests TO authenticated;

-- e1 아무것도 없음  e2 미인증 SNS  e3 여성, 미인증 SNS  e4 본인 인증만  e5 남성, 미인증 SNS(여성 전용 시도)
SELECT tests.mk_user('00000000-0000-4000-a000-000000000e01', 'male');
SELECT tests.mk_user('00000000-0000-4000-a000-000000000e02', 'male');
SELECT tests.mk_user('00000000-0000-4000-a000-000000000e03', 'female');
SELECT tests.mk_user('00000000-0000-4000-a000-000000000e04', 'male');
SELECT tests.mk_user('00000000-0000-4000-a000-000000000e05', 'male');
INSERT INTO social_links (user_id, platform, handle) VALUES
  ('00000000-0000-4000-a000-000000000e02', 'instagram', 'eric'),
  ('00000000-0000-4000-a000-000000000e03', 'x', 'erin'),
  ('00000000-0000-4000-a000-000000000e05', 'instagram', 'evan');
INSERT INTO identity_verifications (user_id, method, provider) VALUES ('00000000-0000-4000-a000-000000000e04', 'id_document', 'test');

-- 판정 함수
SELECT ok(NOT can_host('00000000-0000-4000-a000-000000000e01'), 'SNS도 본인 인증도 없으면 자격 없음');
SELECT ok(can_host('00000000-0000-4000-a000-000000000e02'), '미인증 SNS만 있어도 자격');
SELECT ok(NOT is_trust_verified('00000000-0000-4000-a000-000000000e02'), '미인증 SNS는 확인 배지가 아니다');
SELECT ok(can_host('00000000-0000-4000-a000-000000000e04') AND is_trust_verified('00000000-0000-4000-a000-000000000e04'),
          '본인 인증은 자격이자 확인 배지');
SELECT ok(NOT has_function_privilege('authenticated', 'can_host(uuid)', 'EXECUTE')
          AND NOT has_function_privilege('anon', 'can_host(uuid)', 'EXECUTE'), '클라이언트는 can_host를 부를 수 없다');

-- 개설
SELECT tests.login('00000000-0000-4000-a000-000000000e01');
SELECT is(tests.open('none', 12)->>'code', 'HOST_VERIFICATION_REQUIRED', 'SNS 주소가 없으면 HOST_VERIFICATION_REQUIRED');

SELECT tests.login('00000000-0000-4000-a000-000000000e02');
SELECT is((tests.open('unverified', 12)->>'ok')::BOOLEAN, TRUE, '미인증 SNS 호스트도 개설(D-21)');

SELECT tests.login('00000000-0000-4000-a000-000000000e03');
SELECT is((tests.open('women', 15, TRUE)->>'ok')::BOOLEAN, TRUE, '여성 미인증 호스트도 여성 전용 개설(D-21e)');

SELECT tests.login('00000000-0000-4000-a000-000000000e04');
SELECT is((tests.open('id only', 19)->>'ok')::BOOLEAN, TRUE, '본인 인증만으로 개설');

SELECT tests.login('00000000-0000-4000-a000-000000000e05');
SELECT is(tests.open('men', 15, TRUE)->>'code', 'WOMEN_ONLY_HOST_REQUIRED', '여성 전용의 성별 검사는 그대로');

-- 장소 요청도 같은 자격
SELECT tests.login('00000000-0000-4000-a000-000000000e01');
SELECT is(request_venue_slot('dining_meal', 'Some place', NULL, NULL, tests.at(2, 19), 4)->>'code',
          'HOST_VERIFICATION_REQUIRED', '자격 없으면 장소 요청도 막힌다');
SELECT tests.login('00000000-0000-4000-a000-000000000e05');
SELECT is((request_venue_slot('dining_meal', 'Some place', NULL, NULL, tests.at(2, 19), 4)->>'ok')::BOOLEAN, TRUE,
          '미인증 SNS만 있어도 장소 요청 가능');
SELECT tests.logout();

-- 명단의 배지는 인증 여부를 그대로 보인다
SELECT is((SELECT sns_verified FROM slot_roster r JOIN slots s ON s.id = r.slot_id
            WHERE s.title = 'unverified' AND r.role = 'host'), FALSE, '미인증 호스트는 sns_verified=false');

SELECT * FROM finish();
ROLLBACK;
