-- =====================================================================
-- JoinTable 로컬 개발용 시드 (supabase db reset 때 마이그레이션 다음에 적용)
-- - 지역(areas)과 카테고리(activity_categories)는 마이그레이션이 넣는다. 여기서는 넣지 않는다.
-- - 숙소·장소 이름은 모두 가상이다. 실제 점포가 아니다.
-- - 테스트 사용자는 시드에 넣지 않고 테스트 헬퍼가 만든다(JT-004).
-- - id는 테스트에서 참조할 수 있게 고정값을 쓴다.
-- - 아래 본문은 supabase/tests/helpers/seed-fixture.psql과 같아야 한다(pgTAP가 시드 없는 DB에서도 같은 픽스처를
--   트랜잭션 안에서 넣고 롤백한다. tests/seed-fixture.test.ts가 대조). 다시 실행해도 중복되지 않게 쓴다.
-- =====================================================================

-- 숙소 (로비 QR: /?h=<qr_code>)
INSERT INTO hotels (id, name, area_code, address, latitude, longitude, qr_code) VALUES
  ('00000000-0000-4000-8000-000000000101', 'Hotel Mono Hongdae',   'hongdae',        'Seoul Mapo-gu (sample address 1)', 37.5563, 126.9236, 'h-mono-hongdae'),
  ('00000000-0000-4000-8000-000000000102', 'Yeonnam Garden Stay',  'hongdae',        'Seoul Mapo-gu (sample address 2)', 37.5622, 126.9256, 'h-yeonnam-garden'),
  ('00000000-0000-4000-8000-000000000103', 'Euljiro Lantern Inn',  'jongno_euljiro', 'Seoul Jung-gu (sample address 3)', 37.5661, 126.9910, 'h-euljiro-lantern')
ON CONFLICT DO NOTHING;

-- 제휴 장소 (지역당 3곳, 운영자 확인 완료)
INSERT INTO venues (id, venue_type, source, verification_status, name_ko, name_en, area_code, address,
                    latitude, longitude, max_concurrent_slots) VALUES
  ('00000000-0000-4000-8000-000000000201', 'restaurant', 'partner', 'approved', '연남 한상',     'Yeonnam Hansang',   'hongdae',        'Seoul Mapo-gu (sample venue 1)', 37.5610, 126.9240, 2),
  ('00000000-0000-4000-8000-000000000202', 'restaurant', 'partner', 'approved', '홍대 숯불마당', 'Hongdae Charcoal Yard', 'hongdae',     'Seoul Mapo-gu (sample venue 2)', 37.5551, 126.9220, 2),
  ('00000000-0000-4000-8000-000000000203', 'bar',        'partner', 'approved', '서교 치킨펍',   'Seogyo Chicken Pub', 'hongdae',        'Seoul Mapo-gu (sample venue 3)', 37.5540, 126.9195, 2),
  ('00000000-0000-4000-8000-000000000204', 'restaurant', 'partner', 'approved', '을지 백반집',   'Euljiro Baekban',   'jongno_euljiro', 'Seoul Jung-gu (sample venue 4)',  37.5662, 126.9920, 2),
  ('00000000-0000-4000-8000-000000000205', 'restaurant', 'partner', 'approved', '종로 골목고기', 'Jongno Alley BBQ',  'jongno_euljiro', 'Seoul Jongno-gu (sample venue 5)', 37.5705, 126.9895, 2),
  ('00000000-0000-4000-8000-000000000206', 'bar',        'partner', 'approved', '을지 노가리',   'Euljiro Nogari',    'jongno_euljiro', 'Seoul Jung-gu (sample venue 6)',  37.5668, 126.9930, 2)
ON CONFLICT DO NOTHING;

-- 운영자가 등록한 비제휴 장소(curated): 요청 승인이 필요한 곳 1, 상시 허용 1
INSERT INTO venues (id, venue_type, source, verification_status, standing_approval, max_party_size,
                    name_ko, name_en, area_code, address, latitude, longitude, max_concurrent_slots) VALUES
  ('00000000-0000-4000-8000-000000000301', 'restaurant', 'curated', 'approved', FALSE, NULL,
   '망원 국수집', 'Mangwon Noodle House', 'hongdae', 'Seoul Mapo-gu (sample venue 7)', 37.5560, 126.9100, 1),
  ('00000000-0000-4000-8000-000000000302', 'restaurant', 'curated', 'approved', TRUE, 6,
   '청계 만두', 'Cheonggye Dumplings', 'jongno_euljiro', 'Seoul Jung-gu (sample venue 8)', 37.5690, 126.9880, 1)
ON CONFLICT DO NOTHING;

-- 제휴 혜택 (주류가 아닌 표현만 사용, 법무 확인 전: CLAUDE.md 14절)
INSERT INTO venue_benefits (venue_id, benefit_text, min_checked_in)
SELECT v.id,
       jsonb_build_object(
         'en', 'Free side dish for the table',
         'ko', '테이블에 사이드 메뉴 1개 무료',
         'ja', 'テーブルにサイドメニュー1品無料',
         'zh', '每桌赠送一份小菜'),
       4
  FROM venues v
 WHERE v.id IN ('00000000-0000-4000-8000-000000000201', '00000000-0000-4000-8000-000000000202', '00000000-0000-4000-8000-000000000203',
                '00000000-0000-4000-8000-000000000204', '00000000-0000-4000-8000-000000000205', '00000000-0000-4000-8000-000000000206')
   AND NOT EXISTS (SELECT 1 FROM venue_benefits b WHERE b.venue_id = v.id);

-- 숙소 → 장소 도보 시간(분, 예시값)
INSERT INTO venue_walk_times (hotel_id, venue_id, walk_minutes) VALUES
  ('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-000000000201',  9),
  ('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-000000000202',  3),
  ('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-000000000203',  5),
  ('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-000000000301', 18),
  ('00000000-0000-4000-8000-000000000102', '00000000-0000-4000-8000-000000000201',  4),
  ('00000000-0000-4000-8000-000000000102', '00000000-0000-4000-8000-000000000202', 10),
  ('00000000-0000-4000-8000-000000000102', '00000000-0000-4000-8000-000000000203', 12),
  ('00000000-0000-4000-8000-000000000102', '00000000-0000-4000-8000-000000000301', 22),
  ('00000000-0000-4000-8000-000000000103', '00000000-0000-4000-8000-000000000204',  2),
  ('00000000-0000-4000-8000-000000000103', '00000000-0000-4000-8000-000000000205',  8),
  ('00000000-0000-4000-8000-000000000103', '00000000-0000-4000-8000-000000000206',  3),
  ('00000000-0000-4000-8000-000000000103', '00000000-0000-4000-8000-000000000302',  7)
ON CONFLICT DO NOTHING;

-- QR 서명 키: 로컬 개발용 무작위 값. 운영 키는 시드에 두지 않는다. 직원 PIN은 미설정.
INSERT INTO venue_secrets (venue_id, qr_secret)
SELECT id, encode(extensions.gen_random_bytes(32), 'hex')
  FROM venues
 WHERE id IN ('00000000-0000-4000-8000-000000000201', '00000000-0000-4000-8000-000000000202', '00000000-0000-4000-8000-000000000203',
                '00000000-0000-4000-8000-000000000204', '00000000-0000-4000-8000-000000000205', '00000000-0000-4000-8000-000000000206')
ON CONFLICT (venue_id) DO NOTHING;
