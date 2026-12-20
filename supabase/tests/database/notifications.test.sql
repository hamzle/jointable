-- JT-601 알림 쓰기 범위 검증 (pgTAP): 클라이언트는 본인 알림의 read_at만 바꿀 수 있다. 끝에 롤백한다.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;

SELECT no_plan();

INSERT INTO auth.users (id, aud, role, email) VALUES
  ('00000000-0000-4000-a000-0000000000f1', 'authenticated', 'authenticated', 'f1@test.local'),
  ('00000000-0000-4000-a000-0000000000f2', 'authenticated', 'authenticated', 'f2@test.local');
INSERT INTO notifications (id, user_id, type, payload) VALUES
  ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-a000-0000000000f1', 'slot_confirmed', '{"slot_id":"00000000-0000-4000-8000-000000000001"}'),
  ('00000000-0000-4000-8000-0000000000f2', '00000000-0000-4000-a000-0000000000f2', 'slot_confirmed', '{}');

SET LOCAL role authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-a000-0000000000f1', 'role', 'authenticated')::TEXT, TRUE);

-- 1. 본인 알림의 read_at은 바꿀 수 있다
UPDATE notifications SET read_at = NOW() WHERE read_at IS NULL;
SELECT isnt((SELECT read_at FROM notifications WHERE id = '00000000-0000-4000-8000-0000000000f1'), NULL, '본인 read_at 갱신');

-- 2. 다른 칸은 바꿀 수 없다(칸 단위 GRANT)
SELECT throws_ok($$UPDATE notifications SET type = 'reminder'$$, '42501', NULL, 'type 변경 차단');
SELECT throws_ok($$UPDATE notifications SET payload = '{}'$$, '42501', NULL, 'payload 변경 차단');
SELECT throws_ok($$INSERT INTO notifications (user_id, type) VALUES (auth.uid(), 'reminder')$$, '42501', NULL, '추가 차단');
SELECT throws_ok($$DELETE FROM notifications$$, '42501', NULL, '삭제 차단');

-- 3. 다른 사람 알림은 읽음 처리되지 않는다(RLS)
RESET role;
SELECT is((SELECT read_at FROM notifications WHERE id = '00000000-0000-4000-8000-0000000000f2'), NULL, '다른 사용자 알림은 그대로');
SELECT is((SELECT type FROM notifications WHERE id = '00000000-0000-4000-8000-0000000000f1'), 'slot_confirmed', '본인 알림 type 그대로');

-- 불변식(01 6절, JT-902): 이 파일에서 만든 모임 기준
RESET ROLE;
\ir ../helpers/invariants.psql
SELECT is_empty($$SELECT * FROM tests.invariant_violations()$$, '불변식: 이 파일의 모임');

SELECT * FROM finish();
ROLLBACK;
