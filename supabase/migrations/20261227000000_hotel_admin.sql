-- 숙소 등록·로비 QR 관리 (운영자)
-- 쓰기는 모두 아래 RPC로만 한다(service role 전용). 운영자 권한·2단계 인증은 앱 서버가 먼저 확인하고,
-- 여기서도 활성 운영자인지 다시 본다(G15 보강). 기록은 앱의 감사 로그(admin_audit_log)에 남는다.
-- 삭제는 없다. 숙소는 active = false로 숨긴다(RLS read_all이 active만 보여 주므로 로비 QR 진입도 멈춘다).
--
-- 로비 QR 코드(hotels.qr_code)는 공개 값이다(/?h=<code>). 추측하기 어렵게 DB가 무작위로 만들고
-- 운영자가 직접 입력하지 않는다. 형식은 앱의 hotelCodeSchema(^[A-Za-z0-9_-]{1,64}$)에 맞춘다.
--
-- 1) admin_save_hotel: 숙소 만들기·고치기. 만들 때 로비 코드를 함께 만든다.
-- 2) admin_rotate_hotel_code: 로비 코드 재발급. 이전에 인쇄한 로비 QR은 더 이상 숙소로 연결되지 않는다.

-- 'h-' + 12바이트 무작위 base64url(16자). 내부용
CREATE OR REPLACE FUNCTION new_hotel_code() RETURNS TEXT
LANGUAGE sql VOLATILE SET search_path = public AS $$
  SELECT 'h-' || translate(rtrim(encode(extensions.gen_random_bytes(12), 'base64'), '='), '+/', '-_')
$$;
REVOKE ALL ON FUNCTION new_hotel_code() FROM PUBLIC, anon, authenticated;

-- 숙소 만들기(p_hotel_id NULL) 또는 고치기.
-- 반환: { ok: true, hotel_id, created, guests }
--       guests = 이 숙소를 현재 숙소로 둔 사용자 수(users.current_hotel_id). 비활성화해도 값은 그대로 두며
--       피드는 숨긴 숙소를 컨텍스트로 쓰지 않는다(RLS).
--       { ok: false, code: NOT_OPERATOR | INVALID_INPUT | HOTEL_NOT_FOUND }
CREATE OR REPLACE FUNCTION admin_save_hotel(
  p_operator  UUID,
  p_name      TEXT,
  p_area_code TEXT,
  p_address   TEXT,
  p_latitude  DOUBLE PRECISION,
  p_longitude DOUBLE PRECISION,
  p_active    BOOLEAN,
  p_hotel_id  UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_name    TEXT := NULLIF(btrim(p_name), '');
  v_address TEXT := NULLIF(btrim(p_address), '');
  v_id      UUID := p_hotel_id;
  v_guests  INT;
BEGIN
  IF p_operator IS NULL
     OR NOT EXISTS (SELECT 1 FROM operators WHERE user_id = p_operator AND revoked_at IS NULL) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_OPERATOR');
  END IF;
  IF v_name IS NULL OR char_length(v_name) > 100
     OR v_address IS NULL OR char_length(v_address) > 200
     OR p_area_code IS NULL OR NOT EXISTS (SELECT 1 FROM areas WHERE code = p_area_code)
     OR p_latitude IS NULL OR p_latitude NOT BETWEEN -90 AND 90
     OR p_longitude IS NULL OR p_longitude NOT BETWEEN -180 AND 180
     OR p_active IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT');
  END IF;

  IF v_id IS NULL THEN
    INSERT INTO hotels (name, area_code, address, latitude, longitude, qr_code, active)
    VALUES (v_name, p_area_code, v_address, p_latitude, p_longitude, new_hotel_code(), p_active)
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('ok', true, 'hotel_id', v_id, 'created', true, 'guests', 0);
  END IF;

  UPDATE hotels
     SET name = v_name, area_code = p_area_code, address = v_address,
         latitude = p_latitude, longitude = p_longitude, active = p_active
   WHERE id = v_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'HOTEL_NOT_FOUND');
  END IF;
  SELECT COUNT(*) INTO v_guests FROM users WHERE current_hotel_id = v_id;
  RETURN jsonb_build_object('ok', true, 'hotel_id', v_id, 'created', false, 'guests', v_guests);
END $$;

-- 로비 코드 재발급. 반환: { ok: true } | { ok: false, code: NOT_OPERATOR | INVALID_INPUT | HOTEL_NOT_FOUND }
-- 이미 이 숙소를 현재 숙소로 둔 사용자(users.current_hotel_id)와 컨텍스트 쿠키는 숙소 id를 담으므로 그대로 유지된다.
CREATE OR REPLACE FUNCTION admin_rotate_hotel_code(p_hotel_id UUID, p_operator UUID) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_operator IS NULL
     OR NOT EXISTS (SELECT 1 FROM operators WHERE user_id = p_operator AND revoked_at IS NULL) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_OPERATOR');
  END IF;
  IF p_hotel_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT');
  END IF;
  UPDATE hotels SET qr_code = new_hotel_code() WHERE id = p_hotel_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'HOTEL_NOT_FOUND');
  END IF;
  RETURN jsonb_build_object('ok', true);
END $$;

REVOKE ALL ON FUNCTION admin_save_hotel(UUID, TEXT, TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, BOOLEAN, UUID)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION admin_save_hotel(UUID, TEXT, TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, BOOLEAN, UUID)
  TO service_role;
REVOKE ALL ON FUNCTION admin_rotate_hotel_code(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION admin_rotate_hotel_code(UUID, UUID) TO service_role;
