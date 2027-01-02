-- JT-312a 점포 호스트(D-21 ②, D-21a·b, 2027-01-02 결정 D-21f~h).
-- 일반 계정이 Me에서 점포 호스트로 전환한다(D-21a). 점포 이름·유형·지역·주소·점포 주소(URL)를 입력하면
-- 그 계정 전용 장소 행(venues.source='store', owner_user_id)을 만든다(D-21f). 그 장소에서는 점포 계정만 연다(D-21b).
-- 점포 장소 모임은 승인 흐름이 아니고, 시간 규칙은 제휴 값(rules), 체크인은 host_code, 혜택 없음, 동시 1개다.
-- 점포 계정도 SNS가 있으면 개인 호스트로 다른 장소에서 열 수 있다(D-21h). 점포 주소는 호스트 링크로 공개한다(BR-16).
-- 점포 유형 hotel·guesthouse를 장소 유형에 추가하고, 허용 여부는 카테고리의 allowed_venue_types로 정한다(D-21g).
-- 운영자 연결("제휴 점포" 배지)은 JT-312b.

-- 1. 장소 유형·출처
ALTER TABLE venues DROP CONSTRAINT venues_venue_type_check;
ALTER TABLE venues ADD CONSTRAINT venues_venue_type_check CHECK (venue_type IN
  ('restaurant','bar','hotel','guesthouse','palace','museum','trail_start','concert_hall','other'));
ALTER TABLE venues DROP CONSTRAINT venues_source_check;
ALTER TABLE venues ADD CONSTRAINT venues_source_check CHECK (source IN ('partner','curated','user_added','store'));
ALTER TABLE slots DROP CONSTRAINT slots_venue_source_check;
ALTER TABLE slots ADD CONSTRAINT slots_venue_source_check CHECK (venue_source IN ('partner','curated','user_added','store'));

-- 점포 장소는 좌표가 없다(지도 주소로 안내). 다른 장소는 지금처럼 좌표가 있어야 한다.
ALTER TABLE venues ALTER COLUMN latitude DROP NOT NULL;
ALTER TABLE venues ALTER COLUMN longitude DROP NOT NULL;
ALTER TABLE venues ADD CONSTRAINT venues_coords_chk
  CHECK (source = 'store' OR (latitude IS NOT NULL AND longitude IS NOT NULL));

-- 탈퇴는 익명화(행 유지)라 CASCADE는 테스트 정리에서만 돈다. 모임이 있으면 slots.host_id(RESTRICT)가 먼저 막는다
ALTER TABLE venues ADD COLUMN owner_user_id UUID REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE venues ADD CONSTRAINT venues_owner_chk CHECK ((source = 'store') = (owner_user_id IS NOT NULL));
CREATE UNIQUE INDEX venues_owner_uidx ON venues(owner_user_id) WHERE owner_user_id IS NOT NULL;
COMMENT ON COLUMN venues.owner_user_id IS '점포 장소(source=store)의 점포 계정. 그 계정만 이 장소에서 연다(D-21b)';

-- 2. 카테고리 허용 유형: 식사·주점 모두 호텔·게스트하우스 허용(D-21g 시작값, 데이터로 조정)
UPDATE activity_categories
   -- 기존 순서를 지키고 없는 값만 뒤에 붙인다(운영자 폼의 기본 선택이 첫 값이다)
   SET allowed_venue_types = allowed_venue_types
       || ARRAY(SELECT t FROM unnest(ARRAY['hotel','guesthouse']) WITH ORDINALITY AS a(t, n)
                 WHERE NOT (t = ANY (allowed_venue_types)) ORDER BY n)
 WHERE code IN ('dining_meal','dining_drink');

-- 3. 점포 호스트
CREATE TABLE store_hosts (
  user_id    UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  venue_id   UUID NOT NULL UNIQUE REFERENCES venues(id) ON DELETE CASCADE,
  store_url  TEXT NOT NULL,
  url_kind   TEXT NOT NULL CHECK (url_kind IN ('google_maps','naver_map','kakao_map','website')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE store_hosts ENABLE ROW LEVEL SECURITY;
CREATE POLICY store_hosts_select_own ON store_hosts FOR SELECT TO authenticated USING (user_id = auth.uid());
GRANT SELECT ON TABLE store_hosts TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE store_hosts TO service_role;
COMMENT ON TABLE store_hosts IS '점포 호스트(D-21, JT-312). 쓰기는 save_store_host/remove_store_host로만. 타인 열람은 get_slot_host_store';

-- 4. 점포 주소 검사(D-21 ④): https만, 사용자 정보·포트·IP·단축 URL 거절.
--    지도 주소(구글 지도, 네이버 지도, 카카오맵)는 종류를 구분하고, 나머지 https 주소는 홈페이지로 본다.
--    앱(src/lib/store/url.ts)도 같은 규칙으로 먼저 거르지만 최종 판단은 여기서 한다.
--    반환: 종류(google_maps, naver_map, kakao_map, website) 또는 NULL(거절)
CREATE OR REPLACE FUNCTION store_url_kind(p_url TEXT) RETURNS TEXT
LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE
  v_host TEXT;
  v_rest TEXT;
BEGIN
  IF p_url IS NULL OR length(p_url) > 500 OR p_url ~ '[[:space:][:cntrl:]]' THEN RETURN NULL; END IF;
  IF p_url !~* '^https://' THEN RETURN NULL; END IF;
  v_host := lower(substring(p_url from '^[Hh][Tt][Tt][Pp][Ss]://([^/?#]*)'));
  v_rest := substring(p_url from '^[Hh][Tt][Tt][Pp][Ss]://[^/?#]*(.*)$');
  IF v_host IS NULL OR v_host = '' OR v_host ~ '[@:]' THEN RETURN NULL; END IF;
  IF v_host !~ '^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$' THEN RETURN NULL; END IF;
  -- 단축 URL: 실제 목적지를 숨긴다
  IF EXISTS (SELECT 1 FROM unnest(ARRAY[
       'maps.app.goo.gl','goo.gl','bit.ly','naver.me','kko.to','han.gl','me2.do','url.kr','t.co','tinyurl.com',
       'is.gd','ow.ly','cutt.ly','rebrand.ly','buly.kr','vo.la','shorturl.at','t.ly','s.id','lnkd.in']) s
     WHERE v_host = s OR v_host LIKE '%.' || s) THEN
    RETURN NULL;
  END IF;
  IF v_host IN ('google.com','www.google.com','google.co.kr','www.google.co.kr') THEN
    RETURN CASE WHEN v_rest ~ '^/maps([/?#]|$)' THEN 'google_maps' ELSE NULL END;
  END IF;
  IF v_host = 'maps.google.com' OR v_host = 'maps.google.co.kr' THEN RETURN 'google_maps'; END IF;
  IF v_host IN ('map.naver.com','m.map.naver.com','place.naver.com','m.place.naver.com','pcmap.place.naver.com') THEN
    RETURN 'naver_map';
  END IF;
  IF v_host IN ('map.kakao.com','m.map.kakao.com','place.map.kakao.com') THEN RETURN 'kakao_map'; END IF;
  RETURN 'website';
END $$;
REVOKE ALL ON FUNCTION store_url_kind(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION store_url_kind(TEXT) TO service_role;
COMMENT ON FUNCTION store_url_kind(TEXT) IS '점포 주소 허용 검사(D-21 ④, JT-312). NULL이면 거절';

-- 5. 호스트 자격: SNS 연결, 본인 인증, 또는 점포 호스트(D-21 ②)
CREATE OR REPLACE FUNCTION can_host(p_user UUID) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM social_links WHERE user_id = p_user)
      OR EXISTS (SELECT 1 FROM identity_verifications WHERE user_id = p_user)
      OR EXISTS (SELECT 1 FROM store_hosts WHERE user_id = p_user);
$$;
COMMENT ON FUNCTION can_host(UUID) IS '호스트 자격(D-21, JT-310·312): SNS 연결(미인증 포함), 본인 인증, 또는 점포 호스트';

-- 6. 점포 전환·수정(D-21a)
-- 반환: { ok: true, venue_id } | { ok: false, code: AUTH_REQUIRED | PROFILE_INCOMPLETE | INVALID_INPUT | INVALID_STORE_URL }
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

  SELECT id INTO v_venue FROM venues WHERE owner_user_id = v_uid FOR UPDATE;
  IF FOUND THEN
    UPDATE venues SET venue_type = p_store_type, name_ko = v_name, name_en = v_name, area_code = p_area_code,
                      address = v_address, active = TRUE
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

-- 7. 점포 전환 해제. 점포에서 열린(진행 전) 모임이 있으면 먼저 취소하거나 끝나야 한다.
-- 반환: { ok: true } | { ok: false, code: AUTH_REQUIRED | NOT_STORE_HOST | STORE_HAS_TABLES }
CREATE OR REPLACE FUNCTION remove_store_host() RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid   UUID := auth.uid();
  v_store store_hosts%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN RETURN jsonb_build_object('ok',false,'code','AUTH_REQUIRED'); END IF;
  SELECT * INTO v_store FROM store_hosts WHERE user_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NOT_STORE_HOST'); END IF;
  IF EXISTS (SELECT 1 FROM slots WHERE venue_id = v_store.venue_id AND status IN ('open','confirmed','full')) THEN
    RETURN jsonb_build_object('ok',false,'code','STORE_HAS_TABLES');
  END IF;
  DELETE FROM store_hosts WHERE user_id = v_uid;
  UPDATE venues SET active = FALSE WHERE id = v_store.venue_id;
  RETURN jsonb_build_object('ok', true);
END $$;

-- 8. 호스트의 점포 주소 열람(BR-16): 로그인 사용자, Women Only는 비참가 비여성 제외, 차단 관계 제외
CREATE OR REPLACE FUNCTION get_slot_host_store(p_slot_id UUID)
RETURNS TABLE (out_user_id UUID, out_name TEXT, out_url TEXT, out_kind TEXT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid    UUID := auth.uid();
  v_slot   slots%ROWTYPE;
  v_gender TEXT;
  v_joined BOOLEAN;
BEGIN
  IF v_uid IS NULL THEN RETURN; END IF;
  SELECT * INTO v_slot FROM slots WHERE id = p_slot_id;
  IF NOT FOUND OR v_slot.host_id = v_uid THEN RETURN; END IF;
  SELECT u.gender INTO v_gender FROM users u WHERE u.id = v_uid;
  v_joined := EXISTS (SELECT 1 FROM participants pm
                       WHERE pm.slot_id = p_slot_id AND pm.user_id = v_uid AND pm.status IN ('joined','checked_in'));
  IF v_slot.women_only AND NOT v_joined AND v_gender IS DISTINCT FROM 'female' THEN RETURN; END IF;
  IF EXISTS (SELECT 1 FROM blocks b
              WHERE (b.blocker_id = v_uid AND b.blocked_id = v_slot.host_id)
                 OR (b.blocked_id = v_uid AND b.blocker_id = v_slot.host_id)) THEN
    RETURN;
  END IF;
  RETURN QUERY
  SELECT sh.user_id, v.name_ko, sh.store_url, sh.url_kind
    FROM store_hosts sh JOIN venues v ON v.id = sh.venue_id
   WHERE sh.user_id = v_slot.host_id;
END $$;

REVOKE ALL ON FUNCTION save_store_host(TEXT,TEXT,TEXT,TEXT,TEXT), remove_store_host(), get_slot_host_store(UUID)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION save_store_host(TEXT,TEXT,TEXT,TEXT,TEXT), remove_store_host(), get_slot_host_store(UUID)
  TO authenticated, service_role;

-- 9. 탈퇴하면 점포 장소를 닫는다(delete_account가 모임은 이미 정리한다)
CREATE OR REPLACE FUNCTION users_close_store_on_delete() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  DELETE FROM store_hosts WHERE user_id = NEW.id;
  UPDATE venues SET active = FALSE WHERE owner_user_id = NEW.id;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION users_close_store_on_delete() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION users_close_store_on_delete() TO service_role;
CREATE TRIGGER users_close_store_on_delete
  AFTER UPDATE OF deleted_at ON users
  FOR EACH ROW WHEN (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL)
  EXECUTE FUNCTION users_close_store_on_delete();

-- 10. 개설: 자기 점포 허용(6a, 7). 나머지는 20270111000000과 같다.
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

  -- 7: 제휴가 필요한 카테고리에서 비제휴 장소 = 비제휴 흐름. 운영자 승인 장소(curated)만 허용(BR-19).
  --    자기 점포(store)는 승인 흐름이 아니다. 시간 규칙은 제휴 값, 체크인은 host_code, 혜택 없음, 동시 1개(D-21b)
  v_non_partner := v_cat.requires_partner_venue AND NOT v_venue.is_partner AND v_venue.source <> 'store';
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
