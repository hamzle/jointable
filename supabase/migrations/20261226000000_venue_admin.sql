-- JT-807: 제휴 장소·혜택·QR·직원 PIN 관리 (운영자)
-- 쓰기는 모두 아래 RPC로만 한다(service role 전용). 운영자 권한·2단계 인증은 앱 서버가 먼저 확인하고,
-- 여기서도 활성 운영자인지 다시 본다(G15 보강). 기록은 앱의 감사 로그(admin_audit_log)에 남는다.
-- 대상은 제휴 장소(source = 'partner')뿐이다. 비제휴(curated) 장소 등록은 장소 요청 처리(JT-805)에서 다룬다.
-- 삭제는 없다. 장소·혜택은 active = false로 숨긴다(모임 기록과 발급된 혜택을 보존).
--
-- 1) admin_save_venue: 제휴 장소 만들기·고치기. 만들 때 QR 서명 키(venue_secrets.qr_secret)를 같은 트랜잭션에서 만든다.
-- 2) admin_rotate_venue_qr: QR 서명 키 재발급. 이전에 인쇄한 QR은 더 이상 통과하지 않는다.
-- 3) admin_set_staff_pin: 직원 PIN 해시 저장. 해시는 앱 서버가 만든다(scrypt). PIN 원문은 DB에 오지 않는다.
-- 4) admin_save_benefit: 혜택 만들기·고치기. 문구는 다국어 JSONB(en·ko 필수, ja·zh 선택).

-- 제휴 장소 만들기(p_venue_id NULL) 또는 고치기.
-- 반환: { ok: true, venue_id, created, upcoming_tables }
--       upcoming_tables = 이 장소의 끝나지 않은 모임 수(open/confirmed/full). 비활성화해도 그 모임은 그대로 진행된다.
--       { ok: false, code: NOT_OPERATOR | INVALID_INPUT | VENUE_NOT_FOUND }
CREATE OR REPLACE FUNCTION admin_save_venue(
  p_operator             UUID,
  p_name_ko              TEXT,
  p_name_en              TEXT,
  p_venue_type           TEXT,
  p_area_code            TEXT,
  p_address              TEXT,
  p_latitude             DOUBLE PRECISION,
  p_longitude            DOUBLE PRECISION,
  p_official_url         TEXT,
  p_max_concurrent_slots INT,
  p_active               BOOLEAN,
  p_venue_id             UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_name_ko  TEXT := NULLIF(btrim(p_name_ko), '');
  v_name_en  TEXT := NULLIF(btrim(p_name_en), '');
  v_address  TEXT := NULLIF(btrim(p_address), '');
  v_url      TEXT := NULLIF(btrim(p_official_url), '');
  v_id       UUID := p_venue_id;
  v_upcoming INT;
BEGIN
  IF p_operator IS NULL
     OR NOT EXISTS (SELECT 1 FROM operators WHERE user_id = p_operator AND revoked_at IS NULL) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_OPERATOR');
  END IF;
  IF v_name_ko IS NULL OR char_length(v_name_ko) > 100
     OR (v_name_en IS NOT NULL AND char_length(v_name_en) > 100)
     OR v_address IS NULL OR char_length(v_address) > 200
     OR p_venue_type IS NULL
     OR p_venue_type NOT IN ('restaurant','bar','palace','museum','trail_start','concert_hall','other')
     OR p_area_code IS NULL OR NOT EXISTS (SELECT 1 FROM areas WHERE code = p_area_code)
     OR p_latitude IS NULL OR p_latitude NOT BETWEEN -90 AND 90
     OR p_longitude IS NULL OR p_longitude NOT BETWEEN -180 AND 180
     OR (v_url IS NOT NULL AND (char_length(v_url) > 500 OR v_url !~ '^https://[^[:space:]]+$'))
     OR p_max_concurrent_slots IS NULL OR p_max_concurrent_slots NOT BETWEEN 1 AND 20
     OR p_active IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT');
  END IF;

  IF v_id IS NULL THEN
    INSERT INTO venues (venue_type, source, verification_status, name_ko, name_en, area_code, address,
                        latitude, longitude, official_url, max_concurrent_slots, active)
    VALUES (p_venue_type, 'partner', 'approved', v_name_ko, v_name_en, p_area_code, v_address,
            p_latitude, p_longitude, v_url, p_max_concurrent_slots, p_active)
    RETURNING id INTO v_id;
    INSERT INTO venue_secrets (venue_id, qr_secret)
    VALUES (v_id, encode(extensions.gen_random_bytes(32), 'hex'));
    RETURN jsonb_build_object('ok', true, 'venue_id', v_id, 'created', true, 'upcoming_tables', 0);
  END IF;

  UPDATE venues
     SET venue_type = p_venue_type, name_ko = v_name_ko, name_en = v_name_en, area_code = p_area_code,
         address = v_address, latitude = p_latitude, longitude = p_longitude, official_url = v_url,
         max_concurrent_slots = p_max_concurrent_slots, active = p_active
   WHERE id = v_id AND source = 'partner';
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'VENUE_NOT_FOUND');
  END IF;
  -- 예전 데이터에 키가 없으면 함께 만든다
  INSERT INTO venue_secrets (venue_id, qr_secret)
  VALUES (v_id, encode(extensions.gen_random_bytes(32), 'hex'))
  ON CONFLICT (venue_id) DO NOTHING;

  SELECT COUNT(*) INTO v_upcoming FROM slots
   WHERE venue_id = v_id AND status IN ('open','confirmed','full') AND end_time > NOW();
  RETURN jsonb_build_object('ok', true, 'venue_id', v_id, 'created', false, 'upcoming_tables', v_upcoming);
END $$;

-- QR 서명 키 재발급. 반환: { ok: true } | { ok: false, code: NOT_OPERATOR | INVALID_INPUT | VENUE_NOT_FOUND }
CREATE OR REPLACE FUNCTION admin_rotate_venue_qr(p_venue_id UUID, p_operator UUID) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_operator IS NULL
     OR NOT EXISTS (SELECT 1 FROM operators WHERE user_id = p_operator AND revoked_at IS NULL) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_OPERATOR');
  END IF;
  IF p_venue_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM venues WHERE id = p_venue_id AND source = 'partner') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'VENUE_NOT_FOUND');
  END IF;
  INSERT INTO venue_secrets (venue_id, qr_secret)
  VALUES (p_venue_id, encode(extensions.gen_random_bytes(32), 'hex'))
  ON CONFLICT (venue_id) DO UPDATE SET qr_secret = EXCLUDED.qr_secret;
  RETURN jsonb_build_object('ok', true);
END $$;

-- 직원 PIN 해시 저장. 형식: scrypt$<N>$<r>$<p>$<salt 16바이트 base64url>$<키 32바이트 base64url>
-- 반환: { ok: true } | { ok: false, code: NOT_OPERATOR | INVALID_INPUT | VENUE_NOT_FOUND }
CREATE OR REPLACE FUNCTION admin_set_staff_pin(p_venue_id UUID, p_operator UUID, p_pin_hash TEXT) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_operator IS NULL
     OR NOT EXISTS (SELECT 1 FROM operators WHERE user_id = p_operator AND revoked_at IS NULL) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_OPERATOR');
  END IF;
  IF p_venue_id IS NULL OR p_pin_hash IS NULL
     OR p_pin_hash !~ '^scrypt\$[0-9]{1,8}\$[0-9]{1,3}\$[0-9]{1,3}\$[A-Za-z0-9_-]{22}\$[A-Za-z0-9_-]{43}$' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM venues WHERE id = p_venue_id AND source = 'partner') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'VENUE_NOT_FOUND');
  END IF;
  INSERT INTO venue_secrets (venue_id, qr_secret, staff_pin_hash)
  VALUES (p_venue_id, encode(extensions.gen_random_bytes(32), 'hex'), p_pin_hash)
  ON CONFLICT (venue_id) DO UPDATE SET staff_pin_hash = EXCLUDED.staff_pin_hash;
  RETURN jsonb_build_object('ok', true);
END $$;

-- 혜택 문구 검사: 객체, 키는 en·ko·ja·zh만, en·ko 필수, 값은 앞뒤 공백 제거 후 1~200자 문자열
CREATE OR REPLACE FUNCTION benefit_text_valid(p_text JSONB) RETURNS BOOLEAN
LANGUAGE sql IMMUTABLE AS $$
  SELECT p_text IS NOT NULL
     AND jsonb_typeof(p_text) = 'object'
     AND p_text ? 'en' AND p_text ? 'ko'
     AND NOT EXISTS (
       SELECT 1 FROM jsonb_each(p_text) e
        WHERE e.key NOT IN ('en','ko','ja','zh')
           OR jsonb_typeof(e.value) <> 'string'
           OR char_length(btrim(e.value #>> '{}')) NOT BETWEEN 1 AND 200
     )
$$;
REVOKE ALL ON FUNCTION benefit_text_valid(JSONB) FROM PUBLIC, anon, authenticated;

-- 혜택 만들기(p_benefit_id NULL) 또는 고치기. 고칠 때 p_venue_id는 그 혜택의 장소여야 한다(장소를 옮기지 않는다).
-- p_min_checked_in: 체크인 인원이 이 수 이상이면 체크인한 전원에게 발급(1~12).
-- 기간은 둘 다 선택, 둘 다 있으면 시작 < 끝.
-- 반환: { ok: true, benefit_id, created } | { ok: false, code: NOT_OPERATOR | INVALID_INPUT | VENUE_NOT_FOUND | BENEFIT_NOT_FOUND }
CREATE OR REPLACE FUNCTION admin_save_benefit(
  p_venue_id       UUID,
  p_operator       UUID,
  p_text           JSONB,
  p_min_checked_in INT,
  p_active         BOOLEAN,
  p_valid_from     TIMESTAMPTZ DEFAULT NULL,
  p_valid_to       TIMESTAMPTZ DEFAULT NULL,
  p_benefit_id     UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_text JSONB;
  v_id   UUID := p_benefit_id;
BEGIN
  IF p_operator IS NULL
     OR NOT EXISTS (SELECT 1 FROM operators WHERE user_id = p_operator AND revoked_at IS NULL) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_OPERATOR');
  END IF;
  IF p_venue_id IS NULL OR NOT benefit_text_valid(p_text)
     OR p_min_checked_in IS NULL OR p_min_checked_in NOT BETWEEN 1 AND 12
     OR (p_valid_from IS NOT NULL AND p_valid_to IS NOT NULL AND p_valid_from >= p_valid_to)
     OR p_active IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM venues WHERE id = p_venue_id AND source = 'partner') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'VENUE_NOT_FOUND');
  END IF;
  -- 값의 앞뒤 공백을 지워 저장한다
  SELECT jsonb_object_agg(e.key, to_jsonb(btrim(e.value #>> '{}'))) INTO v_text FROM jsonb_each(p_text) e;

  IF v_id IS NULL THEN
    INSERT INTO venue_benefits (venue_id, benefit_text, min_checked_in, valid_from, valid_to, active)
    VALUES (p_venue_id, v_text, p_min_checked_in, p_valid_from, p_valid_to, p_active)
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('ok', true, 'benefit_id', v_id, 'created', true);
  END IF;

  UPDATE venue_benefits
     SET benefit_text = v_text, min_checked_in = p_min_checked_in,
         valid_from = p_valid_from, valid_to = p_valid_to, active = p_active
   WHERE id = v_id AND venue_id = p_venue_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'BENEFIT_NOT_FOUND');
  END IF;
  RETURN jsonb_build_object('ok', true, 'benefit_id', v_id, 'created', false);
END $$;

REVOKE ALL ON FUNCTION admin_save_venue(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, TEXT, INT, BOOLEAN, UUID)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION admin_save_venue(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, TEXT, INT, BOOLEAN, UUID)
  TO service_role;
REVOKE ALL ON FUNCTION admin_rotate_venue_qr(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION admin_rotate_venue_qr(UUID, UUID) TO service_role;
REVOKE ALL ON FUNCTION admin_set_staff_pin(UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION admin_set_staff_pin(UUID, UUID, TEXT) TO service_role;
REVOKE ALL ON FUNCTION admin_save_benefit(UUID, UUID, JSONB, INT, BOOLEAN, TIMESTAMPTZ, TIMESTAMPTZ, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION admin_save_benefit(UUID, UUID, JSONB, INT, BOOLEAN, TIMESTAMPTZ, TIMESTAMPTZ, UUID) TO service_role;
