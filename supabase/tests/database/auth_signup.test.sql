-- JT-102: 가입 트리거(handle_new_user)는 이메일·이름이 없어도 실패하지 않는다.
-- Apple 로그인의 "이메일 숨기기"(릴레이 주소)와 이름 미제공, 이메일 자체가 없는 경우를 본다. 끝에 롤백한다.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;

SELECT plan(9);

-- Apple: 릴레이 이메일, 이름 없음(raw_user_meta_data 비어 있음)
SELECT lives_ok($$
  INSERT INTO auth.users (id, aud, role, email, raw_user_meta_data)
  VALUES ('00000000-0000-4000-a000-0000000000f1', 'authenticated', 'authenticated',
          'abc123@privaterelay.appleid.com', '{}'::jsonb)
$$, 'Apple 릴레이 이메일, 이름 없음: 가입 성공');

-- 이메일도 메타데이터도 없음(NULL)
SELECT lives_ok($$
  INSERT INTO auth.users (id, aud, role, email, raw_user_meta_data)
  VALUES ('00000000-0000-4000-a000-0000000000f2', 'authenticated', 'authenticated', NULL, NULL)
$$, '이메일·메타데이터 없음: 가입 성공');

-- 이름이 빈 문자열
SELECT lives_ok($$
  INSERT INTO auth.users (id, aud, role, email, raw_user_meta_data)
  VALUES ('00000000-0000-4000-a000-0000000000f3', 'authenticated', 'authenticated', NULL,
          '{"full_name": "", "name": ""}'::jsonb)
$$, '빈 이름: 가입 성공');

SELECT results_eq(
  $$SELECT display_name FROM users
     WHERE id IN ('00000000-0000-4000-a000-0000000000f1', '00000000-0000-4000-a000-0000000000f2',
                  '00000000-0000-4000-a000-0000000000f3') ORDER BY id$$,
  ARRAY['Traveler', 'Traveler', 'Traveler'],
  '이름이 없으면 기본 표시 이름'
);
SELECT is((SELECT email FROM users WHERE id = '00000000-0000-4000-a000-0000000000f1'),
          'abc123@privaterelay.appleid.com', '릴레이 이메일은 그대로 저장');
SELECT is((SELECT email FROM users WHERE id = '00000000-0000-4000-a000-0000000000f2'), NULL, '이메일 없음 허용');
SELECT ok(NOT (SELECT is_onboarded FROM users WHERE id = '00000000-0000-4000-a000-0000000000f2'),
          '가입 직후에는 온보딩 전(앱이 온보딩으로 보낸다)');

-- Google처럼 이름이 있으면 그 이름
SELECT lives_ok($$
  INSERT INTO auth.users (id, aud, role, email, raw_user_meta_data)
  VALUES ('00000000-0000-4000-a000-0000000000f4', 'authenticated', 'authenticated', 'g@example.test',
          '{"full_name": "Mina Park"}'::jsonb)
$$, '이름 있는 가입');
SELECT is((SELECT display_name FROM users WHERE id = '00000000-0000-4000-a000-0000000000f4'), 'Mina Park',
          '제공된 이름을 표시 이름으로');

SELECT * FROM finish();
ROLLBACK;
