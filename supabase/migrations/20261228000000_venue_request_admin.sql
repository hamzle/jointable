-- JT-805: 장소 요청 처리와 비제휴(curated) 장소 등록 (운영자, D-13)
-- D-13 운영 절차: 활성 운영자 누구나 처리한다(가져간 사람이 기록되고 다른 운영자도 이어받아 마무리할 수 있다).
-- 점포 확인은 앱 밖(전화·방문)에서 하고 앱에는 결과(승인 값 또는 거절 사유)만 남긴다. 점포 연락처는 저장하지 않는다.
-- 처리 목표는 접수 후 12시간(앱 화면이 넘긴 요청을 강조한다). 새 요청 알림은 없고 운영자가 대기열을 본다.
--
-- 1) set_venue_request_contacting, resolve_venue_request: 활성 운영자인지 DB에서도 확인한다(G15 보강).
--    인자와 나머지 검사·동작은 v2.2 그대로다. NOT_OPERATOR를 가장 먼저 본다.
-- 2) admin_save_curated_venue: 운영자가 확인한 비제휴 장소 만들기·고치기(02 3.6).
--    source = 'curated', verification_status = 'approved', 동시 모임 1. 장소 유형은 비제휴 장소를 허용하는
--    카테고리(allow_non_partner_venue)의 allowed_venue_types 안이어야 한다(카테고리 값을 읽는다).
--    비제휴 장소는 체크인 QR이 없으므로(host_code) QR 키를 만들지 않는다.

CREATE OR REPLACE FUNCTION set_venue_request_contacting(p_request_id UUID, p_operator UUID) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_operator IS NULL
     OR NOT EXISTS (SELECT 1 FROM operators WHERE user_id = p_operator AND revoked_at IS NULL) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_OPERATOR');
  END IF;
  UPDATE venue_requests SET status = 'contacting', handled_by = p_operator, updated_at = NOW()
   WHERE id = p_request_id AND status = 'new';
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','REQUEST_NOT_OPEN'); END IF;
  RETURN jsonb_build_object('ok', true);
END $$;

CREATE OR REPLACE FUNCTION resolve_venue_request(
  p_request_id UUID, p_operator UUID, p_decision TEXT,
  p_venue_id UUID DEFAULT NULL, p_approved_start TIMESTAMPTZ DEFAULT NULL, p_approved_end TIMESTAMPTZ DEFAULT NULL,
  p_party_max INT DEFAULT NULL, p_reject_reason TEXT DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_req   venue_requests%ROWTYPE;
  v_cat   activity_categories%ROWTYPE;
  v_venue venues%ROWTYPE;
BEGIN
  IF p_operator IS NULL
     OR NOT EXISTS (SELECT 1 FROM operators WHERE user_id = p_operator AND revoked_at IS NULL) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_OPERATOR');
  END IF;
  IF p_decision IS NULL OR p_decision NOT IN ('approve','reject') THEN
    RETURN jsonb_build_object('ok',false,'code','INVALID_DECISION');
  END IF;
  SELECT * INTO v_req FROM venue_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','REQUEST_NOT_FOUND'); END IF;
  IF v_req.status NOT IN ('new','contacting') THEN
    RETURN jsonb_build_object('ok',false,'code','REQUEST_NOT_OPEN');
  END IF;

  IF p_decision = 'approve' THEN
    SELECT * INTO v_cat FROM activity_categories WHERE code = v_req.category_code;
    SELECT * INTO v_venue FROM venues
     WHERE id = p_venue_id AND active AND verification_status = 'approved' AND source = 'curated';
    IF NOT FOUND OR NOT (v_venue.venue_type = ANY (v_cat.allowed_venue_types)) THEN
      RETURN jsonb_build_object('ok',false,'code','VENUE_INVALID');
    END IF;
    IF p_approved_start IS NULL OR p_approved_end IS NULL OR p_approved_end <= p_approved_start
       OR p_approved_end <= NOW() OR p_party_max IS NULL OR p_party_max NOT BETWEEN 2 AND 12 THEN
      RETURN jsonb_build_object('ok',false,'code','INVALID_WINDOW');
    END IF;

    UPDATE venue_requests
       SET status = 'approved', approved_venue_id = p_venue_id, approved_start = p_approved_start,
           approved_end = p_approved_end, approved_party_max = p_party_max,
           handled_by = p_operator, resolved_at = NOW(), updated_at = NOW()
     WHERE id = p_request_id;
    INSERT INTO notifications (user_id, type, payload)
    VALUES (v_req.user_id, 'venue_request_approved',
            jsonb_build_object('request_id', p_request_id, 'venue_id', p_venue_id));
  ELSE
    IF p_reject_reason IS NULL
       OR p_reject_reason NOT IN ('closed','no_group','too_far','type_not_allowed','no_answer','other') THEN
      RETURN jsonb_build_object('ok',false,'code','INVALID_REASON');
    END IF;
    UPDATE venue_requests
       SET status = 'rejected', reject_reason = p_reject_reason,
           handled_by = p_operator, resolved_at = NOW(), updated_at = NOW()
     WHERE id = p_request_id;
    INSERT INTO notifications (user_id, type, payload)
    VALUES (v_req.user_id, 'venue_request_rejected',
            jsonb_build_object('request_id', p_request_id, 'reason', p_reject_reason));
  END IF;

  RETURN jsonb_build_object('ok', true);
END $$;

-- 비제휴 장소 만들기(p_venue_id NULL) 또는 고치기.
-- 반환: { ok: true, venue_id, created } | { ok: false, code: NOT_OPERATOR | INVALID_INPUT | VENUE_NOT_FOUND }
-- 상시 허용(standing_approval)이면 최대 인원(2~12)이 필요하다. 상시 허용이 아니면 최대 인원은 저장하지 않는다.
CREATE OR REPLACE FUNCTION admin_save_curated_venue(
  p_operator          UUID,
  p_name_ko           TEXT,
  p_name_en           TEXT,
  p_venue_type        TEXT,
  p_area_code         TEXT,
  p_address           TEXT,
  p_latitude          DOUBLE PRECISION,
  p_longitude         DOUBLE PRECISION,
  p_official_url      TEXT,
  p_standing_approval BOOLEAN,
  p_max_party_size    INT,
  p_active            BOOLEAN,
  p_venue_id          UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_name_ko TEXT := NULLIF(btrim(p_name_ko), '');
  v_name_en TEXT := NULLIF(btrim(p_name_en), '');
  v_address TEXT := NULLIF(btrim(p_address), '');
  v_url     TEXT := NULLIF(btrim(p_official_url), '');
  v_party   INT  := CASE WHEN p_standing_approval THEN p_max_party_size END;
  v_id      UUID := p_venue_id;
BEGIN
  IF p_operator IS NULL
     OR NOT EXISTS (SELECT 1 FROM operators WHERE user_id = p_operator AND revoked_at IS NULL) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_OPERATOR');
  END IF;
  IF v_name_ko IS NULL OR char_length(v_name_ko) > 100
     OR (v_name_en IS NOT NULL AND char_length(v_name_en) > 100)
     OR v_address IS NULL OR char_length(v_address) > 200
     OR p_venue_type IS NULL
     OR NOT EXISTS (SELECT 1 FROM activity_categories
                     WHERE allow_non_partner_venue AND p_venue_type = ANY (allowed_venue_types))
     OR p_area_code IS NULL OR NOT EXISTS (SELECT 1 FROM areas WHERE code = p_area_code)
     OR p_latitude IS NULL OR p_latitude NOT BETWEEN -90 AND 90
     OR p_longitude IS NULL OR p_longitude NOT BETWEEN -180 AND 180
     OR (v_url IS NOT NULL AND (char_length(v_url) > 500 OR v_url !~ '^https://[^[:space:]]+$'))
     OR p_standing_approval IS NULL
     OR (p_standing_approval AND (p_max_party_size IS NULL OR p_max_party_size NOT BETWEEN 2 AND 12))
     OR p_active IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT');
  END IF;

  IF v_id IS NULL THEN
    INSERT INTO venues (venue_type, source, verification_status, name_ko, name_en, area_code, address,
                        latitude, longitude, official_url, max_concurrent_slots, standing_approval,
                        max_party_size, active)
    VALUES (p_venue_type, 'curated', 'approved', v_name_ko, v_name_en, p_area_code, v_address,
            p_latitude, p_longitude, v_url, 1, p_standing_approval, v_party, p_active)
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('ok', true, 'venue_id', v_id, 'created', true);
  END IF;

  UPDATE venues
     SET venue_type = p_venue_type, name_ko = v_name_ko, name_en = v_name_en, area_code = p_area_code,
         address = v_address, latitude = p_latitude, longitude = p_longitude, official_url = v_url,
         standing_approval = p_standing_approval, max_party_size = v_party, active = p_active
   WHERE id = v_id AND source = 'curated';
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'VENUE_NOT_FOUND');
  END IF;
  RETURN jsonb_build_object('ok', true, 'venue_id', v_id, 'created', false);
END $$;

REVOKE ALL ON FUNCTION admin_save_curated_venue(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION,
                                                TEXT, BOOLEAN, INT, BOOLEAN, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION admin_save_curated_venue(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION,
                                                   TEXT, BOOLEAN, INT, BOOLEAN, UUID) TO service_role;
-- CREATE OR REPLACE는 기존 권한을 유지한다(set_venue_request_contacting, resolve_venue_request: service_role만)
