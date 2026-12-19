-- JT-602 신고 쓰기 범위 검증 (pgTAP). 끝에 롤백한다.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;

SELECT no_plan();

INSERT INTO auth.users (id, aud, role, email) VALUES
  ('00000000-0000-4000-a000-0000000000e1', 'authenticated', 'authenticated', 'e1@test.local'),
  ('00000000-0000-4000-a000-0000000000e2', 'authenticated', 'authenticated', 'e2@test.local');

SET LOCAL role authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-a000-0000000000e1', 'role', 'authenticated')::TEXT, TRUE);

-- 1. 본인 신고는 들어가고 상태는 new
SELECT lives_ok(
  $$INSERT INTO reports (reporter_id, target_user_id, reason, detail)
    VALUES (auth.uid(), '00000000-0000-4000-a000-0000000000e2', 'sns_misuse', 'kept messaging me')$$,
  '본인 신고 추가');
SELECT is((SELECT status FROM reports WHERE reporter_id = auth.uid()), 'new', '상태는 new');

-- 2. 상태를 직접 넣을 수 없다(칸 단위 GRANT)
SELECT throws_ok(
  $$INSERT INTO reports (reporter_id, reason, status) VALUES (auth.uid(), 'spam', 'resolved')$$,
  '42501', NULL, 'status 지정 차단');
SELECT throws_ok(
  $$INSERT INTO reports (id, reporter_id, reason) VALUES (gen_random_uuid(), auth.uid(), 'spam')$$,
  '42501', NULL, 'id 지정 차단');

-- 3. 다른 사람 이름으로는 신고할 수 없다(RLS)
SELECT throws_ok(
  $$INSERT INTO reports (reporter_id, reason) VALUES ('00000000-0000-4000-a000-0000000000e2', 'spam')$$,
  '42501', NULL, '다른 reporter_id 차단');

-- 4. 사유는 CHECK 값만, 자유 입력은 500자까지
SELECT throws_ok($$INSERT INTO reports (reporter_id, reason) VALUES (auth.uid(), 'rude')$$, '23514', NULL, '모르는 사유 차단');
SELECT lives_ok($$INSERT INTO reports (reporter_id, reason, detail) VALUES (auth.uid(), 'other', repeat('a', 500))$$, '500자 허용');
SELECT throws_ok($$INSERT INTO reports (reporter_id, reason, detail) VALUES (auth.uid(), 'other', repeat('a', 501))$$, '23514', NULL, '501자 차단');

-- 5. 신고는 고치거나 지울 수 없다
SELECT throws_ok($$UPDATE reports SET status = 'resolved'$$, '42501', NULL, '수정 차단');
SELECT throws_ok($$DELETE FROM reports$$, '42501', NULL, '삭제 차단');

RESET role;
SELECT * FROM finish();
ROLLBACK;
