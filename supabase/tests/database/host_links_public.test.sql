-- JT-311 호스트 링크 공개(D-21) 검증 (pgTAP). 시드에 의존하지 않는다. 끝에 롤백한다.
-- 호스트 계정은 토글 없이 로그인 사용자에게 공개, 게스트는 모임별 동의 + 상호 공개(BR-16).
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
\ir ../helpers/seed-fixture.psql

SELECT no_plan();

CREATE SCHEMA tests;
GRANT USAGE ON SCHEMA tests TO authenticated;

CREATE FUNCTION tests.mk_user(p_id UUID, p_gender TEXT, p_handle TEXT) RETURNS VOID
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO auth.users (id, aud, role, email) VALUES (p_id, 'authenticated', 'authenticated', p_id || '@test.local');
  UPDATE public.users
     SET nationality = 'US', age_group = '30s', gender = p_gender, languages = '{en}',
         adult_confirmed_at = NOW(), terms_accepted_at = NOW(), privacy_accepted_at = NOW(), legal_version = legal_version(), is_onboarded = TRUE
   WHERE id = p_id;
  INSERT INTO social_links (user_id, platform, handle) VALUES (p_id, 'instagram', p_handle);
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

-- 보는 사람 기준으로 보이는 계정(handle) 목록
CREATE FUNCTION tests.seen(p_slot UUID) RETURNS TEXT[]
LANGUAGE sql AS $$
  SELECT COALESCE(array_agg(out_handle ORDER BY out_handle), '{}') FROM get_slot_social_links(p_slot);
$$;

GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA tests TO authenticated;

-- h 호스트(남)  g1 공개 켬  g2 공개 끔  g3 공개 켬  o 참가 안 한 남성  w 여성 호스트(여성 전용)  f 참가 안 한 여성
SELECT tests.mk_user('00000000-0000-4000-a000-000000000f01', 'male', 'host');
SELECT tests.mk_user('00000000-0000-4000-a000-000000000f02', 'male', 'g1');
SELECT tests.mk_user('00000000-0000-4000-a000-000000000f03', 'male', 'g2');
SELECT tests.mk_user('00000000-0000-4000-a000-000000000f04', 'female', 'g3');
SELECT tests.mk_user('00000000-0000-4000-a000-000000000f05', 'male', 'outsider');
SELECT tests.mk_user('00000000-0000-4000-a000-000000000f06', 'female', 'wohost');
SELECT tests.mk_user('00000000-0000-4000-a000-000000000f07', 'female', 'woman');

-- 호스트는 공개를 끈 채로 연다(p_share_social=false)
SELECT tests.login('00000000-0000-4000-a000-000000000f01');
CREATE TEMP TABLE t_slot AS
SELECT (create_slot('dining_meal', '00000000-0000-4000-8000-000000000201', 'links', NULL,
                    tests.at(2, 12), 90, 4, 6, FALSE, FALSE, 'EN', NULL, '{}', FALSE)->>'slot_id')::UUID AS id;
GRANT SELECT ON t_slot TO authenticated;
SELECT tests.login('00000000-0000-4000-a000-000000000f06');
CREATE TEMP TABLE t_women AS
SELECT (create_slot('dining_meal', '00000000-0000-4000-8000-000000000201', 'women', NULL,
                    tests.at(2, 15), 90, 4, 6, TRUE, FALSE, 'EN', NULL, '{}', FALSE)->>'slot_id')::UUID AS id;
GRANT SELECT ON t_women TO authenticated;

SELECT tests.login('00000000-0000-4000-a000-000000000f02');
SELECT ok((join_slot((SELECT id FROM t_slot), FALSE, TRUE)->>'ok')::BOOLEAN, 'g1 참여(공개 켬)');
SELECT tests.login('00000000-0000-4000-a000-000000000f03');
SELECT ok((join_slot((SELECT id FROM t_slot), FALSE, FALSE)->>'ok')::BOOLEAN, 'g2 참여(공개 끔)');
SELECT tests.login('00000000-0000-4000-a000-000000000f04');
SELECT ok((join_slot((SELECT id FROM t_slot), FALSE, TRUE)->>'ok')::BOOLEAN, 'g3 참여(공개 켬)');
SELECT tests.logout();

SELECT ok((SELECT share_social FROM participants WHERE slot_id = (SELECT id FROM t_slot) AND role = 'host'),
          '호스트 참가 행은 공개를 끄고 열어도 share_social=true');

-- 비로그인
SELECT is(tests.seen((SELECT id FROM t_slot)), '{}'::TEXT[], '비로그인은 아무 계정도 못 본다');

-- 합류 전 로그인 사용자: 호스트만
SELECT tests.login('00000000-0000-4000-a000-000000000f05');
SELECT is(tests.seen((SELECT id FROM t_slot)), '{host}'::TEXT[], '합류 전 로그인 사용자는 호스트 계정만 본다');

-- 공개를 끈 게스트: 호스트만
SELECT tests.login('00000000-0000-4000-a000-000000000f03');
SELECT is(tests.seen((SELECT id FROM t_slot)), '{host}'::TEXT[], '공개를 끈 게스트는 호스트만 본다');

-- 공개를 켠 게스트: 호스트 + 공개를 켠 다른 게스트
SELECT tests.login('00000000-0000-4000-a000-000000000f02');
SELECT is(tests.seen((SELECT id FROM t_slot)), '{g3,host}'::TEXT[], '공개를 켠 게스트끼리는 서로 본다(g2는 안 보임)');

-- 호스트: 공개를 켠 게스트만
SELECT tests.login('00000000-0000-4000-a000-000000000f01');
SELECT is(tests.seen((SELECT id FROM t_slot)), '{g1,g3}'::TEXT[], '호스트는 공개를 켠 게스트를 본다');

-- 호스트가 공개를 꺼도 그대로
SELECT ok((set_social_sharing((SELECT id FROM t_slot), FALSE)->>'ok')::BOOLEAN, '호스트의 공개 끄기 호출은 오류가 아니다');
SELECT tests.login('00000000-0000-4000-a000-000000000f05');
SELECT is(tests.seen((SELECT id FROM t_slot)), '{host}'::TEXT[], '호스트가 꺼도 호스트 계정은 계속 공개');

-- 여성 전용: 비참가 비여성은 못 보고, 여성은 본다
SELECT is(tests.seen((SELECT id FROM t_women)), '{}'::TEXT[], '여성 전용 모임의 호스트는 비참가 남성에게 비공개');
SELECT tests.login('00000000-0000-4000-a000-000000000f07');
SELECT is(tests.seen((SELECT id FROM t_women)), '{wohost}'::TEXT[], '여성 전용 모임의 호스트는 비참가 여성에게 공개');

-- 차단 관계는 호스트라도 제외
SELECT tests.logout();
INSERT INTO blocks (blocker_id, blocked_id) VALUES ('00000000-0000-4000-a000-000000000f01', '00000000-0000-4000-a000-000000000f05');
SELECT tests.login('00000000-0000-4000-a000-000000000f05');
SELECT is(tests.seen((SELECT id FROM t_slot)), '{}'::TEXT[], '호스트가 차단한 사람은 호스트 계정을 못 본다');
SELECT tests.logout();

SELECT * FROM finish();
ROLLBACK;
