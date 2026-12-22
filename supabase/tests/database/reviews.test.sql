-- JT-604 리뷰 회귀 테스트 (01 BR-24, 02 2.13·2.14). 끝에 롤백한다.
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

-- p_end_ago: 종료가 얼마 전인지. 호스트 h, 체크인 게스트 g1·g2, 노쇼 게스트 n
CREATE FUNCTION tests.slot(p_id UUID, p_end_ago INTERVAL, p_status TEXT DEFAULT 'completed') RETURNS VOID
LANGUAGE plpgsql AS $$
DECLARE
  v_end   TIMESTAMPTZ := NOW() - p_end_ago;
  v_start TIMESTAMPTZ := v_end - INTERVAL '90 minutes';
BEGIN
  INSERT INTO slots (id, host_id, category_code, venue_id, title, start_time, end_time, status,
                     min_participants, max_participants, cancel_deadline, checkin_method, confirm_deadline, venue_source)
  VALUES (p_id, '00000000-0000-4000-a000-0000000000c1', 'dining_meal', '00000000-0000-4000-8000-000000000201',
          'review-' || p_id, v_start, v_end, p_status, 2, 6, v_start - INTERVAL '2 hours', 'venue_qr',
          v_start - INTERVAL '1 hour', 'partner');
  INSERT INTO participants (slot_id, user_id, role, status, during)
  SELECT p_id, u, CASE WHEN u = '00000000-0000-4000-a000-0000000000c1' THEN 'host' ELSE 'guest' END, st,
         tstzrange(v_start, v_end)
    FROM (VALUES ('00000000-0000-4000-a000-0000000000c1'::UUID, 'checked_in'),
                 ('00000000-0000-4000-a000-0000000000c2'::UUID, 'checked_in'),
                 ('00000000-0000-4000-a000-0000000000c3'::UUID, 'checked_in'),
                 ('00000000-0000-4000-a000-0000000000c4'::UUID, 'no_show')) v(u, st);
  PERFORM refresh_slot_status(p_id);  -- 완료 전(confirmed) 모임의 인원도 맞춰 둔다(불변식 2)
END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA tests TO authenticated, anon;

INSERT INTO auth.users (id, aud, role, email)
SELECT ('00000000-0000-4000-a000-0000000000' || n)::UUID, 'authenticated', 'authenticated', 'rev' || n || '@test.local'
  FROM unnest(ARRAY['c1','c2','c3','c4']) n;
UPDATE users SET nationality = 'US', age_group = '30s', gender = 'female', languages = '{en}',
                 adult_confirmed_at = NOW(), legal_version = legal_version(), is_onboarded = TRUE
 WHERE email LIKE 'rev%@test.local';
UPDATE users SET display_name = 'Mina Park' WHERE id = '00000000-0000-4000-a000-0000000000c1';

-- 열린 모임(2시간 전 종료), 기한 지난 모임(8일 전), 취소된 모임, 아직 안 끝난 모임
SELECT tests.slot('00000000-0000-4000-8000-0000000007a1', INTERVAL '2 hours');
SELECT tests.slot('00000000-0000-4000-8000-0000000007a2', INTERVAL '8 days');
SELECT tests.slot('00000000-0000-4000-8000-0000000007a3', INTERVAL '30 hours', 'cancelled');
SELECT tests.slot('00000000-0000-4000-8000-0000000007a4', INTERVAL '-3 hours', 'confirmed');

-- 1. 평가할 사람: 열린 모임의 체크인한 다른 사람(호스트 먼저), first name만
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-0000000000c2');
SELECT results_eq(
  $$SELECT out_slot_id, out_user_id, out_first_name, out_role FROM list_my_review_targets()$$,
  $$VALUES ('00000000-0000-4000-8000-0000000007a1'::UUID, '00000000-0000-4000-a000-0000000000c1'::UUID, 'Mina'::TEXT, 'host'::TEXT),
           ('00000000-0000-4000-8000-0000000007a1'::UUID, '00000000-0000-4000-a000-0000000000c3'::UUID, 'Traveler'::TEXT, 'guest'::TEXT)$$,
  '기한 안 모임의 체크인한 다른 참가자만');

-- 2. 거절: 기한 후·취소·종료 전은 REVIEW_CLOSED, 노쇼 대상·나 자신·잘못된 별점·태그·중복은 INVALID_INPUT
SELECT is(submit_review('00000000-0000-4000-8000-0000000007a2',
          '[{"reviewee_id":"00000000-0000-4000-a000-0000000000c1","rating":5}]')->>'code', 'REVIEW_CLOSED', '기한 후');
SELECT is(submit_review('00000000-0000-4000-8000-0000000007a3',
          '[{"reviewee_id":"00000000-0000-4000-a000-0000000000c1","rating":5}]')->>'code', 'REVIEW_CLOSED', '취소된 모임');
SELECT is(submit_review('00000000-0000-4000-8000-0000000007a4',
          '[{"reviewee_id":"00000000-0000-4000-a000-0000000000c1","rating":5}]')->>'code', 'REVIEW_CLOSED', '종료 전');
SELECT is(submit_review('00000000-0000-4000-8000-0000000007a1', '[]')->>'code', 'INVALID_INPUT', '빈 목록');
SELECT is(submit_review('00000000-0000-4000-8000-0000000007a1',
          '[{"reviewee_id":"00000000-0000-4000-a000-0000000000c4","rating":4}]')->>'code', 'INVALID_INPUT', '노쇼 대상');
SELECT is(submit_review('00000000-0000-4000-8000-0000000007a1',
          '[{"reviewee_id":"00000000-0000-4000-a000-0000000000c2","rating":4}]')->>'code', 'INVALID_INPUT', '나 자신');
SELECT is(submit_review('00000000-0000-4000-8000-0000000007a1',
          '[{"reviewee_id":"00000000-0000-4000-a000-0000000000c1","rating":6}]')->>'code', 'INVALID_INPUT', '별점 범위');
SELECT is(submit_review('00000000-0000-4000-8000-0000000007a1',
          '[{"reviewee_id":"00000000-0000-4000-a000-0000000000c1","rating":5,"tags":["funny"]}]')->>'code', 'INVALID_INPUT', '모르는 태그');
SELECT is(submit_review('00000000-0000-4000-8000-0000000007a1',
          '[{"reviewee_id":"00000000-0000-4000-a000-0000000000c1","rating":5},{"reviewee_id":"00000000-0000-4000-a000-0000000000c1","rating":4}]')->>'code',
          'INVALID_INPUT', '같은 사람 두 번');
SELECT is(submit_review('00000000-0000-4000-8000-0000000007a1',
          '[{"reviewee_id":"not-a-uuid","rating":5}]')->>'code', 'INVALID_INPUT', '형식 오류');
SELECT is((SELECT count(*)::INT FROM reviews), 0, '거절되면 아무것도 저장되지 않는다');

-- 3. 노쇼한 사람은 쓸 수 없다
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-0000000000c4');
SELECT is(submit_review('00000000-0000-4000-8000-0000000007a1',
          '[{"reviewee_id":"00000000-0000-4000-a000-0000000000c1","rating":5}]')->>'code', 'NOT_JOINED', '노쇼 작성자');
SELECT is_empty($$SELECT * FROM list_my_review_targets()$$, '노쇼한 사람에게는 평가할 사람이 없다');

-- 4. 성공: 호스트만 평가(게스트는 건너뜀). 매너 점수 +0.2, 태그 중복 제거
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-0000000000c2');
SELECT is(submit_review('00000000-0000-4000-8000-0000000007a1',
          '[{"reviewee_id":"00000000-0000-4000-a000-0000000000c1","rating":5,"tags":["friendly","on_time","friendly"]}]'),
          '{"ok": true, "count": 1}'::JSONB, '리뷰 저장');
SELECT results_eq($$SELECT out_user_id FROM list_my_review_targets()$$,
                  $$VALUES ('00000000-0000-4000-a000-0000000000c3'::UUID)$$, '건너뛴 게스트는 남는다');
SELECT is(submit_review('00000000-0000-4000-8000-0000000007a1',
          '[{"reviewee_id":"00000000-0000-4000-a000-0000000000c1","rating":1}]')->>'code', 'ALREADY_REVIEWED', '같은 사람은 1회');
-- 나중에 남은 사람 평가(1점: −0.5, 부정 태그)
SELECT is(submit_review('00000000-0000-4000-8000-0000000007a1',
          '[{"reviewee_id":"00000000-0000-4000-a000-0000000000c3","rating":1,"tags":["late","rude"]}]')->>'ok', 'true', '남은 사람 평가');
SELECT is_empty($$SELECT * FROM list_my_review_targets()$$, '모두 평가하면 목록이 빈다');
SELECT is((SELECT count(*)::INT FROM reviews WHERE reviewer_id = auth.uid()), 2, '작성자는 자기 리뷰를 읽는다');

-- 5. 받은 사람은 개별 리뷰를 읽을 수 없고, 직접 쓰기도 막혀 있다
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-0000000000c1');
SELECT is_empty($$SELECT * FROM reviews$$, '받은 사람은 개별 리뷰를 볼 수 없다');
SELECT throws_ok(
  $$INSERT INTO reviews (slot_id, reviewer_id, reviewee_id, rating) VALUES
    ('00000000-0000-4000-8000-0000000007a1', auth.uid(), '00000000-0000-4000-a000-0000000000c2', 5)$$,
  '42501', NULL, '직접 insert 불가');

SELECT tests.act_as('anon');
SELECT throws_ok($$SELECT submit_review('00000000-0000-4000-8000-0000000007a1', '[]')$$, '42501', NULL, 'anon 실행 불가');
SELECT throws_ok($$SELECT * FROM list_my_review_targets()$$, '42501', NULL, 'anon 목록 불가');

SELECT tests.act_as('postgres');
SELECT is((SELECT manner_score FROM users WHERE id = '00000000-0000-4000-a000-0000000000c1'), 36.7::NUMERIC, '5점은 +0.2');
SELECT is((SELECT manner_score FROM users WHERE id = '00000000-0000-4000-a000-0000000000c3'), 36.0::NUMERIC, '1점은 −0.5');
SELECT is((SELECT tags FROM reviews WHERE reviewee_id = '00000000-0000-4000-a000-0000000000c1'),
          ARRAY['friendly','on_time']::TEXT[], '태그 중복 제거');

-- 6. 점수 범위 0.0~99.9
UPDATE users SET manner_score = 99.9 WHERE id = '00000000-0000-4000-a000-0000000000c3';
UPDATE users SET manner_score = 0.2 WHERE id = '00000000-0000-4000-a000-0000000000c1';
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-0000000000c3');
SELECT is(submit_review('00000000-0000-4000-8000-0000000007a1',
          '[{"reviewee_id":"00000000-0000-4000-a000-0000000000c1","rating":1}]')->>'ok', 'true', '하한 테스트');
SELECT tests.act_as('authenticated', '00000000-0000-4000-a000-0000000000c1');
SELECT is(submit_review('00000000-0000-4000-8000-0000000007a1',
          '[{"reviewee_id":"00000000-0000-4000-a000-0000000000c3","rating":5}]')->>'ok', 'true', '상한 테스트');
SELECT tests.act_as('postgres');
SELECT is((SELECT manner_score FROM users WHERE id = '00000000-0000-4000-a000-0000000000c1'), 0.0::NUMERIC, '0 아래로 내려가지 않는다');
SELECT is((SELECT manner_score FROM users WHERE id = '00000000-0000-4000-a000-0000000000c3'), 99.9::NUMERIC, '99.9를 넘지 않는다');

-- 불변식(01 6절, JT-902): 이 파일에서 만든 모임 기준
RESET ROLE;
\ir ../helpers/invariants.psql
SELECT is_empty($$SELECT * FROM tests.invariant_violations()$$, '불변식: 이 파일의 모임');

SELECT * FROM finish();
ROLLBACK;
