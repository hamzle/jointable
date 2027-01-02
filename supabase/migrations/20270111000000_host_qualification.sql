-- JT-310(D-21): 호스트 자격을 "SNS 연결 1개 이상(미인증 포함) 또는 본인 인증"으로 넓힌다.
-- 인증 여부(is_trust_verified, slot_roster.sns_verified·id_verified)는 배지로만 쓴다.
-- 여성 전용 모임도 같은 기준이다(D-21e: 여성으로 온보딩한 미확인 호스트도 연다). 성별 검사는 그대로 create_slot이 한다.
--
-- create_slot_core·request_venue_slot_core는 20261217000100_v2_2_non_partner_venues.sql의 정의(20270101000000에서
-- 이름만 *_core로 바뀜)에서 5번 검사의 is_trust_verified(v_uid)만 can_host(v_uid)로 바꿨다. 나머지 본문은 같다.
-- CREATE OR REPLACE라 실행 권한(모두 회수, 바깥 함수만 호출)은 그대로 유지된다.

CREATE OR REPLACE FUNCTION can_host(p_user UUID) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM social_links sl WHERE sl.user_id = p_user)
      OR EXISTS (SELECT 1 FROM identity_verifications iv WHERE iv.user_id = p_user);
$$;
REVOKE ALL ON FUNCTION can_host(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION can_host(UUID) TO service_role;
COMMENT ON FUNCTION can_host(UUID) IS '호스트 자격(D-21): SNS 연결(미인증 포함) 또는 본인 인증이 1건 이상';
COMMENT ON FUNCTION is_trust_verified(UUID) IS '확인된 호스트 배지(D-21): 인증된 SNS(verified_*) 또는 본인 인증. 개설 자격은 can_host';
COMMENT ON COLUMN activity_categories.host_trust_required IS 'TRUE면 호스트 자격(can_host: SNS 연결 또는 본인 인증) 필요(D-21)';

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

  -- 7: 제휴가 필요한 카테고리에서 비제휴 장소 = 비제휴 흐름. 운영자 승인 장소(curated)만 허용(BR-19).
  v_non_partner := v_cat.requires_partner_venue AND NOT v_venue.is_partner;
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

CREATE OR REPLACE FUNCTION request_venue_slot_core(
  p_category TEXT, p_place_name TEXT, p_place_address TEXT, p_place_link TEXT,
  p_desired_start TIMESTAMPTZ, p_party_size INT, p_note TEXT DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid          UUID := auth.uid();
  v_user         users%ROWTYPE;
  v_cat          activity_categories%ROWTYPE;
  v_name         TEXT := btrim(COALESCE(p_place_name, ''));
  v_request_lead INT;
  v_max_lead     INT;
  v_open         INT;
  v_id           UUID;
BEGIN
  IF v_uid IS NULL THEN RETURN jsonb_build_object('ok',false,'code','AUTH_REQUIRED'); END IF;
  SELECT * INTO v_user FROM users WHERE id = v_uid;
  IF NOT FOUND OR NOT v_user.is_onboarded OR v_user.is_suspended THEN
    RETURN jsonb_build_object('ok',false,'code','PROFILE_INCOMPLETE');
  END IF;

  SELECT * INTO v_cat FROM activity_categories WHERE code = p_category AND enabled;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','CATEGORY_DISABLED'); END IF;
  IF NOT v_cat.allow_non_partner_venue THEN
    RETURN jsonb_build_object('ok',false,'code','NON_PARTNER_NOT_ALLOWED');
  END IF;
  IF v_cat.min_age >= 19 AND v_user.adult_confirmed_at IS NULL THEN
    RETURN jsonb_build_object('ok',false,'code','ADULT_REQUIRED');
  END IF;
  IF v_cat.host_trust_required AND NOT can_host(v_uid) THEN
    RETURN jsonb_build_object('ok',false,'code','HOST_VERIFICATION_REQUIRED');
  END IF;

  IF char_length(v_name) NOT BETWEEN 1 AND 120
     OR char_length(COALESCE(p_place_address, '')) > 300
     OR char_length(COALESCE(p_place_link, '')) > 500
     OR char_length(COALESCE(p_note, '')) > 500
     OR p_party_size IS NULL OR p_party_size NOT BETWEEN 2 AND 12
     OR p_desired_start IS NULL THEN
    RETURN jsonb_build_object('ok',false,'code','INVALID_INPUT');
  END IF;

  v_request_lead := COALESCE((v_cat.non_partner_rules->>'request_lead_hours')::INT, 24);
  IF p_desired_start < NOW() + make_interval(hours => v_request_lead) THEN
    RETURN jsonb_build_object('ok',false,'code','REQUEST_TOO_SOON','min_lead_hours',v_request_lead);
  END IF;
  v_max_lead := (v_cat.rules->>'max_lead_hours')::INT;
  IF v_max_lead IS NOT NULL AND p_desired_start > NOW() + make_interval(hours => v_max_lead) THEN
    RETURN jsonb_build_object('ok',false,'code','START_TOO_FAR','max_lead_hours',v_max_lead);
  END IF;

  -- 처리 중이거나 미사용 승인 상태인 요청은 사용자당 2건까지 (BR-23). 같은 사용자의 동시 요청을 직렬화.
  PERFORM pg_advisory_xact_lock(hashtext('jt:venue_request:' || v_uid::TEXT));
  SELECT COUNT(*) INTO v_open FROM venue_requests
   WHERE user_id = v_uid
     AND (status IN ('new','contacting') OR (status = 'approved' AND used_slot_id IS NULL));
  IF v_open >= 2 THEN RETURN jsonb_build_object('ok',false,'code','TOO_MANY_REQUESTS'); END IF;

  INSERT INTO venue_requests (user_id, category_code, place_name, place_address, place_link,
                              desired_start, party_size, note)
  VALUES (v_uid, p_category, v_name, NULLIF(btrim(p_place_address), ''), NULLIF(btrim(p_place_link), ''),
          p_desired_start, p_party_size, NULLIF(btrim(p_note), ''))
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('ok', true, 'request_id', v_id);
END $$;
