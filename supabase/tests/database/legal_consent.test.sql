-- 약관·처리방침 버전 동의 (pgTAP). 온보딩 기록, 다시 동의, 합류·개설·장소 요청 차단. 끝에 롤백한다.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
\ir ../helpers/seed-fixture.psql

SELECT no_plan();

CREATE SCHEMA tests;
GRANT USAGE ON SCHEMA tests TO authenticated, anon;
CREATE FUNCTION tests.act_as(p_role TEXT, p_uid UUID DEFAULT NULL) RETURNS VOID
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims',
    CASE WHEN p_role = 'postgres' THEN '' ELSE json_build_object('sub', p_uid, 'role', p_role)::TEXT END, TRUE);
  PERFORM set_config('role', p_role, TRUE);
END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA tests TO authenticated, anon;

INSERT INTO auth.users (id, aud, role, email) VALUES
  ('00000000-0000-4000-a000-0000000008a1', 'authenticated', 'authenticated', 'l1@test.local'),  -- 새로 온보딩
  ('00000000-0000-4000-a000-0000000008a2', 'authenticated', 'authenticated', 'l2@test.local'),  -- 이전 버전 동의
  ('00000000-0000-4000-a000-0000000008a3', 'authenticated', 'authenticated', 'l3@test.local'),  -- 버전 기록 없음(이전 온보딩)
  ('00000000-0000-4000-a000-0000000008a4', 'authenticated', 'authenticated', 'l4@test.local'),  -- 온보딩 전
  ('00000000-0000-4000-a000-0000000008a5', 'authenticated', 'authenticated', 'l5@test.local');  -- 정지 + 이전 버전
UPDATE users SET nationality = 'US', age_group = '30s', gender = 'female', languages = '{en}',
                 adult_confirmed_at = NOW(), terms_accepted_at = NOW() - INTERVAL '30 days',
                 privacy_accepted_at = NOW() - INTERVAL '30 days', is_onboarded = TRUE,
                 legal_version = CASE WHEN id::TEXT LIKE '%8a3' THEN NULL ELSE 'old' END
 WHERE id::TEXT IN ('00000000-0000-4000-a000-0000000008a2', '00000000-0000-4000-a000-0000000008a3',
                    '00000000-0000-4000-a000-0000000008a5');
UPDATE users SET is_suspended = TRUE WHERE id = '00000000-0000-4000-a000-0000000008a5';

SELECT is(legal_version(), '2026-12-draft', '현재 버전(앱 LEGAL_VERSION과 같다)');

-- 1. 온보딩은 현재 버전을 기록한다
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-0000000008a1');
SELECT is(complete_onboarding('KR', '30s', 'female', '{ko}', TRUE, TRUE, TRUE) ->> 'ok', 'true', '온보딩');
SELECT tests.act_as('postgres');
SELECT is((SELECT legal_version FROM users WHERE id = '00000000-0000-4000-a000-0000000008a1'), '2026-12-draft', '온보딩이 버전을 기록');
SELECT ok(NOT legal_consent_outdated('00000000-0000-4000-a000-0000000008a1'), '현재 버전이면 다시 동의할 필요 없음');

-- 2. 이전 버전·기록 없음은 다시 동의, 온보딩 전·정지는 기존 검사에 맡긴다
SELECT ok(legal_consent_outdated('00000000-0000-4000-a000-0000000008a2'), '이전 버전: 다시 동의');
SELECT ok(legal_consent_outdated('00000000-0000-4000-a000-0000000008a3'), '기록 없음: 다시 동의');
SELECT ok(NOT legal_consent_outdated('00000000-0000-4000-a000-0000000008a4'), '온보딩 전: PROFILE_INCOMPLETE에 맡김');
SELECT ok(NOT legal_consent_outdated('00000000-0000-4000-a000-0000000008a5'), '정지: PROFILE_INCOMPLETE에 맡김');
SELECT ok(NOT legal_consent_outdated(NULL), '로그인 전: AUTH_REQUIRED에 맡김');

-- 3. 합류·개설·장소 요청은 TERMS_UPDATED
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-0000000008a2');
SELECT is(join_slot(gen_random_uuid()) ->> 'code', 'TERMS_UPDATED', 'join_slot: TERMS_UPDATED');
SELECT is(create_slot('dining_meal', '00000000-0000-4000-8000-000000000201', 't', NULL, NOW() + INTERVAL '1 day', 120, 4, 6,
                      FALSE, FALSE, 'en') ->> 'code', 'TERMS_UPDATED', 'create_slot: TERMS_UPDATED');
SELECT is(request_venue_slot('dining_meal', 'p', 'a', NULL, NOW() + INTERVAL '1 day', 4) ->> 'code', 'TERMS_UPDATED',
          'request_venue_slot: TERMS_UPDATED');
-- 다른 기능은 막지 않는다
SELECT is(set_social_sharing(gen_random_uuid(), TRUE) ->> 'code', 'NO_SOCIAL_LINK', '다른 RPC는 그대로');

-- 기존 코드 순서는 그대로
SELECT tests.act_as('anon');
SELECT is(join_slot(gen_random_uuid()) ->> 'code', 'AUTH_REQUIRED', '로그인 전: AUTH_REQUIRED');
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-0000000008a4');
SELECT is(join_slot(gen_random_uuid()) ->> 'code', 'PROFILE_INCOMPLETE', '온보딩 전: PROFILE_INCOMPLETE');
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-0000000008a5');
SELECT is(create_slot('dining_meal', '00000000-0000-4000-8000-000000000201', 't', NULL, NOW() + INTERVAL '1 day', 120, 4, 6,
                      FALSE, FALSE, 'en') ->> 'code', 'PROFILE_INCOMPLETE', '정지: PROFILE_INCOMPLETE');
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-0000000008a1');
SELECT is(join_slot(gen_random_uuid()) ->> 'code', 'SLOT_NOT_FOUND', '현재 버전: 원래 검사로 넘어간다');

-- 4. accept_legal
SELECT tests.act_as('anon');
SELECT throws_ok($$SELECT accept_legal(TRUE, TRUE)$$, '42501', NULL, 'anon은 accept_legal 실행 불가');
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-0000000008a4');
SELECT is(accept_legal(TRUE, TRUE) ->> 'code', 'PROFILE_INCOMPLETE', '온보딩 전에는 온보딩으로');
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-0000000008a2');
SELECT is(accept_legal(TRUE, FALSE) ->> 'code', 'CONSENT_REQUIRED', '둘 다 체크해야 한다');
SELECT is(accept_legal(NULL, TRUE) ->> 'code', 'CONSENT_REQUIRED', 'NULL도 거절');
SELECT is(accept_legal(TRUE, TRUE), '{"ok": true, "version": "2026-12-draft"}'::JSONB, '다시 동의');
SELECT tests.act_as('postgres');
SELECT ok((SELECT legal_version = '2026-12-draft' AND terms_accepted_at > NOW() - INTERVAL '1 minute'
                  AND privacy_accepted_at > NOW() - INTERVAL '1 minute'
             FROM users WHERE id = '00000000-0000-4000-a000-0000000008a2'), '버전과 동의 시각 갱신');
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-0000000008a2');
SELECT is(join_slot(gen_random_uuid()) ->> 'code', 'SLOT_NOT_FOUND', '다시 동의하면 합류 검사로 넘어간다');

-- 5. 권한: 버전은 본인이 고칠 수 없고, 내부 함수는 서버 전용
SELECT throws_ok($$UPDATE users SET legal_version = '2026-12-draft' WHERE id = auth.uid()$$, '42501', NULL, 'legal_version 직접 수정 불가');
SELECT tests.act_as('postgres');
SELECT ok(NOT has_function_privilege('authenticated', 'legal_consent_outdated(uuid)', 'EXECUTE'), 'legal_consent_outdated는 서버 전용');
SELECT ok(NOT has_function_privilege('authenticated', 'join_slot_core(uuid, boolean, boolean)', 'EXECUTE'), 'join_slot_core 직접 호출 불가');
SELECT ok(NOT has_function_privilege('authenticated',
  'create_slot_core(text, uuid, text, text, timestamptz, integer, integer, integer, boolean, boolean, text, text, jsonb, boolean)', 'EXECUTE'),
  'create_slot_core 직접 호출 불가');
SELECT ok(NOT has_function_privilege('authenticated',
  'request_venue_slot_core(text, text, text, text, timestamptz, integer, text)', 'EXECUTE'), 'request_venue_slot_core 직접 호출 불가');
SELECT ok(NOT has_function_privilege('service_role', 'join_slot_core(uuid, boolean, boolean)', 'EXECUTE'), 'service_role도 core 호출 불가');
SELECT ok(has_function_privilege('anon', 'legal_version()', 'EXECUTE'), '현재 버전은 누구나 읽는다');

SELECT * FROM finish();
ROLLBACK;
