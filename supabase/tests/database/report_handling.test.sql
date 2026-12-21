-- JT-802 신고 처리(admin_set_report_status)와 처리 칸 가시성 검증 (pgTAP). 끝에 롤백한다.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;

SELECT no_plan();

-- r1: 신고자, r2: 신고 대상, op: 운영자, ex: 회수된 운영자
INSERT INTO auth.users (id, aud, role, email) VALUES
  ('00000000-0000-4000-a000-0000000000d1', 'authenticated', 'authenticated', 'r1@test.local'),
  ('00000000-0000-4000-a000-0000000000d2', 'authenticated', 'authenticated', 'r2@test.local'),
  ('00000000-0000-4000-a000-0000000000d3', 'authenticated', 'authenticated', 'op@test.local'),
  ('00000000-0000-4000-a000-0000000000d4', 'authenticated', 'authenticated', 'ex@test.local');
INSERT INTO operators (user_id) VALUES ('00000000-0000-4000-a000-0000000000d3');
INSERT INTO operators (user_id, revoked_at) VALUES ('00000000-0000-4000-a000-0000000000d4', NOW());
INSERT INTO reports (id, reporter_id, target_user_id, reason, detail) VALUES
  ('00000000-0000-4000-a000-0000000000e1', '00000000-0000-4000-a000-0000000000d1', '00000000-0000-4000-a000-0000000000d2', 'spam', 'ads'),
  ('00000000-0000-4000-a000-0000000000e2', '00000000-0000-4000-a000-0000000000d1', '00000000-0000-4000-a000-0000000000d2', 'harassment', NULL);

CREATE FUNCTION pg_temp.act_as(p_role TEXT, p_sub UUID) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims',
    CASE WHEN p_sub IS NULL THEN json_build_object('role', p_role) ELSE json_build_object('sub', p_sub, 'role', p_role) END::TEXT, TRUE);
  PERFORM set_config('role', p_role, TRUE);
END $$;

-- 1. 클라이언트는 호출할 수 없다
SELECT pg_temp.act_as('authenticated', '00000000-0000-4000-a000-0000000000d3');
SELECT throws_ok($$SELECT admin_set_report_status('00000000-0000-4000-a000-0000000000e1', auth.uid(), 'new', 'reviewing')$$,
  '42501', NULL, 'authenticated(운영자 본인이어도): 호출 불가');
SELECT throws_ok($$UPDATE reports SET status = 'resolved'$$, '42501', NULL, 'authenticated: 상태 직접 수정 불가');

-- 2. 운영자 확인과 입력 검사
SELECT pg_temp.act_as('service_role', NULL);
SELECT is(admin_set_report_status('00000000-0000-4000-a000-0000000000e1', '00000000-0000-4000-a000-0000000000d1', 'new', 'reviewing') ->> 'code',
  'NOT_OPERATOR', '운영자가 아닌 id 거부');
SELECT is(admin_set_report_status('00000000-0000-4000-a000-0000000000e1', '00000000-0000-4000-a000-0000000000d4', 'new', 'reviewing') ->> 'code',
  'NOT_OPERATOR', '회수된 운영자 거부');
SELECT is(admin_set_report_status('00000000-0000-4000-a000-0000000000e1', '00000000-0000-4000-a000-0000000000d3', 'new', 'new') ->> 'code',
  'INVALID_INPUT', 'new로는 바꿀 수 없다');
SELECT is(admin_set_report_status('00000000-0000-4000-a000-0000000000e1', '00000000-0000-4000-a000-0000000000d3', 'new', 'reviewing', repeat('a', 501)) ->> 'code',
  'INVALID_INPUT', '메모 501자 거부');
SELECT is(admin_set_report_status(gen_random_uuid(), '00000000-0000-4000-a000-0000000000d3', 'new', 'reviewing') ->> 'code',
  'REPORT_NOT_FOUND', '없는 신고');

-- 3. 전이: new → reviewing(메모) → resolved(메모 유지) → reviewing(다시 열기) → dismissed(메모 지움)
SELECT is(admin_set_report_status('00000000-0000-4000-a000-0000000000e1', '00000000-0000-4000-a000-0000000000d3', 'new', 'reviewing', '  checking  '),
  '{"ok": true, "status": "reviewing"}'::JSONB, 'new → reviewing');
SELECT is((SELECT row(status, handled_by, resolution_note)::TEXT FROM reports WHERE id = '00000000-0000-4000-a000-0000000000e1'),
  row('reviewing', '00000000-0000-4000-a000-0000000000d3'::UUID, 'checking')::TEXT, '처리자 기록, 메모 앞뒤 공백 제거');
SELECT is(admin_set_report_status('00000000-0000-4000-a000-0000000000e1', '00000000-0000-4000-a000-0000000000d3', 'new', 'resolved') ->> 'code',
  'REPORT_STALE', '화면의 상태가 낡으면 거부');
SELECT is(admin_set_report_status('00000000-0000-4000-a000-0000000000e1', '00000000-0000-4000-a000-0000000000d3', 'reviewing', 'reviewing') ->> 'code',
  'INVALID_TRANSITION', '같은 상태로는 못 바꾼다');
SELECT is(admin_set_report_status('00000000-0000-4000-a000-0000000000e1', '00000000-0000-4000-a000-0000000000d3', 'reviewing', 'resolved') ->> 'status',
  'resolved', 'reviewing → resolved');
SELECT is((SELECT resolution_note FROM reports WHERE id = '00000000-0000-4000-a000-0000000000e1'), 'checking', '메모 NULL이면 유지');
SELECT is(admin_set_report_status('00000000-0000-4000-a000-0000000000e1', '00000000-0000-4000-a000-0000000000d3', 'resolved', 'dismissed') ->> 'code',
  'INVALID_TRANSITION', '종결끼리는 바로 못 바꾼다');
SELECT is(admin_set_report_status('00000000-0000-4000-a000-0000000000e1', '00000000-0000-4000-a000-0000000000d3', 'resolved', 'reviewing') ->> 'status',
  'reviewing', '종결 → 다시 열기');
SELECT is(admin_set_report_status('00000000-0000-4000-a000-0000000000e1', '00000000-0000-4000-a000-0000000000d3', 'reviewing', 'dismissed', '   ') ->> 'status',
  'dismissed', 'reviewing → dismissed');
SELECT is((SELECT resolution_note FROM reports WHERE id = '00000000-0000-4000-a000-0000000000e1'), NULL, '공백 메모는 지운다');
SELECT is(admin_set_report_status('00000000-0000-4000-a000-0000000000e2', '00000000-0000-4000-a000-0000000000d3', 'new', 'dismissed') ->> 'status',
  'dismissed', 'new → dismissed 바로(건너뛰기)');

-- 4. 신고자는 본인 신고를 읽지만 처리 칸(메모·처리자)은 못 읽는다
SELECT pg_temp.act_as('authenticated', '00000000-0000-4000-a000-0000000000d1');
SELECT is((SELECT count(*)::INT FROM reports), 2, '신고자: 본인 신고 2건');
SELECT is((SELECT status FROM reports WHERE id = '00000000-0000-4000-a000-0000000000e2'), 'dismissed', '신고자: 상태는 보인다');
SELECT throws_ok($$SELECT resolution_note FROM reports$$, '42501', NULL, '신고자: 메모 읽기 불가');
SELECT throws_ok($$SELECT handled_by FROM reports$$, '42501', NULL, '신고자: 처리자 읽기 불가');
SELECT pg_temp.act_as('authenticated', '00000000-0000-4000-a000-0000000000d2');
SELECT is((SELECT count(*)::INT FROM reports), 0, '신고 대상은 신고를 볼 수 없다');
SELECT pg_temp.act_as('anon', NULL);
SELECT throws_ok($$SELECT id FROM reports$$, '42501', NULL, 'anon: 읽기 불가');

SELECT * FROM finish();
ROLLBACK;
