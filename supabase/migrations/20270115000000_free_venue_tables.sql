-- JT-313 장소 직접 입력 모임(D-21 ③, D-21c·d, 2027-01-02 결정).
-- 개인 호스트가 제휴·확인된 장소 목록에 없는 곳을 장소 이름·지역·주소로 입력해 연다.
--  - 허용 여부는 카테고리 값 allow_free_venue(시작값: dining_meal, dining_drink, D-21d). 아니면 FREE_VENUE_NOT_ALLOWED.
--  - 모임마다 장소 행을 하나 만든다(venues.source='user_added', owner_user_id=호스트). 그 모임에만 쓰고,
--    다른 사람의 개설 목록에는 나오지 않는다(앱 조회 조건 + create_slot 6b).
--  - 승인 흐름이 아니다: 시간 규칙은 제휴 값(rules, D-21c), 체크인은 host_code, 혜택 없음, 동시 1개.
--  - 장소 이름과 지역은 누구나 보고(다른 장소와 같다), 주소는 로그인 사용자만 본다(G22 사적인 장소 위험).
--    그래서 주소는 venues.address(누구나 읽음)에 두지 않고 user_added_places에 두며, get_slot_place_address로만 연다.
--    앱은 주소를 구글 지도 검색 링크로만 연다.

-- 1. 카테고리 값(D-21d)
ALTER TABLE activity_categories ADD COLUMN allow_free_venue BOOLEAN NOT NULL DEFAULT FALSE;
COMMENT ON COLUMN activity_categories.allow_free_venue IS '개인 호스트의 장소 직접 입력 개설 허용(D-21d, JT-313)';
UPDATE activity_categories SET allow_free_venue = TRUE WHERE code IN ('dining_meal','dining_drink');

-- 2. 직접 입력 장소: 좌표 없음, 입력한 호스트(owner_user_id), 주소는 따로 둔다
ALTER TABLE venues DROP CONSTRAINT venues_coords_chk;
ALTER TABLE venues ADD CONSTRAINT venues_coords_chk
  CHECK (source IN ('store','user_added') OR (latitude IS NOT NULL AND longitude IS NOT NULL));
ALTER TABLE venues DROP CONSTRAINT venues_owner_chk;
ALTER TABLE venues ADD CONSTRAINT venues_owner_chk CHECK ((source IN ('store','user_added')) = (owner_user_id IS NOT NULL));
-- 점포 장소는 계정당 하나. 직접 입력 장소는 모임마다 하나라 여러 개다
DROP INDEX venues_owner_uidx;
CREATE UNIQUE INDEX venues_owner_uidx ON venues(owner_user_id) WHERE source = 'store';
CREATE INDEX venues_user_added_owner_idx ON venues(owner_user_id) WHERE source = 'user_added';
ALTER TABLE venues ADD CONSTRAINT venues_user_added_address_chk CHECK (source <> 'user_added' OR address = '');
COMMENT ON COLUMN venues.owner_user_id IS '점포 장소(store)의 점포 계정, 또는 직접 입력 장소(user_added)를 입력한 호스트';

CREATE TABLE user_added_places (
  venue_id   UUID PRIMARY KEY REFERENCES venues(id) ON DELETE CASCADE,
  address    TEXT NOT NULL CHECK (length(address) BETWEEN 1 AND 200),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE user_added_places ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE user_added_places FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE user_added_places TO service_role;
COMMENT ON TABLE user_added_places IS '직접 입력 장소의 주소(JT-313). 클라이언트 접근 없음. 열람은 get_slot_place_address(로그인 사용자)';

-- 3. 점포 정보 저장: 자기 점포 장소만 찾는다(직접 입력 장소도 owner_user_id를 쓰므로). 나머지는 20270114000000과 같다
CREATE OR REPLACE FUNCTION save_store_host(
  p_name TEXT, p_store_type TEXT, p_area_code TEXT, p_address TEXT, p_url TEXT
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid     UUID := auth.uid();
  v_user    users%ROWTYPE;
  v_name    TEXT := btrim(p_name);
  v_address TEXT := btrim(p_address);
  v_url     TEXT := btrim(p_url);
  v_kind    TEXT;
  v_venue   UUID;
BEGIN
  IF v_uid IS NULL THEN RETURN jsonb_build_object('ok',false,'code','AUTH_REQUIRED'); END IF;
  SELECT * INTO v_user FROM users WHERE id = v_uid;
  IF NOT FOUND OR NOT v_user.is_onboarded OR v_user.is_suspended OR v_user.deleted_at IS NOT NULL THEN
    RETURN jsonb_build_object('ok',false,'code','PROFILE_INCOMPLETE');
  END IF;
  IF v_name IS NULL OR length(v_name) NOT BETWEEN 1 AND 80
     OR v_address IS NULL OR length(v_address) NOT BETWEEN 1 AND 200
     OR p_store_type IS NULL OR p_store_type NOT IN ('restaurant','bar','hotel','guesthouse')
     OR NOT EXISTS (SELECT 1 FROM areas WHERE code = p_area_code) THEN
    RETURN jsonb_build_object('ok',false,'code','INVALID_INPUT');
  END IF;
  v_kind := store_url_kind(v_url);
  IF v_kind IS NULL THEN RETURN jsonb_build_object('ok',false,'code','INVALID_STORE_URL'); END IF;
  -- 호스트 부분만 소문자로 저장한다
  v_url := 'https://' || lower(substring(v_url from '^[Hh][Tt][Tt][Pp][Ss]://([^/?#]*)'))
           || substring(v_url from '^[Hh][Tt][Tt][Pp][Ss]://[^/?#]*(.*)$');

  SELECT id INTO v_venue FROM venues WHERE owner_user_id = v_uid AND source = 'store' FOR UPDATE;
  IF FOUND THEN
    -- 제휴 장소에 연결된 동안은 자기 점포 장소를 닫아 둔다(D-21i)
    UPDATE venues SET venue_type = p_store_type, name_ko = v_name, name_en = v_name, area_code = p_area_code,
                      address = v_address,
                      active = NOT EXISTS (SELECT 1 FROM store_hosts
                                            WHERE user_id = v_uid AND partner_venue_id IS NOT NULL)
     WHERE id = v_venue;
  ELSE
    INSERT INTO venues (venue_type, source, verification_status, name_ko, name_en, area_code, address,
                        max_concurrent_slots, owner_user_id)
    VALUES (p_store_type, 'store', 'approved', v_name, v_name, p_area_code, v_address, 1, v_uid)
    RETURNING id INTO v_venue;
  END IF;

  INSERT INTO store_hosts (user_id, venue_id, store_url, url_kind)
  VALUES (v_uid, v_venue, v_url, v_kind)
  ON CONFLICT (user_id) DO UPDATE
    SET venue_id = EXCLUDED.venue_id, store_url = EXCLUDED.store_url, url_kind = EXCLUDED.url_kind, updated_at = NOW();
  RETURN jsonb_build_object('ok', true, 'venue_id', v_venue);
END $$;

-- 4. 개설 검사에 직접 입력 장소(6b, 7)를 더한다. 나머지는 20270113000000과 같다
CREATE OR REPLACE FUNCTION create_slot_core(
  p_category TEXT, p_venue_id UUID, p_title TEXT, p_description TEXT,
  p_start TIMESTAMPTZ, p_duration_min INT, p_min INT, p_max INT,
  p_women_only BOOLEAN, p_similar_age BOOLEAN, p_main_language TEXT,
  p_meeting_point_text TEXT DEFAULT NULL, p_details JSONB DEFAULT '{}',
  p_share_social BOOLEAN DEFAULT FALSE
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid           UUID := auth.uid();
  v_user          users%ROWTYPE;
  v_cat           activity_categories%ROWTYPE;
  v_venue         venues%ROWTYPE;
  v_non_partner   BOOLEAN;
  v_lead_rules    JSONB;
  v_min_lead      INT;
  v_max_lead      INT;
  v_confirm_hours INT;
  v_min           INT;
  v_max           INT;
  v_end           TIMESTAMPTZ;
  v_confirm       TIMESTAMPTZ;
  v_req           venue_requests%ROWTYPE;
  v_approval      UUID;
  v_limit         INT;
  v_busy          INT;
  v_method        TEXT;
  v_id            UUID;
BEGIN
  -- 1~2
  IF v_uid IS NULL THEN RETURN jsonb_build_object('ok',false,'code','AUTH_REQUIRED'); END IF;
  SELECT * INTO v_user FROM users WHERE id = v_uid;
  IF NOT FOUND OR NOT v_user.is_onboarded OR v_user.is_suspended THEN
    RETURN jsonb_build_object('ok',false,'code','PROFILE_INCOMPLETE');
  END IF;

  -- 3
  SELECT * INTO v_cat FROM activity_categories WHERE code = p_category AND enabled;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','CATEGORY_DISABLED'); END IF;

  -- 4
  IF v_cat.min_age >= 19 AND v_user.adult_confirmed_at IS NULL THEN
    RETURN jsonb_build_object('ok',false,'code','ADULT_REQUIRED');
  END IF;

  -- 5
  IF v_cat.host_trust_required AND NOT can_host(v_uid) THEN
    RETURN jsonb_build_object('ok',false,'code','HOST_VERIFICATION_REQUIRED');
  END IF;

  -- 6
  SELECT * INTO v_venue FROM venues
   WHERE id = p_venue_id AND active AND verification_status = 'approved';
  IF NOT FOUND OR NOT (v_venue.venue_type = ANY (v_cat.allowed_venue_types)) THEN
    RETURN jsonb_build_object('ok',false,'code','VENUE_INVALID');
  END IF;
  -- 6a: 점포 장소(source='store')는 그 점포 계정만 연다(D-21b, JT-312)
  IF v_venue.source = 'store' AND v_venue.owner_user_id IS DISTINCT FROM v_uid THEN
    RETURN jsonb_build_object('ok',false,'code','VENUE_INVALID');
  END IF;
  -- 6b: 직접 입력 장소(source='user_added')는 create_free_venue_slot이 모임 하나를 위해 만든 행이다(JT-313).
  --     입력한 호스트만, 아직 모임이 없을 때 한 번만 쓴다(다른 모임에 다시 쓰지 않는다)
  IF v_venue.source = 'user_added'
     AND (v_venue.owner_user_id IS DISTINCT FROM v_uid OR EXISTS (SELECT 1 FROM slots WHERE venue_id = p_venue_id)) THEN
    RETURN jsonb_build_object('ok',false,'code','VENUE_INVALID');
  END IF;

  -- 7: 제휴가 필요한 카테고리에서 비제휴 장소 = 비제휴 흐름. 운영자 승인 장소(curated)만 허용(BR-19).
  --    자기 점포(store)는 승인 흐름이 아니다. 시간 규칙은 제휴 값, 체크인은 host_code, 혜택 없음, 동시 1개(D-21b)
  --    직접 입력 장소(user_added)도 승인 흐름이 아니다. 시간 규칙은 제휴 값(D-21c), host_code, 혜택 없음, 동시 1개(JT-313)
  v_non_partner := v_cat.requires_partner_venue AND NOT v_venue.is_partner AND v_venue.source NOT IN ('store','user_added');
  IF v_non_partner AND (NOT v_cat.allow_non_partner_venue OR v_venue.source <> 'curated') THEN
    RETURN jsonb_build_object('ok',false,'code','VENUE_NOT_PARTNER');
  END IF;

  -- 8
  IF p_women_only AND v_user.gender IS DISTINCT FROM 'female' THEN
    RETURN jsonb_build_object('ok',false,'code','WOMEN_ONLY_HOST_REQUIRED');
  END IF;

  -- 9~10: 개설 가능 시간 (BR-20)
  v_lead_rules    := CASE WHEN v_non_partner THEN v_cat.non_partner_rules ELSE v_cat.rules END;
  v_min_lead      := COALESCE((v_lead_rules->>'min_lead_hours')::INT, CASE WHEN v_non_partner THEN 6 ELSE 3 END);
  v_max_lead      := (v_cat.rules->>'max_lead_hours')::INT;
  v_confirm_hours := COALESCE((v_lead_rules->>'confirm_hours_before')::INT, CASE WHEN v_non_partner THEN 3 ELSE 1 END);

  IF p_start < NOW() + make_interval(hours => v_min_lead) THEN
    RETURN jsonb_build_object('ok',false,'code','START_TOO_SOON','min_lead_hours',v_min_lead);
  END IF;
  IF v_max_lead IS NOT NULL AND p_start > NOW() + make_interval(hours => v_max_lead) THEN
    RETURN jsonb_build_object('ok',false,'code','START_TOO_FAR','max_lead_hours',v_max_lead);
  END IF;

  v_min     := COALESCE(p_min, v_cat.default_min);
  v_max     := COALESCE(p_max, v_cat.default_max);
  v_end     := p_start + make_interval(mins => COALESCE(p_duration_min, v_cat.default_duration_min));
  v_confirm := p_start - make_interval(hours => v_confirm_hours);

  -- 11: 모집 창이 1시간도 안 되면 개설하지 않는다
  IF v_confirm < NOW() + INTERVAL '1 hour' THEN
    RETURN jsonb_build_object('ok',false,'code','START_TOO_SOON','min_lead_hours',v_confirm_hours + 1);
  END IF;

  -- 12: 종료 시각 상한(Asia/Seoul). 자정을 넘기는 모임은 별도 규칙이 필요하다.
  IF v_cat.rules ? 'latest_end_local'
     AND (v_end AT TIME ZONE 'Asia/Seoul')::TIME > (v_cat.rules->>'latest_end_local')::TIME THEN
    RETURN jsonb_build_object('ok',false,'code','END_TOO_LATE','latest_end_local',v_cat.rules->>'latest_end_local');
  END IF;

  -- 13: 비제휴 흐름은 승인된 요청(1회용) 또는 점포의 상시 허용이 필요하다
  IF v_non_partner THEN
    SELECT * INTO v_req FROM venue_requests
     WHERE user_id = v_uid AND status = 'approved' AND used_slot_id IS NULL
       AND category_code = p_category AND approved_venue_id = p_venue_id
       AND p_start >= approved_start AND v_end <= approved_end AND v_max <= approved_party_max
     ORDER BY approved_start
     LIMIT 1
     FOR UPDATE;
    IF FOUND THEN
      v_approval := v_req.id;
    ELSIF v_venue.standing_approval AND v_max <= v_venue.max_party_size THEN
      v_approval := NULL;
    ELSE
      SELECT * INTO v_req FROM venue_requests
       WHERE user_id = v_uid AND status = 'approved' AND used_slot_id IS NULL
         AND category_code = p_category AND approved_venue_id = p_venue_id
       ORDER BY approved_start
       LIMIT 1;
      IF FOUND THEN
        RETURN jsonb_build_object('ok',false,'code','APPROVAL_OUT_OF_RANGE',
          'approved_start',v_req.approved_start,'approved_end',v_req.approved_end,
          'party_max',v_req.approved_party_max);
      ELSIF v_venue.standing_approval THEN
        RETURN jsonb_build_object('ok',false,'code','APPROVAL_OUT_OF_RANGE','party_max',v_venue.max_party_size);
      END IF;
      RETURN jsonb_build_object('ok',false,'code','VENUE_APPROVAL_REQUIRED');
    END IF;
  END IF;

  -- 14: 장소 수용량 (BR-12). 같은 장소의 동시 개설을 직렬화한다. 비제휴 장소의 상한은 1.
  PERFORM pg_advisory_xact_lock(hashtext('jt:venue:' || p_venue_id::TEXT));
  v_limit := CASE WHEN v_venue.is_partner THEN v_venue.max_concurrent_slots
                  ELSE LEAST(v_venue.max_concurrent_slots, 1) END;
  SELECT COUNT(*) INTO v_busy FROM slots
   WHERE venue_id = p_venue_id AND status IN ('open','confirmed','full')
     AND tstzrange(start_time, end_time) && tstzrange(p_start, v_end);
  IF v_busy >= v_limit THEN
    RETURN jsonb_build_object('ok',false,'code','VENUE_BUSY');
  END IF;

  -- 체크인 방식은 슬롯에 확정한다 (BR-21)
  v_method := CASE WHEN v_venue.is_partner AND v_cat.checkin_method = 'venue_qr' THEN 'venue_qr' ELSE 'host_code' END;

  -- 15: 슬롯·승인 사용 기록·호스트 참가를 한 블록에서. 시간 겹침이면 모두 롤백.
  BEGIN
    INSERT INTO slots (host_id, category_code, venue_id, title, description, start_time, end_time,
                       min_participants, max_participants, women_only, similar_age_preferred,
                       main_language, meeting_point_text, ticket_policy, cancel_deadline, details,
                       checkin_method, confirm_deadline, venue_source, approval_id)
    VALUES (v_uid, p_category, p_venue_id, p_title, p_description, p_start, v_end,
            v_min, v_max, p_women_only, p_similar_age,
            p_main_language, p_meeting_point_text,
            CASE WHEN v_cat.requires_ticket THEN 'each_buys_own' ELSE 'none' END,
            p_start - INTERVAL '2 hours', COALESCE(p_details, '{}'),
            v_method, v_confirm, v_venue.source, v_approval)
    RETURNING id INTO v_id;

    IF v_approval IS NOT NULL THEN
      UPDATE venue_requests SET used_slot_id = v_id, updated_at = NOW() WHERE id = v_approval;
    END IF;

    INSERT INTO participants (slot_id, user_id, role, status, during, share_social)
    VALUES (v_id, v_uid, 'host', 'joined', tstzrange(p_start, v_end), COALESCE(p_share_social, FALSE));
  EXCEPTION WHEN exclusion_violation THEN
    RETURN jsonb_build_object('ok',false,'code','TIME_CONFLICT');
  END;

  PERFORM refresh_slot_status(v_id);
  RETURN jsonb_build_object('ok', true, 'slot_id', v_id);
END $$;

-- 5. 장소 직접 입력 개설
-- 검사: TERMS_UPDATED → AUTH_REQUIRED → PROFILE_INCOMPLETE → CATEGORY_DISABLED → FREE_VENUE_NOT_ALLOWED
--       → INVALID_INPUT(장소 이름 1~80자, 주소 1~200자, 있는 지역) → 이후는 create_slot과 같다(ADULT_REQUIRED부터)
-- 반환: create_slot과 같다. 실패하면 만든 장소 행을 지운다
CREATE OR REPLACE FUNCTION create_free_venue_slot(
  p_category TEXT, p_place_name TEXT, p_place_address TEXT, p_area_code TEXT,
  p_title TEXT, p_description TEXT,
  p_start TIMESTAMPTZ, p_duration_min INT, p_min INT, p_max INT,
  p_women_only BOOLEAN, p_similar_age BOOLEAN, p_main_language TEXT,
  p_meeting_point_text TEXT DEFAULT NULL, p_details JSONB DEFAULT '{}'::JSONB, p_share_social BOOLEAN DEFAULT FALSE
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid     UUID := auth.uid();
  v_user    users%ROWTYPE;
  v_cat     activity_categories%ROWTYPE;
  v_name    TEXT := btrim(p_place_name);
  v_address TEXT := btrim(p_place_address);
  v_venue   UUID;
  v_result  JSONB;
BEGIN
  IF legal_consent_outdated(v_uid) THEN RETURN jsonb_build_object('ok',false,'code','TERMS_UPDATED'); END IF;
  IF v_uid IS NULL THEN RETURN jsonb_build_object('ok',false,'code','AUTH_REQUIRED'); END IF;
  SELECT * INTO v_user FROM users WHERE id = v_uid;
  IF NOT FOUND OR NOT v_user.is_onboarded OR v_user.is_suspended THEN
    RETURN jsonb_build_object('ok',false,'code','PROFILE_INCOMPLETE');
  END IF;
  SELECT * INTO v_cat FROM activity_categories WHERE code = p_category AND enabled;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','CATEGORY_DISABLED'); END IF;
  IF NOT v_cat.allow_free_venue THEN RETURN jsonb_build_object('ok',false,'code','FREE_VENUE_NOT_ALLOWED'); END IF;
  IF v_name IS NULL OR length(v_name) NOT BETWEEN 1 AND 80
     OR v_address IS NULL OR length(v_address) NOT BETWEEN 1 AND 200
     OR NOT EXISTS (SELECT 1 FROM areas WHERE code = p_area_code AND enabled) THEN
    RETURN jsonb_build_object('ok',false,'code','INVALID_INPUT');
  END IF;

  -- 장소 유형은 카테고리의 첫 허용 유형(데이터 값)
  INSERT INTO venues (venue_type, source, verification_status, name_ko, name_en, area_code, address,
                      max_concurrent_slots, owner_user_id)
  VALUES (v_cat.allowed_venue_types[1], 'user_added', 'approved', v_name, v_name, p_area_code, '', 1, v_uid)
  RETURNING id INTO v_venue;
  INSERT INTO user_added_places (venue_id, address) VALUES (v_venue, v_address);

  v_result := create_slot_core(p_category, v_venue, p_title, p_description, p_start, p_duration_min, p_min, p_max,
                               p_women_only, p_similar_age, p_main_language, p_meeting_point_text, p_details, p_share_social);
  IF NOT COALESCE((v_result->>'ok')::BOOLEAN, FALSE) THEN
    DELETE FROM venues WHERE id = v_venue;
  END IF;
  RETURN v_result;
END $$;

-- 6. 직접 입력 장소의 주소: 로그인 사용자만(모임을 볼 수 있을 때, 호스트 포함).
--    Women Only 모임은 참가자가 아닌 비여성에게, 차단 관계(방향 무관)에는 보이지 않는다(BR-16과 같다).
--    직접 입력 장소가 아니면 NULL
CREATE OR REPLACE FUNCTION get_slot_place_address(p_slot_id UUID) RETURNS TEXT
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid    UUID := auth.uid();
  v_slot   slots%ROWTYPE;
  v_joined BOOLEAN;
BEGIN
  IF v_uid IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO v_slot FROM slots WHERE id = p_slot_id;
  IF NOT FOUND OR v_slot.venue_source IS DISTINCT FROM 'user_added' THEN RETURN NULL; END IF;
  v_joined := EXISTS (SELECT 1 FROM participants pm WHERE pm.slot_id = p_slot_id AND pm.user_id = v_uid);
  IF v_slot.host_id <> v_uid THEN
    -- slots_read와 같은 범위
    IF v_slot.status NOT IN ('open','confirmed','full') AND NOT v_joined THEN RETURN NULL; END IF;
    IF v_slot.women_only
       AND NOT EXISTS (SELECT 1 FROM participants pm WHERE pm.slot_id = p_slot_id AND pm.user_id = v_uid
                          AND pm.status IN ('joined','checked_in'))
       AND (SELECT gender FROM users WHERE id = v_uid) IS DISTINCT FROM 'female' THEN
      RETURN NULL;
    END IF;
    IF EXISTS (SELECT 1 FROM blocks b
                WHERE (b.blocker_id = v_uid AND b.blocked_id = v_slot.host_id)
                   OR (b.blocked_id = v_uid AND b.blocker_id = v_slot.host_id)) THEN
      RETURN NULL;
    END IF;
  END IF;
  RETURN (SELECT address FROM user_added_places WHERE venue_id = v_slot.venue_id);
END $$;

REVOKE ALL ON FUNCTION create_free_venue_slot(TEXT,TEXT,TEXT,TEXT,TEXT,TEXT,TIMESTAMPTZ,INT,INT,INT,BOOLEAN,BOOLEAN,TEXT,TEXT,JSONB,BOOLEAN),
                       get_slot_place_address(UUID)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION create_free_venue_slot(TEXT,TEXT,TEXT,TEXT,TEXT,TEXT,TIMESTAMPTZ,INT,INT,INT,BOOLEAN,BOOLEAN,TEXT,TEXT,JSONB,BOOLEAN),
                          get_slot_place_address(UUID)
  TO authenticated, service_role;
