-- =====================================================================
-- JoinTable v2.2 (재구성)
-- 원본 jointable_v2_2_schema.sql을 받지 못해 docs/01-domain-rules.md, docs/02-rpc-contract.md를
-- 기준으로 v2.1 위에 차이만 적용한다. 원본을 받으면 이 파일과 대조한다.
--
--  1. 장소 출처·검증 상태·상시 허용 (venues.source, verification_status, standing_approval)
--  2. 카테고리 개설 규칙 (rules.max_lead_hours, confirm_hours_before / allow_non_partner_venue, non_partner_rules)
--  3. 비제휴 장소 요청 (venue_requests + RPC 4종)                         BR-19, BR-23
--  4. 슬롯에 확정되는 값 (checkin_method, confirm_deadline, venue_source, approval_id)  BR-21, 불변식 14
--  5. create_slot 검사 순서 (02 2.2)                                       BR-12, BR-18~20
--  6. 체크인 방식 검사, host_code 방문 인증 규칙                           BR-21, BR-22
--  7. slot_maintenance: confirm_deadline 기준 자동 취소 + 요청 만료         BR-09
--  8. RLS·권한
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. venues
-- ---------------------------------------------------------------------
ALTER TABLE venues
  ADD COLUMN source TEXT NOT NULL DEFAULT 'curated'
    CHECK (source IN ('partner','curated','user_added')),           -- user_added는 후속(현재 미사용, G16)
  ADD COLUMN verification_status TEXT NOT NULL DEFAULT 'approved'
    CHECK (verification_status IN ('pending','approved','flagged','blocked')),
  ADD COLUMN standing_approval BOOLEAN NOT NULL DEFAULT FALSE,        -- 점포가 요청 없이 모임을 상시 허용
  ADD COLUMN max_party_size INT CHECK (max_party_size BETWEEN 2 AND 12);

UPDATE venues SET source = 'partner' WHERE is_partner;

-- 기존 행만 채우고, 새 행은 출처와 검증 상태를 명시해서 넣게 한다(02 3.6).
ALTER TABLE venues ALTER COLUMN source DROP DEFAULT;
ALTER TABLE venues ALTER COLUMN verification_status SET DEFAULT 'pending';

-- is_partner는 source에서 계산한다(02 3.6: curated면 자동으로 false).
ALTER TABLE venues DROP COLUMN is_partner;
ALTER TABLE venues ADD COLUMN is_partner BOOLEAN GENERATED ALWAYS AS (source = 'partner') STORED;

ALTER TABLE venues ADD CONSTRAINT venues_standing_chk
  CHECK (NOT standing_approval OR (source <> 'partner' AND max_party_size IS NOT NULL));

-- ---------------------------------------------------------------------
-- 2. activity_categories
-- ---------------------------------------------------------------------
ALTER TABLE activity_categories
  ADD COLUMN allow_non_partner_venue BOOLEAN NOT NULL DEFAULT FALSE,  -- requires_partner_venue일 때 운영자 승인 비제휴 허용
  ADD COLUMN non_partner_rules JSONB NOT NULL DEFAULT '{}';            -- request_lead_hours, min_lead_hours, confirm_hours_before

ALTER TABLE activity_categories ADD CONSTRAINT activity_categories_non_partner_chk
  CHECK (NOT allow_non_partner_venue OR requires_partner_venue);

-- rules 키: min_lead_hours(기본 3), max_lead_hours(없으면 상한 없음), confirm_hours_before(기본 1),
--           latest_end_local('HH:MM', Asia/Seoul). 시작값이며 파일럿 성사율을 보고 조정한다(01 3.1).
UPDATE activity_categories SET rules = '{"min_lead_hours": 3, "max_lead_hours": 72, "confirm_hours_before": 1}'
 WHERE code IN ('dining_meal','dining_drink');
UPDATE activity_categories SET rules = '{"min_lead_hours": 6, "max_lead_hours": 168, "confirm_hours_before": 1}'
 WHERE code IN ('tour_palace','tour_museum');
UPDATE activity_categories
   SET rules = '{"min_lead_hours": 6, "max_lead_hours": 168, "confirm_hours_before": 1, "latest_end_local": "17:30"}'
 WHERE code = 'tour_trail';
UPDATE activity_categories SET rules = '{"min_lead_hours": 24, "max_lead_hours": 720, "confirm_hours_before": 1}'
 WHERE code = 'show_kpop';

-- 비제휴 장소(운영자 승인)는 dining_meal만. 비제휴 주점은 허용하지 않는다(G16).
UPDATE activity_categories
   SET allow_non_partner_venue = TRUE,
       non_partner_rules = '{"request_lead_hours": 24, "min_lead_hours": 6, "confirm_hours_before": 3}'
 WHERE code = 'dining_meal';

-- ---------------------------------------------------------------------
-- 3. venue_requests
-- ---------------------------------------------------------------------
CREATE TABLE venue_requests (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category_code      TEXT NOT NULL REFERENCES activity_categories(code),
  place_name         TEXT NOT NULL CHECK (char_length(place_name) BETWEEN 1 AND 120),
  place_address      TEXT CHECK (char_length(place_address) <= 300),
  place_link         TEXT CHECK (char_length(place_link) <= 500),   -- 운영자가 장소를 식별하는 용도
  desired_start      TIMESTAMPTZ NOT NULL,
  party_size         INT NOT NULL CHECK (party_size BETWEEN 2 AND 12),
  note               TEXT CHECK (char_length(note) <= 500),         -- 개인정보를 쓰지 않도록 안내한다
  status             TEXT NOT NULL DEFAULT 'new'
                     CHECK (status IN ('new','contacting','approved','rejected','expired','cancelled')),
  handled_by         UUID REFERENCES users(id) ON DELETE SET NULL,  -- 처리 운영자(감사용, G15)
  approved_venue_id  UUID REFERENCES venues(id) ON DELETE RESTRICT,
  approved_start     TIMESTAMPTZ,
  approved_end       TIMESTAMPTZ,
  approved_party_max INT CHECK (approved_party_max BETWEEN 2 AND 12),
  reject_reason      TEXT CHECK (reject_reason IN ('closed','no_group','too_far','type_not_allowed','no_answer','other')),
  used_slot_id       UUID UNIQUE REFERENCES slots(id) ON DELETE SET NULL,  -- 승인은 1회용(불변식 11)
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at        TIMESTAMPTZ,
  cancelled_at       TIMESTAMPTZ,
  CONSTRAINT venue_requests_approved_chk CHECK (
    status <> 'approved' OR (approved_venue_id IS NOT NULL AND approved_start IS NOT NULL
                             AND approved_end > approved_start AND approved_party_max IS NOT NULL)),
  CONSTRAINT venue_requests_rejected_chk CHECK (status <> 'rejected' OR reject_reason IS NOT NULL)
);
CREATE INDEX idx_venue_requests_user   ON venue_requests (user_id, status);
CREATE INDEX idx_venue_requests_status ON venue_requests (status, created_at);

-- ---------------------------------------------------------------------
-- 4. slots: 개설 시 확정되는 값
-- ---------------------------------------------------------------------
ALTER TABLE slots
  ADD COLUMN checkin_method   TEXT CHECK (checkin_method IN ('venue_qr','host_code')),
  ADD COLUMN confirm_deadline TIMESTAMPTZ,      -- 이 시각까지 min 미달이면 자동 취소
  ADD COLUMN venue_source     TEXT CHECK (venue_source IN ('partner','curated','user_added')),  -- 개설 시점 스냅샷
  ADD COLUMN approval_id      UUID REFERENCES venue_requests(id) ON DELETE SET NULL;

UPDATE slots s
   SET checkin_method   = CASE WHEN v.is_partner AND c.checkin_method = 'venue_qr' THEN 'venue_qr' ELSE 'host_code' END,
       confirm_deadline = s.start_time - INTERVAL '1 hour',
       venue_source     = v.source
  FROM venues v, activity_categories c
 WHERE v.id = s.venue_id AND c.code = s.category_code;

ALTER TABLE slots
  ALTER COLUMN checkin_method   SET NOT NULL,
  ALTER COLUMN confirm_deadline SET NOT NULL,
  ALTER COLUMN venue_source     SET NOT NULL;

CREATE INDEX idx_slots_confirm_deadline ON slots (confirm_deadline) WHERE status = 'open';

-- 불변식 14: checkin_method와 confirm_deadline은 개설 후 바뀌지 않는다.
CREATE OR REPLACE FUNCTION slots_guard_fixed_columns() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.checkin_method IS DISTINCT FROM OLD.checkin_method
     OR NEW.confirm_deadline IS DISTINCT FROM OLD.confirm_deadline THEN
    RAISE EXCEPTION 'slots.checkin_method and slots.confirm_deadline are fixed at creation';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION slots_guard_fixed_columns() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER slots_fixed_columns
  BEFORE UPDATE OF checkin_method, confirm_deadline ON slots
  FOR EACH ROW EXECUTE FUNCTION slots_guard_fixed_columns();

-- ---------------------------------------------------------------------
-- 5. create_slot (02 2.2 검사 순서)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION create_slot(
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
  IF v_cat.host_trust_required AND NOT is_trust_verified(v_uid) THEN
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

-- ---------------------------------------------------------------------
-- 3-2. 비제휴 장소 요청 RPC
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION request_venue_slot(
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
  IF v_cat.host_trust_required AND NOT is_trust_verified(v_uid) THEN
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

CREATE OR REPLACE FUNCTION cancel_venue_request(p_request_id UUID) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_req venue_requests%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RETURN jsonb_build_object('ok',false,'code','AUTH_REQUIRED'); END IF;
  SELECT * INTO v_req FROM venue_requests WHERE id = p_request_id AND user_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','REQUEST_NOT_FOUND'); END IF;
  IF NOT (v_req.status IN ('new','contacting') OR (v_req.status = 'approved' AND v_req.used_slot_id IS NULL)) THEN
    RETURN jsonb_build_object('ok',false,'code','REQUEST_NOT_CANCELLABLE');
  END IF;
  -- 승인된 요청의 취소는 운영자가 점포에 알려야 한다(G14): status='cancelled' AND resolved_at IS NOT NULL로 조회
  UPDATE venue_requests SET status = 'cancelled', cancelled_at = NOW(), updated_at = NOW() WHERE id = p_request_id;
  RETURN jsonb_build_object('ok', true);
END $$;

-- 운영자 전용(service role). 운영자 권한은 앱 서버가 먼저 검증하고, p_operator는 감사용으로 기록한다(G15).
CREATE OR REPLACE FUNCTION set_venue_request_contacting(p_request_id UUID, p_operator UUID) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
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

-- ---------------------------------------------------------------------
-- 6. 체크인
-- ---------------------------------------------------------------------
-- QR 서명·장소 일치·slots.checkin_method='venue_qr' 확인은 호출 전에 서버가 한다(02 3.1).
CREATE OR REPLACE FUNCTION perform_check_in(p_user_id UUID, p_slot_id UUID) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_slot    slots%ROWTYPE;
  v_part    participants%ROWTYPE;
  v_benefit venue_benefits%ROWTYPE;
  v_checked INT;
BEGIN
  -- 슬롯 행을 잠가 같은 모임의 체크인을 직렬화한다(BR-22 소급 인증이 두 번 일어나지 않게).
  SELECT * INTO v_slot FROM slots WHERE id = p_slot_id FOR UPDATE;
  IF NOT FOUND OR v_slot.status NOT IN ('confirmed','full') THEN
    RETURN jsonb_build_object('ok',false,'code','SLOT_NOT_CONFIRMED');
  END IF;
  IF NOW() < v_slot.start_time - INTERVAL '30 minutes' OR NOW() > v_slot.end_time THEN
    RETURN jsonb_build_object('ok',false,'code','OUT_OF_WINDOW');
  END IF;

  SELECT * INTO v_part FROM participants
   WHERE slot_id = p_slot_id AND user_id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NOT_JOINED'); END IF;
  IF v_part.status = 'checked_in' THEN RETURN jsonb_build_object('ok',false,'code','ALREADY_CHECKED_IN'); END IF;
  IF v_part.status <> 'joined' THEN RETURN jsonb_build_object('ok',false,'code','NOT_JOINED'); END IF;

  UPDATE participants SET status = 'checked_in', checked_in_at = NOW() WHERE id = v_part.id;
  SELECT COUNT(*) INTO v_checked FROM participants WHERE slot_id = p_slot_id AND status = 'checked_in';

  -- 방문 인증 (BR-22)
  IF v_slot.checkin_method = 'venue_qr' THEN
    UPDATE users SET verified_visits = verified_visits + 1 WHERE id = p_user_id;
  ELSIF v_checked = v_slot.min_participants THEN
    -- min에 도달하는 순간: 먼저 체크인한 사람까지 전원 소급 +1
    UPDATE users SET verified_visits = verified_visits + 1
     WHERE id IN (SELECT user_id FROM participants WHERE slot_id = p_slot_id AND status = 'checked_in');
  ELSIF v_checked > v_slot.min_participants THEN
    UPDATE users SET verified_visits = verified_visits + 1 WHERE id = p_user_id;
  END IF;

  -- 체크인 인원이 기준 이상이면, 체크인한 모든 참가자에게 혜택 발급(1인 1회)
  FOR v_benefit IN
    SELECT * FROM venue_benefits
     WHERE venue_id = v_slot.venue_id AND active
       AND (valid_from IS NULL OR valid_from <= NOW())
       AND (valid_to   IS NULL OR valid_to   >= NOW())
       AND min_checked_in <= v_checked
  LOOP
    INSERT INTO benefit_redemptions (participant_id, benefit_id)
    SELECT pp.id, v_benefit.id FROM participants pp
     WHERE pp.slot_id = p_slot_id AND pp.status = 'checked_in'
    ON CONFLICT (participant_id, benefit_id) DO NOTHING;
  END LOOP;

  RETURN jsonb_build_object('ok', true, 'checked_in_count', v_checked);
END $$;

CREATE OR REPLACE FUNCTION issue_checkin_code(p_slot_id UUID) RETURNS JSONB   -- 호스트 전용
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_slot slots%ROWTYPE;
  v_code TEXT := lpad((floor(random() * 1000000))::int::text, 6, '0');
BEGIN
  SELECT * INTO v_slot FROM slots WHERE id = p_slot_id;
  IF NOT FOUND OR v_slot.host_id IS DISTINCT FROM auth.uid() THEN
    RETURN jsonb_build_object('ok',false,'code','HOST_ONLY');
  END IF;
  IF v_slot.checkin_method <> 'host_code' THEN
    RETURN jsonb_build_object('ok',false,'code','CHECKIN_METHOD_MISMATCH');
  END IF;
  IF NOW() < v_slot.start_time - INTERVAL '30 minutes' OR NOW() > v_slot.end_time THEN
    RETURN jsonb_build_object('ok',false,'code','OUT_OF_WINDOW');
  END IF;
  INSERT INTO slot_checkin_codes (slot_id, code, expires_at)
  VALUES (p_slot_id, v_code, NOW() + INTERVAL '10 minutes')
  ON CONFLICT (slot_id) DO UPDATE SET code = EXCLUDED.code, expires_at = EXCLUDED.expires_at;
  RETURN jsonb_build_object('ok', true, 'code', v_code);
END $$;

CREATE OR REPLACE FUNCTION check_in_with_code(p_slot_id UUID, p_code TEXT) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_method TEXT;
BEGIN
  IF auth.uid() IS NULL THEN RETURN jsonb_build_object('ok',false,'code','AUTH_REQUIRED'); END IF;
  SELECT checkin_method INTO v_method FROM slots WHERE id = p_slot_id;
  IF FOUND AND v_method <> 'host_code' THEN
    RETURN jsonb_build_object('ok',false,'code','CHECKIN_METHOD_MISMATCH');
  END IF;
  -- 무차별 대입 방지: 앱 서버 단에서 사용자·슬롯별 시도 횟수 제한(Rate limit)을 반드시 병행(G10)
  IF NOT EXISTS (SELECT 1 FROM slot_checkin_codes
                  WHERE slot_id = p_slot_id AND code = p_code AND expires_at > NOW()) THEN
    RETURN jsonb_build_object('ok',false,'code','INVALID_CODE');
  END IF;
  RETURN perform_check_in(auth.uid(), p_slot_id);
END $$;

-- ---------------------------------------------------------------------
-- 7. 정기 작업 (5분 주기, 등록은 JT-901): 자동 취소 → 노쇼 → 완료 → 요청 만료
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION slot_maintenance() RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  -- 1) confirm_deadline까지 min 미달 → 슬롯 취소, 참가자도 cancelled(시간대 점유 해제), 알림
  WITH cancelled AS (
    UPDATE slots SET status = 'cancelled'
     WHERE status = 'open' AND confirm_deadline <= NOW()
    RETURNING id
  ), released AS (
    UPDATE participants p SET status = 'cancelled', cancelled_at = NOW()
      FROM cancelled c
     WHERE p.slot_id = c.id AND p.status = 'joined'
    RETURNING p.user_id, p.slot_id
  )
  INSERT INTO notifications (user_id, type, payload)
  SELECT r.user_id, 'slot_auto_cancelled', jsonb_build_object('slot_id', r.slot_id)
    FROM released r;

  -- 2) 종료 후에도 체크인하지 않은 참가자 → no_show + 매너 점수 차감(예시값, G11)
  WITH ns AS (
    UPDATE participants p SET status = 'no_show'
      FROM slots s
     WHERE p.slot_id = s.id AND s.status IN ('confirmed','full')
       AND s.end_time < NOW() AND p.status = 'joined'
    RETURNING p.user_id
  )
  UPDATE users u SET manner_score = GREATEST(u.manner_score - 1.0, 0)
    FROM ns WHERE u.id = ns.user_id;

  -- 3) 종료된 성사 슬롯 → completed
  UPDATE slots SET status = 'completed'
   WHERE status IN ('confirmed','full') AND end_time < NOW();

  -- 4) 장소 요청 만료: 처리 중 요청은 희망 시작 3시간 전, 미사용 승인은 승인 시간대 종료 후
  WITH expired AS (
    UPDATE venue_requests SET status = 'expired', updated_at = NOW()
     WHERE (status IN ('new','contacting') AND desired_start - INTERVAL '3 hours' <= NOW())
        OR (status = 'approved' AND used_slot_id IS NULL AND approved_end <= NOW())
    RETURNING id, user_id
  )
  INSERT INTO notifications (user_id, type, payload)
  SELECT e.user_id, 'venue_request_expired', jsonb_build_object('request_id', e.id)
    FROM expired e;
END $$;

-- ---------------------------------------------------------------------
-- 8. RLS·권한
-- ---------------------------------------------------------------------
-- 검증되지 않은 장소(pending/flagged/blocked)는 클라이언트가 읽을 수 없다(G19).
DROP POLICY read_all ON venues;
CREATE POLICY read_all ON venues FOR SELECT USING (active AND verification_status = 'approved');

ALTER TABLE venue_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY venue_requests_select_own ON venue_requests FOR SELECT USING (user_id = auth.uid());
REVOKE INSERT, UPDATE, DELETE ON venue_requests FROM anon, authenticated;

REVOKE ALL ON FUNCTION set_venue_request_contacting(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION set_venue_request_contacting(UUID, UUID) TO service_role;
REVOKE ALL ON FUNCTION resolve_venue_request(UUID, UUID, TEXT, UUID, TIMESTAMPTZ, TIMESTAMPTZ, INT, TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION resolve_venue_request(UUID, UUID, TEXT, UUID, TIMESTAMPTZ, TIMESTAMPTZ, INT, TEXT)
  TO service_role;

-- CREATE OR REPLACE는 기존 권한을 유지하지만, 서버 전용 함수는 여기서 다시 확인해 둔다.
REVOKE ALL ON FUNCTION perform_check_in(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION perform_check_in(UUID, UUID) TO service_role;
REVOKE ALL ON FUNCTION slot_maintenance() FROM PUBLIC, anon, authenticated;
