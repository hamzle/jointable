-- JT-807 제휴 장소·혜택·QR 키·직원 PIN 관리(admin_save_venue, admin_rotate_venue_qr, admin_set_staff_pin,
-- admin_save_benefit) 검증 (pgTAP). 끝에 롤백한다.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;
-- 시드의 가상 숙소·장소(고정 id). 시드 없는 DB에서도 트랜잭션 안에서 만들고 끝에 롤백한다
\ir ../helpers/seed-fixture.psql

SELECT no_plan();

-- v1: 운영자, v2: 회수된 운영자, v3: 일반 사용자
INSERT INTO auth.users (id, aud, role, email)
SELECT ('00000000-0000-4000-a000-0000000007b' || n)::UUID, 'authenticated', 'authenticated', 'v' || n || '@test.local'
  FROM generate_series(1, 3) n;
INSERT INTO operators (user_id) VALUES ('00000000-0000-4000-a000-0000000007b1');
INSERT INTO operators (user_id, revoked_at) VALUES ('00000000-0000-4000-a000-0000000007b2', NOW());

CREATE TEMP TABLE ids (k TEXT PRIMARY KEY, v UUID);

CREATE FUNCTION pg_temp.save(p_operator UUID, p_name TEXT, p_url TEXT, p_max INT, p_active BOOLEAN, p_id UUID DEFAULT NULL)
RETURNS JSONB LANGUAGE sql AS $$
  SELECT admin_save_venue(p_operator, p_name, 'Test Place', 'restaurant', 'hongdae', '  Seoul Mapo-gu  ',
                          37.55, 126.92, p_url, p_max, p_active, p_id)
$$;

-- ---------------------------------------------------------------------
-- 1. 장소 만들기
-- ---------------------------------------------------------------------
SELECT is(pg_temp.save('00000000-0000-4000-a000-0000000007b3', '테스트', NULL, 2, true)->>'code', 'NOT_OPERATOR', '일반 사용자: NOT_OPERATOR');
SELECT is(pg_temp.save('00000000-0000-4000-a000-0000000007b2', '테스트', NULL, 2, true)->>'code', 'NOT_OPERATOR', '회수된 운영자: NOT_OPERATOR');
SELECT is(pg_temp.save(NULL, '테스트', NULL, 2, true)->>'code', 'NOT_OPERATOR', '운영자 없음: NOT_OPERATOR');

SELECT is(pg_temp.save('00000000-0000-4000-a000-0000000007b1', '   ', NULL, 2, true)->>'code', 'INVALID_INPUT', '빈 이름: INVALID_INPUT');
SELECT is(pg_temp.save('00000000-0000-4000-a000-0000000007b1', repeat('가', 101), NULL, 2, true)->>'code', 'INVALID_INPUT', '101자 이름: INVALID_INPUT');
SELECT is(pg_temp.save('00000000-0000-4000-a000-0000000007b1', '테스트', 'http://example.com', 2, true)->>'code', 'INVALID_INPUT', 'http 주소: INVALID_INPUT');
SELECT is(pg_temp.save('00000000-0000-4000-a000-0000000007b1', '테스트', 'javascript:alert(1)', 2, true)->>'code', 'INVALID_INPUT', 'javascript 주소: INVALID_INPUT');
SELECT is(pg_temp.save('00000000-0000-4000-a000-0000000007b1', '테스트', NULL, 0, true)->>'code', 'INVALID_INPUT', '동시 모임 0: INVALID_INPUT');
SELECT is(pg_temp.save('00000000-0000-4000-a000-0000000007b1', '테스트', NULL, 21, true)->>'code', 'INVALID_INPUT', '동시 모임 21: INVALID_INPUT');
SELECT is(admin_save_venue('00000000-0000-4000-a000-0000000007b1', '테스트', NULL, 'castle', 'hongdae', 'x', 37.5, 126.9, NULL, 2, true)->>'code',
          'INVALID_INPUT', '모르는 장소 종류: INVALID_INPUT');
SELECT is(admin_save_venue('00000000-0000-4000-a000-0000000007b1', '테스트', NULL, 'restaurant', 'nowhere', 'x', 37.5, 126.9, NULL, 2, true)->>'code',
          'INVALID_INPUT', '모르는 지역: INVALID_INPUT');
SELECT is(admin_save_venue('00000000-0000-4000-a000-0000000007b1', '테스트', NULL, 'restaurant', 'hongdae', 'x', 91, 126.9, NULL, 2, true)->>'code',
          'INVALID_INPUT', '위도 범위 밖: INVALID_INPUT');

INSERT INTO ids SELECT 'venue', (pg_temp.save('00000000-0000-4000-a000-0000000007b1', '  테스트 식당 ', 'https://example.com/menu', 3, true)->>'venue_id')::UUID;
SELECT isnt((SELECT v FROM ids WHERE k = 'venue'), NULL, '만들기 성공: venue_id');
SELECT results_eq(
  $$SELECT source, verification_status, is_partner, name_ko, address, official_url, max_concurrent_slots, active
      FROM venues WHERE id = (SELECT v FROM ids WHERE k = 'venue')$$,
  $$VALUES ('partner'::TEXT, 'approved'::TEXT, true, '테스트 식당'::TEXT, 'Seoul Mapo-gu'::TEXT, 'https://example.com/menu'::TEXT, 3, true)$$,
  '만든 장소: 제휴, 승인, 공백 제거');
SELECT ok((SELECT qr_secret ~ '^[0-9a-f]{64}$' AND staff_pin_hash IS NULL FROM venue_secrets WHERE venue_id = (SELECT v FROM ids WHERE k = 'venue')),
          '만들 때 QR 서명 키(32바이트)가 생기고 PIN은 비어 있다');

-- ---------------------------------------------------------------------
-- 2. 장소 고치기·비활성화
-- ---------------------------------------------------------------------
SELECT is(pg_temp.save('00000000-0000-4000-a000-0000000007b1', '바뀐 이름', NULL, 1, true, gen_random_uuid())->>'code', 'VENUE_NOT_FOUND', '없는 장소: VENUE_NOT_FOUND');
SELECT is(pg_temp.save('00000000-0000-4000-a000-0000000007b1', '바뀐 이름', NULL, 1, true, '00000000-0000-4000-8000-000000000301')->>'code', 'VENUE_NOT_FOUND',
          '비제휴(curated) 장소: VENUE_NOT_FOUND');
SELECT is((SELECT name_ko FROM venues WHERE id = '00000000-0000-4000-8000-000000000301'), '망원 국수집', '비제휴 장소는 바뀌지 않는다');

-- 끝나지 않은 모임 1개(시드 사용자 호스트 없이 직접 넣는다)
INSERT INTO slots (id, host_id, category_code, venue_id, title, start_time, end_time, min_participants, max_participants,
                   cancel_deadline, checkin_method, confirm_deadline, venue_source)
SELECT '00000000-0000-4000-a000-0000000007a1', '00000000-0000-4000-a000-0000000007b3', 'dining_meal', v, 'va-1',
       NOW() + INTERVAL '1 day', NOW() + INTERVAL '1 day 90 minutes', 2, 6,
       NOW() + INTERVAL '22 hours', 'venue_qr', NOW() + INTERVAL '23 hours', 'partner'
  FROM ids WHERE k = 'venue';

SELECT is(pg_temp.save('00000000-0000-4000-a000-0000000007b1', '바뀐 이름', NULL, 1, false, (SELECT v FROM ids WHERE k = 'venue')),
          jsonb_build_object('ok', true, 'venue_id', (SELECT v FROM ids WHERE k = 'venue'), 'created', false, 'upcoming_tables', 1),
          '비활성화 성공: 끝나지 않은 모임 수를 돌려준다');
SELECT results_eq(
  $$SELECT name_ko, official_url, max_concurrent_slots, active FROM venues WHERE id = (SELECT v FROM ids WHERE k = 'venue')$$,
  $$VALUES ('바뀐 이름'::TEXT, NULL::TEXT, 1, false)$$,
  '고친 값이 저장된다(빈 주소는 NULL)');
SELECT is((SELECT status FROM slots WHERE id = '00000000-0000-4000-a000-0000000007a1'), 'open', '비활성화해도 기존 모임은 그대로');

-- ---------------------------------------------------------------------
-- 3. QR 서명 키 재발급
-- ---------------------------------------------------------------------
CREATE TEMP TABLE old_secret AS SELECT qr_secret FROM venue_secrets WHERE venue_id = (SELECT v FROM ids WHERE k = 'venue');
SELECT is(admin_rotate_venue_qr((SELECT v FROM ids WHERE k = 'venue'), '00000000-0000-4000-a000-0000000007b3')->>'code', 'NOT_OPERATOR', '재발급: 일반 사용자 거부');
SELECT is(admin_rotate_venue_qr(NULL, '00000000-0000-4000-a000-0000000007b1')->>'code', 'INVALID_INPUT', '재발급: 장소 없음 INVALID_INPUT');
SELECT is(admin_rotate_venue_qr('00000000-0000-4000-8000-000000000301', '00000000-0000-4000-a000-0000000007b1')->>'code', 'VENUE_NOT_FOUND',
          '재발급: 비제휴 장소 거부');
SELECT is(admin_rotate_venue_qr((SELECT v FROM ids WHERE k = 'venue'), '00000000-0000-4000-a000-0000000007b1'), '{"ok": true}'::JSONB, '재발급 성공');
SELECT ok((SELECT s.qr_secret <> o.qr_secret AND s.qr_secret ~ '^[0-9a-f]{64}$'
             FROM venue_secrets s, old_secret o WHERE s.venue_id = (SELECT v FROM ids WHERE k = 'venue')),
          '재발급하면 키가 바뀐다');

-- ---------------------------------------------------------------------
-- 4. 직원 PIN 해시
-- ---------------------------------------------------------------------
SELECT is(admin_set_staff_pin((SELECT v FROM ids WHERE k = 'venue'), '00000000-0000-4000-a000-0000000007b2',
          'scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA')->>'code', 'NOT_OPERATOR', 'PIN: 회수된 운영자 거부');
SELECT is(admin_set_staff_pin((SELECT v FROM ids WHERE k = 'venue'), '00000000-0000-4000-a000-0000000007b1', '123456')->>'code', 'INVALID_INPUT',
          'PIN 원문은 거부(해시 형식만)');
SELECT is(admin_set_staff_pin(gen_random_uuid(), '00000000-0000-4000-a000-0000000007b1',
          'scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA')->>'code', 'VENUE_NOT_FOUND', 'PIN: 없는 장소');
SELECT is(admin_set_staff_pin((SELECT v FROM ids WHERE k = 'venue'), '00000000-0000-4000-a000-0000000007b1',
          'scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'), '{"ok": true}'::JSONB, 'PIN 저장 성공');
SELECT is((SELECT staff_pin_hash FROM venue_secrets WHERE venue_id = (SELECT v FROM ids WHERE k = 'venue')),
          'scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', 'PIN 해시가 저장된다');
SELECT ok((SELECT qr_secret <> '' FROM venue_secrets WHERE venue_id = (SELECT v FROM ids WHERE k = 'venue')), 'PIN 저장은 QR 키를 건드리지 않는다');

-- ---------------------------------------------------------------------
-- 5. 혜택
-- ---------------------------------------------------------------------
SELECT is(admin_save_benefit((SELECT v FROM ids WHERE k = 'venue'), '00000000-0000-4000-a000-0000000007b3', '{"en":"Free drink","ko":"음료 무료"}', 4, true, NULL, NULL)->>'code',
          'NOT_OPERATOR', '혜택: 일반 사용자 거부');
SELECT is(admin_save_benefit((SELECT v FROM ids WHERE k = 'venue'), '00000000-0000-4000-a000-0000000007b1', t::JSONB, 4, true, NULL, NULL)->>'code',
          'INVALID_INPUT', '혜택 문구 거부: ' || t)
  FROM unnest(ARRAY['{"en":"Free drink"}', '{"en":"Free","ko":"  "}', '{"en":"Free","ko":"무료","fr":"Gratuit"}',
                    '{"en":"Free","ko":1}', '["en"]', '"text"']) t;
SELECT is(admin_save_benefit((SELECT v FROM ids WHERE k = 'venue'), '00000000-0000-4000-a000-0000000007b1', '{"en":"Free","ko":"무료"}', 0, true, NULL, NULL)->>'code',
          'INVALID_INPUT', '혜택 기준 인원 0 거부');
SELECT is(admin_save_benefit((SELECT v FROM ids WHERE k = 'venue'), '00000000-0000-4000-a000-0000000007b1', '{"en":"Free","ko":"무료"}', 4, true, NOW() + INTERVAL '1 day', NOW())->>'code', 'INVALID_INPUT', '혜택 기간 시작 >= 끝 거부');
SELECT is(admin_save_benefit('00000000-0000-4000-8000-000000000301', '00000000-0000-4000-a000-0000000007b1', '{"en":"Free","ko":"무료"}', 4, true, NULL, NULL)->>'code',
          'VENUE_NOT_FOUND', '비제휴 장소 혜택 거부');

INSERT INTO ids SELECT 'benefit', (admin_save_benefit((SELECT v FROM ids WHERE k = 'venue'), '00000000-0000-4000-a000-0000000007b1',
  '{"en":" Free drink ","ko":"음료 무료","ja":"ドリンク無料"}', 4, true, NULL, NOW() + INTERVAL '30 days')->>'benefit_id')::UUID;
SELECT isnt((SELECT v FROM ids WHERE k = 'benefit'), NULL, '혜택 만들기 성공');
SELECT is((SELECT benefit_text FROM venue_benefits WHERE id = (SELECT v FROM ids WHERE k = 'benefit')),
          '{"en":"Free drink","ko":"음료 무료","ja":"ドリンク無料"}'::JSONB, '혜택 문구는 공백을 지워 저장');

SELECT is(admin_save_benefit('00000000-0000-4000-8000-000000000201', '00000000-0000-4000-a000-0000000007b1', '{"en":"Free","ko":"무료"}', 4, true, NULL, NULL,
          (SELECT v FROM ids WHERE k = 'benefit'))->>'code', 'BENEFIT_NOT_FOUND', '다른 장소로 옮기기: BENEFIT_NOT_FOUND');
SELECT is(admin_save_benefit((SELECT v FROM ids WHERE k = 'venue'), '00000000-0000-4000-a000-0000000007b1', '{"en":"Free","ko":"무료"}', 4, true, NULL, NULL,
          gen_random_uuid())->>'code', 'BENEFIT_NOT_FOUND', '없는 혜택: BENEFIT_NOT_FOUND');
SELECT is(admin_save_benefit((SELECT v FROM ids WHERE k = 'venue'), '00000000-0000-4000-a000-0000000007b1', '{"en":"Free dessert","ko":"디저트 무료"}', 3, false, NULL, NULL,
          (SELECT v FROM ids WHERE k = 'benefit'))->>'created', 'false', '혜택 고치기 성공');
SELECT results_eq(
  $$SELECT benefit_text, min_checked_in, valid_to, active FROM venue_benefits WHERE id = (SELECT v FROM ids WHERE k = 'benefit')$$,
  $$VALUES ('{"en":"Free dessert","ko":"디저트 무료"}'::JSONB, 3, NULL::TIMESTAMPTZ, false)$$,
  '고친 혜택: 문구 전체 교체, 기간 지움, 비활성');

-- ---------------------------------------------------------------------
-- 6. 클라이언트는 쓸 수 없다(직접 쓰기·함수 호출 모두)
-- ---------------------------------------------------------------------
SELECT set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-a000-0000000007b1', 'role', 'authenticated')::TEXT, TRUE);
SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT admin_rotate_venue_qr(gen_random_uuid(), auth.uid())$$, '42501', NULL, '운영자 계정이라도 클라이언트로는 호출 불가');
SELECT throws_ok($$UPDATE venues SET max_concurrent_slots = 9 WHERE id IS NOT NULL$$, '42501', NULL, '클라이언트 venues 직접 수정 불가');
SELECT is_empty($$SELECT * FROM venue_secrets$$, '클라이언트는 venue_secrets 행을 볼 수 없다(RLS, 정책 없음)');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
