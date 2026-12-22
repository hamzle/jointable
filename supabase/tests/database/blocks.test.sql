-- JT-603 차단 회귀 테스트 (01 BR-10, 02 2.8·7절). 끝에 롤백한다.
-- 차단(방향 무관)이면 합류는 NOT_AVAILABLE, SNS 열람에서 빠지고, 해제하면 다시 합류된다.
-- 차단 쓰기는 본인 blocker_id만, 목록은 list_my_blocks(내가 차단한 사람의 first name만).
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
-- 시드의 가상 숙소·장소(고정 id). 시드 없는 DB에서도 트랜잭션 안에서 만들고 끝에 롤백한다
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

-- a: 호스트(차단하는 사람), b: 차단당하는 사람, c: 제3자
INSERT INTO auth.users (id, aud, role, email) VALUES
  ('00000000-0000-4000-a000-0000000000b1', 'authenticated', 'authenticated', 'blk1@test.local'),
  ('00000000-0000-4000-a000-0000000000b2', 'authenticated', 'authenticated', 'blk2@test.local'),
  ('00000000-0000-4000-a000-0000000000b3', 'authenticated', 'authenticated', 'blk3@test.local');
UPDATE users SET nationality = 'US', age_group = '30s', gender = 'female', languages = '{en}',
                 adult_confirmed_at = NOW(), legal_version = legal_version(), is_onboarded = TRUE
 WHERE email LIKE 'blk%@test.local';
UPDATE users SET display_name = 'Mina Kim' WHERE id = '00000000-0000-4000-a000-0000000000b2';

-- a가 호스트이고 SNS 공개를 켠 모임(3일 뒤 18:00~19:30)
INSERT INTO social_links (user_id, platform, handle, verification)
VALUES ('00000000-0000-4000-a000-0000000000b1', 'instagram', 'blk_host', 'verified_manual');
INSERT INTO slots (id, host_id, category_code, venue_id, title, start_time, end_time,
                   min_participants, max_participants, cancel_deadline, checkin_method, confirm_deadline, venue_source)
SELECT '00000000-0000-4000-8000-0000000006b1', '00000000-0000-4000-a000-0000000000b1', 'dining_meal',
       '00000000-0000-4000-8000-000000000201', 'block-test', s, s + INTERVAL '90 minutes',
       2, 6, s - INTERVAL '2 hours', 'venue_qr', s - INTERVAL '1 hour', 'partner'
  FROM (SELECT date_trunc('day', NOW()) + INTERVAL '3 days 18 hours' AS s) t;
INSERT INTO participants (slot_id, user_id, role, share_social, during)
SELECT id, host_id, 'host', TRUE, tstzrange(start_time, end_time) FROM slots WHERE id = '00000000-0000-4000-8000-0000000006b1';

-- 1. a가 b를 차단(본인 blocker_id)
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-0000000000b1');
SELECT lives_ok(
  $$INSERT INTO blocks (blocker_id, blocked_id) VALUES (auth.uid(), '00000000-0000-4000-a000-0000000000b2')$$,
  '본인 차단 추가');
SELECT throws_ok(
  $$INSERT INTO blocks (blocker_id, blocked_id) VALUES (auth.uid(), auth.uid())$$,
  '23514', NULL, '나 자신은 차단할 수 없다');
SELECT results_eq(
  $$SELECT out_user_id, out_first_name FROM list_my_blocks()$$,
  $$VALUES ('00000000-0000-4000-a000-0000000000b2'::UUID, 'Mina'::TEXT)$$,
  '목록은 first name만');

-- 2. 다른 사람 이름으로 차단하거나 남의 차단을 지울 수 없다
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-0000000000b3');
SELECT throws_ok(
  $$INSERT INTO blocks (blocker_id, blocked_id) VALUES ('00000000-0000-4000-a000-0000000000b1', '00000000-0000-4000-a000-0000000000b3')$$,
  '42501', NULL, '남의 이름으로 차단 불가(RLS)');
SELECT is_empty($$SELECT 1 FROM blocks$$, '남의 차단 행은 보이지 않는다');
SELECT is_empty($$SELECT * FROM list_my_blocks()$$, '내 목록에는 남의 차단이 없다');
DELETE FROM blocks WHERE blocker_id = '00000000-0000-4000-a000-0000000000b1';
SELECT tests.act_as('postgres');
SELECT is((SELECT count(*)::INT FROM blocks), 1, '남의 차단은 지워지지 않는다');

-- 3. 비로그인은 목록 함수를 실행할 수 없다
SELECT tests.act_as('anon');
SELECT throws_ok($$SELECT * FROM list_my_blocks()$$, '42501', NULL, 'anon 실행 불가');

-- 4. 차단당한 b가 a의 모임에 합류하면 NOT_AVAILABLE(사유 비노출), 호스트 SNS도 보이지 않는다
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-0000000000b2');
SELECT is(join_slot('00000000-0000-4000-8000-0000000006b1', FALSE, FALSE),
          '{"ok": false, "code": "NOT_AVAILABLE"}'::JSONB, '차단 관계면 NOT_AVAILABLE');
SELECT is_empty($$SELECT * FROM get_slot_social_links('00000000-0000-4000-8000-0000000006b1')$$,
                '차단 관계면 호스트 SNS가 보이지 않는다');
SELECT is_empty($$SELECT * FROM list_my_blocks()$$, '차단당한 쪽 목록에는 나타나지 않는다');

-- 제3자 c는 호스트 SNS를 본다(공개 켬)
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-0000000000b3');
SELECT isnt_empty($$SELECT * FROM get_slot_social_links('00000000-0000-4000-8000-0000000006b1')$$,
                  '차단 관계가 아니면 호스트 SNS가 보인다');

-- 5. a가 차단을 해제하면 b가 합류된다
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-0000000000b1');
SELECT lives_ok(
  $$DELETE FROM blocks WHERE blocker_id = auth.uid() AND blocked_id = '00000000-0000-4000-a000-0000000000b2'$$,
  '본인 차단 해제');
SELECT is_empty($$SELECT * FROM list_my_blocks()$$, '해제 후 목록이 비었다');
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-0000000000b2');
SELECT is(join_slot('00000000-0000-4000-8000-0000000006b1', FALSE, FALSE)->>'ok', 'true', '해제 후 합류된다');

-- 불변식(01 6절, JT-902): 이 파일에서 만든 모임 기준
RESET ROLE;
\ir ../helpers/invariants.psql
SELECT is_empty($$SELECT * FROM tests.invariant_violations()$$, '불변식: 이 파일의 모임');

SELECT * FROM finish();
ROLLBACK;
