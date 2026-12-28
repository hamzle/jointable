-- JT-505 내 프로필 수정 범위와 표시 이름 규칙 (02 7절 프로필). 끝에 롤백한다.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;

SELECT no_plan();

INSERT INTO auth.users (id, aud, role, email, raw_user_meta_data) VALUES
  ('00000000-0000-4000-a000-0000000000f1', 'authenticated', 'authenticated', 'pf1@test.local',
   '{"full_name":"  Maximilian Alexander Featherstonehaugh-Smith  "}'),
  ('00000000-0000-4000-a000-0000000000f2', 'authenticated', 'authenticated', 'pf2@test.local', '{"full_name":"   "}');

-- 1. 가입 트리거는 규칙에 맞게 정리해 넣는다
SELECT is((SELECT display_name FROM users WHERE id = '00000000-0000-4000-a000-0000000000f1'),
          'Maximilian Alexander Featherst', '30자로 자르고 공백 정리');
SELECT is((SELECT display_name FROM users WHERE id = '00000000-0000-4000-a000-0000000000f2'), 'Traveler', '빈 이름은 Traveler');

SET LOCAL role authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-a000-0000000000f1', 'role', 'authenticated')::TEXT, TRUE);

-- 2. 표시 이름과 사용 언어는 고칠 수 있다
SELECT lives_ok($$UPDATE users SET display_name = 'Max Kim' WHERE id = auth.uid()$$, '표시 이름 수정');
SELECT lives_ok($$UPDATE users SET languages = '{EN,KO}' WHERE id = auth.uid()$$, '사용 언어 수정');

-- 3. 표시 이름 규칙
SELECT throws_ok($$UPDATE users SET display_name = '' WHERE id = auth.uid()$$, '23514', NULL, '빈 이름');
SELECT throws_ok($$UPDATE users SET display_name = ' Max' WHERE id = auth.uid()$$, '23514', NULL, '앞 공백');
SELECT throws_ok($$UPDATE users SET display_name = repeat('a', 31) WHERE id = auth.uid()$$, '23514', NULL, '31자');
SELECT lives_ok($$UPDATE users SET display_name = repeat('가', 30) WHERE id = auth.uid()$$, '30자(한글)');
SELECT throws_ok($$UPDATE users SET display_name = E'Max\nKim' WHERE id = auth.uid()$$, '23514', NULL, '줄바꿈');

-- 4. 성별·국적·연령대는 고칠 수 없다(JT-007에도 있음)
SELECT throws_ok($$UPDATE users SET gender = 'female' WHERE id = auth.uid()$$, '42501', NULL, '성별 수정 불가');
SELECT throws_ok($$UPDATE users SET nationality = 'KR' WHERE id = auth.uid()$$, '42501', NULL, '국적 수정 불가');
SELECT throws_ok($$UPDATE users SET age_group = '20s' WHERE id = auth.uid()$$, '42501', NULL, '연령대 수정 불가');

-- 5. 다른 사람 행은 바뀌지 않는다(RLS)
UPDATE users SET display_name = 'Hacked' WHERE id = '00000000-0000-4000-a000-0000000000f2';
RESET role;
SELECT is((SELECT display_name FROM users WHERE id = '00000000-0000-4000-a000-0000000000f2'), 'Traveler', '남의 이름은 그대로');

-- 6. 온보딩에서 받은 이름(complete_onboarding의 p_display_name)
SET LOCAL role authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-a000-0000000000f2', 'role', 'authenticated')::TEXT, TRUE);
SELECT is(complete_onboarding('KR', '30s', 'female', '{KO}', TRUE, TRUE, TRUE, '   ') ->> 'code', 'INVALID_INPUT', '온보딩: 빈 이름');
SELECT is(complete_onboarding('KR', '30s', 'female', '{KO}', TRUE, TRUE, TRUE, repeat('a', 31)) ->> 'code', 'INVALID_INPUT', '온보딩: 31자');
SELECT is(complete_onboarding('KR', '30s', 'female', '{KO}', TRUE, TRUE, TRUE, E'Max\nKim') ->> 'code', 'INVALID_INPUT', '온보딩: 줄바꿈');
SELECT is(complete_onboarding('KR', '30s', 'female', '{KO}', TRUE, TRUE, FALSE, '') ->> 'code', 'CONSENT_REQUIRED', '온보딩: 동의를 먼저 검사');
SELECT is((SELECT is_onboarded FROM users WHERE id = auth.uid()), FALSE, '실패하면 온보딩 전 그대로');
SELECT is(complete_onboarding('KR', '30s', 'female', '{KO}', TRUE, TRUE, TRUE, '  Mina Kim ') ->> 'ok', 'true', '온보딩: 이름 저장');
SELECT is((SELECT display_name FROM users WHERE id = auth.uid()), 'Mina Kim', '앞뒤 공백을 지운 이름');
SELECT is(complete_onboarding('KR', '30s', 'female', '{KO}', TRUE, TRUE, TRUE, 'Other') ->> 'code', 'ALREADY_ONBOARDED', '두 번째는 거절');
SELECT is((SELECT display_name FROM users WHERE id = auth.uid()), 'Mina Kim', '두 번째 호출은 이름을 바꾸지 않는다');
-- 이름을 보내지 않으면 가입 때 이름을 그대로 둔다
SELECT set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-a000-0000000000f1', 'role', 'authenticated')::TEXT, TRUE);
SELECT is(complete_onboarding('KR', '30s', 'female', '{KO}', TRUE, TRUE, TRUE) ->> 'ok', 'true', '이름 없이 온보딩(이전 화면)');
SELECT is((SELECT display_name FROM users WHERE id = auth.uid()), repeat('가', 30), '이름은 그대로');
RESET role;

SELECT * FROM finish();
ROLLBACK;
