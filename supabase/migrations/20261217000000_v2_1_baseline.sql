-- 출처: docs/JoinTable_개발문서_v2.1.docx 부록 A (jointable_v2_1_schema.sql과 동일한 내용)
-- 문서에서 추출하며 줄바꿈 없는 공백(U+00A0)만 일반 공백으로 바꿨다. 그 외 수정 없음.

-- =====================================================================
-- JoinTable v2.1 스키마 (Supabase / PostgreSQL)
-- 순서대로 SQL Editor에 적용하세요. 운영 적용 전 스테이징 프로젝트에서 먼저 검증할 것.
-- 원칙: 모든 쓰기는 RPC(함수)로만 수행하고, 클라이언트 직접 쓰기는 RLS/권한으로 차단한다.
-- =====================================================================
 
CREATE EXTENSION IF NOT EXISTS btree_gist;   -- 시간 겹침 방지(EXCLUDE) 제약용
 
-- ---------------------------------------------------------------------
-- 1. 마스터 데이터: 지역 / 활동 카테고리 / 숙소 / 장소
-- ---------------------------------------------------------------------
CREATE TABLE areas (
  code      TEXT PRIMARY KEY,                 -- 'hongdae', 'jongno_euljiro' (확장 시 행 추가)
  label_ko  TEXT NOT NULL,
  label_en  TEXT NOT NULL,
  enabled   BOOLEAN NOT NULL DEFAULT TRUE
);
 
CREATE TABLE activity_categories (
  code                 TEXT PRIMARY KEY,
  group_code           TEXT NOT NULL CHECK (group_code IN ('dining','tour','show')),
  label_ko             TEXT NOT NULL,
  label_en             TEXT NOT NULL,
  allowed_venue_types  TEXT[] NOT NULL,
  is_alcohol           BOOLEAN NOT NULL DEFAULT FALSE,
  default_min          INT NOT NULL,           -- 성사(confirmed) 최소 인원
  default_max          INT NOT NULL,           -- 최대 정원
  default_duration_min INT NOT NULL,
  checkin_method       TEXT NOT NULL CHECK (checkin_method IN ('venue_qr','host_code')),
  requires_ticket      BOOLEAN NOT NULL DEFAULT FALSE,  -- 입장권/티켓을 각자 구매해야 하는 활동
  enabled              BOOLEAN NOT NULL DEFAULT FALSE,  -- 단계별 오픈 스위치(Feature flag)
  requires_partner_venue BOOLEAN NOT NULL DEFAULT FALSE, -- TRUE면 제휴 장소(is_partner)에서만 개설 가능
  min_age              INT NOT NULL DEFAULT 19,          -- 19 이상이면 성인 확인(adult_confirmed_at) 필수
  host_trust_required  BOOLEAN NOT NULL DEFAULT TRUE,    -- TRUE면 호스트는 신뢰 인증(SNS 또는 본인 인증) 필수
  rules                JSONB NOT NULL DEFAULT '{}',      -- 카테고리별 개설 규칙(create_slot이 읽음)
  CHECK (default_min >= 2 AND default_max >= default_min)
);
 
INSERT INTO areas (code, label_ko, label_en) VALUES
  ('hongdae',        '홍대·연남',   'Hongdae / Yeonnam'),
  ('jongno_euljiro', '종로·을지로', 'Jongno / Euljiro');
 
-- rules 키: min_lead_hours(시작까지 최소 여유 시간, 기본 2), latest_end_local(Asia/Seoul 기준 종료 상한 'HH:MM')
-- 아래 수치는 예시값이며 운영 정책으로 확정한다. 계절별 일몰 시각 검증은 앱에서 추가로 수행한다.
INSERT INTO activity_categories
 (code, group_code, label_ko, label_en, allowed_venue_types, is_alcohol,
  default_min, default_max, default_duration_min, checkin_method, requires_ticket, enabled,
  requires_partner_venue, min_age, host_trust_required, rules) VALUES
 ('dining_meal',  'dining','한식 백반',    'Korean Meal',    ARRAY['restaurant'],       FALSE, 4, 6,  90, 'venue_qr',  FALSE, TRUE,  TRUE,  19, TRUE, '{}'),
 ('dining_drink', 'dining','치맥/삼겹살',  'Chimaek & BBQ',  ARRAY['restaurant','bar'], TRUE,  4, 6, 120, 'venue_qr',  FALSE, TRUE,  TRUE,  19, TRUE, '{}'),
 ('tour_palace',  'tour',  '고궁 산책',    'Palace Walk',    ARRAY['palace'],           FALSE, 3, 6, 120, 'host_code', TRUE,  FALSE, FALSE, 19, TRUE, '{}'),
 ('tour_museum',  'tour',  '박물관',       'Museum Visit',   ARRAY['museum'],           FALSE, 3, 6, 120, 'host_code', TRUE,  FALSE, FALSE, 19, TRUE, '{}'),
 ('tour_trail',   'tour',  '둘레길',       'Trail Walk',     ARRAY['trail_start'],      FALSE, 3, 8, 180, 'host_code', FALSE, FALSE, FALSE, 19, TRUE,
    '{"min_lead_hours": 6, "latest_end_local": "17:30"}'),
 ('show_kpop',    'show',  'K-pop 공연',   'K-pop Show',     ARRAY['concert_hall'],     FALSE, 2, 6, 180, 'host_code', TRUE,  FALSE, FALSE, 19, TRUE, '{}');
 
CREATE TABLE hotels (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name       TEXT NOT NULL,
  area_code  TEXT NOT NULL REFERENCES areas(code),
  address    TEXT NOT NULL,
  latitude   DOUBLE PRECISION NOT NULL,
  longitude  DOUBLE PRECISION NOT NULL,
  qr_code    TEXT UNIQUE NOT NULL,             -- 로비 QR에 담기는 공개 코드 (예: /?h=abc123)
  active     BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
 
CREATE TABLE venues (                          -- v1의 partners를 일반화 (식당·궁·박물관·공연장 등)
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_type           TEXT NOT NULL CHECK (venue_type IN
                         ('restaurant','bar','palace','museum','trail_start','concert_hall','other')),
  is_partner           BOOLEAN NOT NULL DEFAULT FALSE,   -- 다이닝은 제휴 매장만 허용
  name_ko              TEXT NOT NULL,
  name_en              TEXT,
  area_code            TEXT NOT NULL REFERENCES areas(code),
  address              TEXT NOT NULL,
  latitude             DOUBLE PRECISION NOT NULL,
  longitude            DOUBLE PRECISION NOT NULL,
  official_url         TEXT,                    -- 운영시간·휴관일·입장권은 공식 사이트 기준으로 안내
  opening_info         JSONB NOT NULL DEFAULT '{}',
  max_concurrent_slots INT NOT NULL DEFAULT 2,  -- 같은 시간대 동시 모임 수 상한(수용량)
  active               BOOLEAN NOT NULL DEFAULT TRUE,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
 
CREATE TABLE venue_walk_times (                -- 숙소→장소 도보 시간 (사전 계산, 외부 API 호출 최소화)
  hotel_id     UUID NOT NULL REFERENCES hotels(id) ON DELETE CASCADE,
  venue_id     UUID NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  walk_minutes INT  NOT NULL,
  PRIMARY KEY (hotel_id, venue_id)
);
 
CREATE TABLE venue_secrets (                   -- 클라이언트 접근 전면 차단 (service role 전용)
  venue_id       UUID PRIMARY KEY REFERENCES venues(id) ON DELETE CASCADE,
  qr_secret      TEXT NOT NULL,                -- QR 서명(HMAC) 키
  staff_pin_hash TEXT                          -- 혜택 확인용 직원 PIN (해시 저장)
);
 
CREATE TABLE venue_benefits (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id       UUID NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  benefit_text   JSONB NOT NULL,               -- 다국어: {"ko":"...","en":"..."}
  min_checked_in INT NOT NULL DEFAULT 4,       -- 체크인 인원이 이 수 이상이면 혜택 활성화
  valid_from     TIMESTAMPTZ,
  valid_to       TIMESTAMPTZ,
  active         BOOLEAN NOT NULL DEFAULT TRUE
);
 
-- ---------------------------------------------------------------------
-- 2. 유저
-- ---------------------------------------------------------------------
CREATE TABLE users (
  id                   UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email                TEXT,                                   -- Apple '이메일 숨기기' 등으로 NULL 가능
  display_name         TEXT NOT NULL DEFAULT 'Traveler',
  avatar_url           TEXT,
  nationality          CHAR(2),                                -- ISO 3166-1 alpha-2 ('US','GB','JP','KR')
  age_group            TEXT CHECK (age_group IN ('20s','30s','40s','50s+')),
  gender               TEXT CHECK (gender IN ('female','male','nonbinary','undisclosed')),
  languages            TEXT[] NOT NULL DEFAULT '{}',
  current_hotel_id     UUID REFERENCES hotels(id) ON DELETE SET NULL,
  adult_confirmed_at   TIMESTAMPTZ,                            -- 만 19세 이상 확인(자기 선언) 시각
  terms_accepted_at    TIMESTAMPTZ,
  privacy_accepted_at  TIMESTAMPTZ,
  verified_visits      INT NOT NULL DEFAULT 0,                 -- 서버(RPC)만 증가
  manner_score         NUMERIC(4,1) NOT NULL DEFAULT 36.5,     -- 서버(RPC/크론)만 변경
  is_onboarded         BOOLEAN NOT NULL DEFAULT FALSE,
  is_suspended         BOOLEAN NOT NULL DEFAULT FALSE,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
 
-- 가입 시 users 행 자동 생성 (이름/이메일이 비어 있어도 실패하지 않도록)
CREATE OR REPLACE FUNCTION handle_new_user() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.users (id, email, display_name, avatar_url)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NULLIF(NEW.raw_user_meta_data->>'full_name',''),
             NULLIF(NEW.raw_user_meta_data->>'name',''), 'Traveler'),
    NEW.raw_user_meta_data->>'avatar_url'
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END $$;
 
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION handle_new_user();
 
-- ---------------------------------------------------------------------
-- 3. 모임(슬롯) / 참가
-- ---------------------------------------------------------------------
CREATE TABLE slots (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  host_id             UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,  -- 탈퇴는 '익명화'로 처리
  category_code       TEXT NOT NULL REFERENCES activity_categories(code),
  venue_id            UUID NOT NULL REFERENCES venues(id) ON DELETE RESTRICT,
  title               TEXT NOT NULL,
  description         TEXT,
  start_time          TIMESTAMPTZ NOT NULL,
  end_time            TIMESTAMPTZ NOT NULL,
  min_participants    INT NOT NULL,
  max_participants    INT NOT NULL,
  joined_count        INT NOT NULL DEFAULT 0,        -- joined+checked_in 수 (Realtime 좌석 표시용)
  women_only          BOOLEAN NOT NULL DEFAULT FALSE,
  similar_age_preferred BOOLEAN NOT NULL DEFAULT FALSE,
  main_language       TEXT,                          -- 'EN','KO','JA','ZH' 등 모임 진행 언어
  meeting_point_text  TEXT,                          -- 투어/공연: 집결 장소 설명
  meeting_latitude    DOUBLE PRECISION,
  meeting_longitude   DOUBLE PRECISION,
  ticket_policy       TEXT NOT NULL DEFAULT 'none' CHECK (ticket_policy IN ('none','each_buys_own')),
  cost_note           TEXT,                          -- 예상 비용 안내(플랫폼은 결제를 중개하지 않음)
  cancel_deadline     TIMESTAMPTZ NOT NULL,          -- 이 시각 이후 취소는 '늦은 취소'로 기록
  status              TEXT NOT NULL DEFAULT 'open'
                      CHECK (status IN ('open','confirmed','full','completed','cancelled')),
  details             JSONB NOT NULL DEFAULT '{}',   -- 카테고리별 추가 필드(난이도, 공연명 등)
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT slots_time_chk CHECK (end_time > start_time),
  CONSTRAINT slots_cap_chk  CHECK (min_participants >= 2 AND max_participants >= min_participants
                                   AND max_participants <= 12)
);
 
CREATE TABLE slot_checkin_codes (               -- host_code 체크인용 (클라이언트 직접 접근 차단)
  slot_id    UUID PRIMARY KEY REFERENCES slots(id) ON DELETE CASCADE,
  code       TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);
 
CREATE TABLE participants (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slot_id       UUID NOT NULL REFERENCES slots(id) ON DELETE CASCADE,
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role          TEXT NOT NULL DEFAULT 'guest' CHECK (role IN ('host','guest')),
  status        TEXT NOT NULL DEFAULT 'joined'
                CHECK (status IN ('joined','cancelled','checked_in','no_show')),
  during        TSTZRANGE NOT NULL,              -- 슬롯 시간 사본: 사용자별 시간 겹침 방지용
  late_cancel   BOOLEAN NOT NULL DEFAULT FALSE,
  share_social  BOOLEAN NOT NULL DEFAULT FALSE,   -- 이 모임에서 내 SNS를 공개할지(모임별 동의, 기본 비공개)
  joined_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  cancelled_at  TIMESTAMPTZ,
  checked_in_at TIMESTAMPTZ,
  UNIQUE (slot_id, user_id)                      -- 재합류는 UPSERT로 처리
);
 
-- 한 사용자는 겹치는 시간대의 활성 일정을 둘 이상 가질 수 없다
ALTER TABLE participants ADD CONSTRAINT participants_no_overlap
  EXCLUDE USING gist (user_id WITH =, during WITH &&)
  WHERE (status IN ('joined','checked_in'));
 
CREATE INDEX idx_slots_feed          ON slots (status, start_time);
CREATE INDEX idx_slots_venue_time    ON slots (venue_id, start_time);
CREATE INDEX idx_participants_slot   ON participants (slot_id, status);
CREATE INDEX idx_participants_user   ON participants (user_id, status);
 
-- ---------------------------------------------------------------------
-- 4. 혜택 / 리뷰 / 신고 / 차단 / 알림
-- ---------------------------------------------------------------------
CREATE TABLE benefit_redemptions (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  participant_id UUID NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
  benefit_id     UUID NOT NULL REFERENCES venue_benefits(id) ON DELETE CASCADE,
  issued_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  redeemed_at    TIMESTAMPTZ,                    -- 직원 확인 시 서버가 기록 (1회만)
  UNIQUE (participant_id, benefit_id)
);
 
CREATE TABLE reviews (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slot_id     UUID NOT NULL REFERENCES slots(id) ON DELETE CASCADE,
  reviewer_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reviewee_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rating      INT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  tags        TEXT[] NOT NULL DEFAULT '{}',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (slot_id, reviewer_id, reviewee_id)
);
 
CREATE TABLE reports (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  slot_id        UUID REFERENCES slots(id) ON DELETE SET NULL,
  reason         TEXT NOT NULL CHECK (reason IN
                   ('harassment','unsafe','no_show','fake_profile','spam','sns_misuse','other')),
  detail         TEXT,
  status         TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','reviewing','resolved','dismissed')),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
 
CREATE TABLE blocks (
  blocker_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);
 
CREATE TABLE notifications (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type       TEXT NOT NULL,     -- slot_confirmed | slot_unconfirmed | slot_auto_cancelled | host_promoted | reminder ...
  payload    JSONB NOT NULL DEFAULT '{}',
  read_at    TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_notifications_user ON notifications (user_id, created_at DESC);
 
-- ---------------------------------------------------------------------
-- 4-2. 신뢰 인증: SNS 연결 / 본인 인증
--   호스트는 'SNS 인증' 또는 '본인 인증' 중 하나가 필수, 게스트는 선택.
--   주소만 입력한 SNS(unverified)는 호스트 자격으로 인정하지 않는다.
-- ---------------------------------------------------------------------
CREATE TABLE social_links (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  platform     TEXT NOT NULL CHECK (platform IN
                 ('instagram','facebook','x','threads','tiktok','line','kakaotalk','wechat')),
  handle       TEXT NOT NULL,                  -- 계정 ID만 저장. 링크 URL은 앱에서 플랫폼별로 생성
  verification TEXT NOT NULL DEFAULT 'unverified'
               CHECK (verification IN ('unverified','verified_oauth','verified_manual')),
  verified_at  TIMESTAMPTZ,
  consent_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),  -- 수집·공개 범위 동의 시각
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, platform)
);
 
CREATE TABLE identity_verifications (            -- 인증 '결과'만 저장. 신분증·여권 원본 정보는 저장하지 않는다
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  method      TEXT NOT NULL CHECK (method IN ('phone','id_document')),
  provider    TEXT NOT NULL,                    -- 외부 인증 사업자 식별자
  verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, method)
);
 
CREATE OR REPLACE FUNCTION is_trust_verified(p_user UUID) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM social_links sl WHERE sl.user_id = p_user AND sl.verification <> 'unverified')
      OR EXISTS (SELECT 1 FROM identity_verifications iv WHERE iv.user_id = p_user);
$$;
REVOKE ALL ON FUNCTION is_trust_verified(UUID) FROM PUBLIC, anon, authenticated;
 
-- ---------------------------------------------------------------------
-- 5. 내부 함수: 슬롯 상태 재계산
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION refresh_slot_status(p_slot_id UUID) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_s   slots%ROWTYPE;
  v_cnt INT;
  v_new TEXT;
BEGIN
  SELECT * INTO v_s FROM slots WHERE id = p_slot_id FOR UPDATE;
  IF NOT FOUND OR v_s.status IN ('cancelled','completed') THEN RETURN; END IF;
 
  -- checked_in 인원도 좌석을 차지한다
  SELECT COUNT(*) INTO v_cnt FROM participants
   WHERE slot_id = p_slot_id AND status IN ('joined','checked_in');
 
  v_new := CASE WHEN v_cnt >= v_s.max_participants THEN 'full'
                WHEN v_cnt >= v_s.min_participants THEN 'confirmed'
                ELSE 'open' END;
 
  UPDATE slots SET joined_count = v_cnt, status = v_new WHERE id = p_slot_id;
 
  IF v_s.status = 'open' AND v_new IN ('confirmed','full') THEN
    INSERT INTO notifications (user_id, type, payload)
    SELECT user_id, 'slot_confirmed', jsonb_build_object('slot_id', p_slot_id)
      FROM participants WHERE slot_id = p_slot_id AND status IN ('joined','checked_in');
  ELSIF v_s.status IN ('confirmed','full') AND v_new = 'open' THEN
    INSERT INTO notifications (user_id, type, payload)
    SELECT user_id, 'slot_unconfirmed', jsonb_build_object('slot_id', p_slot_id)
      FROM participants WHERE slot_id = p_slot_id AND status = 'joined';
  END IF;
END $$;
 
REVOKE ALL ON FUNCTION refresh_slot_status(UUID) FROM PUBLIC, anon, authenticated;
 
-- ---------------------------------------------------------------------
-- 6. RPC: 온보딩 / 개설 / 합류(+스왑) / 취소
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION complete_onboarding(
  p_nationality TEXT, p_age_group TEXT, p_gender TEXT, p_languages TEXT[],
  p_adult_confirmed BOOLEAN, p_accept_terms BOOLEAN, p_accept_privacy BOOLEAN
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN jsonb_build_object('ok',false,'code','AUTH_REQUIRED'); END IF;
  IF NOT (p_adult_confirmed AND p_accept_terms AND p_accept_privacy) THEN
    RETURN jsonb_build_object('ok',false,'code','CONSENT_REQUIRED');
  END IF;
  UPDATE users
     SET nationality = upper(p_nationality), age_group = p_age_group, gender = p_gender,
         languages = COALESCE(p_languages, '{}'),
         adult_confirmed_at = NOW(), terms_accepted_at = NOW(), privacy_accepted_at = NOW(),
         is_onboarded = TRUE
   WHERE id = auth.uid() AND is_onboarded = FALSE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','ALREADY_ONBOARDED'); END IF;
  RETURN jsonb_build_object('ok', true);
END $$;
 
CREATE OR REPLACE FUNCTION create_slot(
  p_category TEXT, p_venue_id UUID, p_title TEXT, p_description TEXT,
  p_start TIMESTAMPTZ, p_duration_min INT, p_min INT, p_max INT,
  p_women_only BOOLEAN, p_similar_age BOOLEAN, p_main_language TEXT,
  p_meeting_point_text TEXT DEFAULT NULL, p_details JSONB DEFAULT '{}',
  p_share_social BOOLEAN DEFAULT FALSE
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid   UUID := auth.uid();
  v_user  users%ROWTYPE;
  v_cat   activity_categories%ROWTYPE;
  v_venue venues%ROWTYPE;
  v_end   TIMESTAMPTZ;
  v_min   INT;
  v_max   INT;
  v_busy  INT;
  v_id    UUID;
  v_lead  INT;
BEGIN
  IF v_uid IS NULL THEN RETURN jsonb_build_object('ok',false,'code','AUTH_REQUIRED'); END IF;
  SELECT * INTO v_user FROM users WHERE id = v_uid;
  IF NOT FOUND OR NOT v_user.is_onboarded OR v_user.is_suspended THEN
    RETURN jsonb_build_object('ok',false,'code','PROFILE_INCOMPLETE');
  END IF;
 
  SELECT * INTO v_cat FROM activity_categories WHERE code = p_category AND enabled;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','CATEGORY_DISABLED'); END IF;
 
  IF v_cat.min_age >= 19 AND v_user.adult_confirmed_at IS NULL THEN
    RETURN jsonb_build_object('ok',false,'code','ADULT_REQUIRED');
  END IF;
  -- 호스트 신뢰 인증: SNS 인증 또는 본인 인증 중 하나 (게스트는 요구하지 않음)
  IF v_cat.host_trust_required AND NOT is_trust_verified(v_uid) THEN
    RETURN jsonb_build_object('ok',false,'code','HOST_VERIFICATION_REQUIRED');
  END IF;
 
  SELECT * INTO v_venue FROM venues WHERE id = p_venue_id AND active;
  IF NOT FOUND OR NOT (v_venue.venue_type = ANY (v_cat.allowed_venue_types)) THEN
    RETURN jsonb_build_object('ok',false,'code','VENUE_INVALID');
  END IF;
  IF v_cat.requires_partner_venue AND NOT v_venue.is_partner THEN
    RETURN jsonb_build_object('ok',false,'code','VENUE_NOT_PARTNER');
  END IF;
 
  -- Women Only 슬롯은 여성 호스트만 개설 가능 (서버 검증)
  IF p_women_only AND v_user.gender IS DISTINCT FROM 'female' THEN
    RETURN jsonb_build_object('ok',false,'code','WOMEN_ONLY_HOST_REQUIRED');
  END IF;
 
  v_lead := COALESCE((v_cat.rules->>'min_lead_hours')::INT, 2);
  IF p_start < NOW() + make_interval(hours => v_lead) THEN
    RETURN jsonb_build_object('ok',false,'code','START_TOO_SOON');
  END IF;
 
  v_min := COALESCE(p_min, v_cat.default_min);
  v_max := COALESCE(p_max, v_cat.default_max);
  v_end := p_start + make_interval(mins => COALESCE(p_duration_min, v_cat.default_duration_min));
 
  -- 카테고리 규칙: 종료 시각 상한(Asia/Seoul 기준). 자정을 넘기는 모임은 별도 규칙이 필요하다.
  IF v_cat.rules ? 'latest_end_local'
     AND (v_end AT TIME ZONE 'Asia/Seoul')::TIME > (v_cat.rules->>'latest_end_local')::TIME THEN
    RETURN jsonb_build_object('ok',false,'code','END_TOO_LATE');
  END IF;
 
  SELECT COUNT(*) INTO v_busy FROM slots
   WHERE venue_id = p_venue_id AND status IN ('open','confirmed','full')
     AND tstzrange(start_time, end_time) && tstzrange(p_start, v_end);
  IF v_busy >= v_venue.max_concurrent_slots THEN
    RETURN jsonb_build_object('ok',false,'code','VENUE_BUSY');
  END IF;
 
  BEGIN
    INSERT INTO slots (host_id, category_code, venue_id, title, description, start_time, end_time,
                       min_participants, max_participants, women_only, similar_age_preferred,
                       main_language, meeting_point_text, ticket_policy, cancel_deadline, details)
    VALUES (v_uid, p_category, p_venue_id, p_title, p_description, p_start, v_end,
            v_min, v_max, p_women_only, p_similar_age,
            p_main_language, p_meeting_point_text,
            CASE WHEN v_cat.requires_ticket THEN 'each_buys_own' ELSE 'none' END,
            p_start - INTERVAL '2 hours', COALESCE(p_details, '{}'))
    RETURNING id INTO v_id;
 
    INSERT INTO participants (slot_id, user_id, role, status, during, share_social)
    VALUES (v_id, v_uid, 'host', 'joined', tstzrange(p_start, v_end), COALESCE(p_share_social, FALSE));
  EXCEPTION WHEN exclusion_violation THEN
    RETURN jsonb_build_object('ok',false,'code','TIME_CONFLICT');
  END;
 
  PERFORM refresh_slot_status(v_id);
  RETURN jsonb_build_object('ok', true, 'slot_id', v_id);
END $$;
 
CREATE OR REPLACE FUNCTION join_slot(p_slot_id UUID, p_swap BOOLEAN DEFAULT FALSE,
                                     p_share_social BOOLEAN DEFAULT FALSE) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid      UUID := auth.uid();
  v_user     users%ROWTYPE;
  v_slot     slots%ROWTYPE;
  v_cat      activity_categories%ROWTYPE;
  v_count    INT;
  v_conflict participants%ROWTYPE;
  v_conflict_cnt INT;
  v_swapped  BOOLEAN := FALSE;
  v_rows     INT;
BEGIN
  IF v_uid IS NULL THEN RETURN jsonb_build_object('ok',false,'code','AUTH_REQUIRED'); END IF;
 
  SELECT * INTO v_user FROM users WHERE id = v_uid;
  IF NOT FOUND OR NOT v_user.is_onboarded OR v_user.is_suspended THEN
    RETURN jsonb_build_object('ok',false,'code','PROFILE_INCOMPLETE');
  END IF;
 
  -- 슬롯 행 잠금: 동시 합류 요청을 직렬화한다
  SELECT * INTO v_slot FROM slots WHERE id = p_slot_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','SLOT_NOT_FOUND'); END IF;
  IF v_slot.status IN ('cancelled','completed') OR v_slot.start_time <= NOW() THEN
    RETURN jsonb_build_object('ok',false,'code','SLOT_CLOSED');
  END IF;
 
  SELECT * INTO v_cat FROM activity_categories WHERE code = v_slot.category_code;
  IF v_cat.min_age >= 19 AND v_user.adult_confirmed_at IS NULL THEN
    RETURN jsonb_build_object('ok',false,'code','ADULT_REQUIRED');
  END IF;
 
  IF v_slot.women_only AND v_user.gender IS DISTINCT FROM 'female' THEN
    RETURN jsonb_build_object('ok',false,'code','WOMEN_ONLY');
  END IF;
 
  -- 차단 관계: 사유를 노출하지 않는다
  IF EXISTS (
    SELECT 1 FROM participants p
      JOIN blocks b ON (b.blocker_id = v_uid AND b.blocked_id = p.user_id)
                    OR (b.blocked_id = v_uid AND b.blocker_id = p.user_id)
     WHERE p.slot_id = p_slot_id AND p.status IN ('joined','checked_in')
  ) THEN
    RETURN jsonb_build_object('ok',false,'code','NOT_AVAILABLE');
  END IF;
 
  SELECT COUNT(*) INTO v_count FROM participants
   WHERE slot_id = p_slot_id AND status IN ('joined','checked_in');
  IF v_count >= v_slot.max_participants THEN
    RETURN jsonb_build_object('ok',false,'code','SLOT_FULL');
  END IF;
 
  -- 시간 겹침 검사 및 스왑
  SELECT COUNT(*) INTO v_conflict_cnt FROM participants
   WHERE user_id = v_uid AND slot_id <> p_slot_id
     AND status IN ('joined','checked_in')
     AND during && tstzrange(v_slot.start_time, v_slot.end_time);
 
  IF v_conflict_cnt > 0 THEN
    SELECT * INTO v_conflict FROM participants
     WHERE user_id = v_uid AND slot_id <> p_slot_id
       AND status IN ('joined','checked_in')
       AND during && tstzrange(v_slot.start_time, v_slot.end_time)
     ORDER BY joined_at LIMIT 1;
    IF NOT p_swap THEN
      RETURN jsonb_build_object('ok',false,'code','TIME_CONFLICT','conflict_slot_id',v_conflict.slot_id);
    END IF;
    IF v_conflict_cnt > 1 THEN   -- 겹치는 일정이 여러 개면 자동 교체하지 않는다
      RETURN jsonb_build_object('ok',false,'code','MULTIPLE_CONFLICTS');
    END IF;
    IF v_conflict.role = 'host' THEN
      RETURN jsonb_build_object('ok',false,'code','HOST_CANNOT_SWAP');
    END IF;
    IF v_conflict.status = 'checked_in' THEN
      RETURN jsonb_build_object('ok',false,'code','ALREADY_CHECKED_IN_ELSEWHERE');
    END IF;
    v_swapped := TRUE;
  END IF;
 
  BEGIN
    -- 기존 일정 취소와 신규 합류는 한 블록에서 처리한다. 합류가 실패하면 취소도 함께 롤백된다.
    IF v_swapped THEN
      UPDATE participants SET status = 'cancelled', cancelled_at = NOW(), late_cancel = FALSE
       WHERE id = v_conflict.id;
    END IF;
 
    INSERT INTO participants (slot_id, user_id, role, status, during, share_social)
    VALUES (p_slot_id, v_uid, 'guest', 'joined', tstzrange(v_slot.start_time, v_slot.end_time),
            COALESCE(p_share_social, FALSE))
    ON CONFLICT (slot_id, user_id) DO UPDATE
       SET status = 'joined', role = 'guest', cancelled_at = NULL, late_cancel = FALSE,
           joined_at = NOW(), during = EXCLUDED.during, share_social = EXCLUDED.share_social
     WHERE participants.status = 'cancelled';
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows = 0 THEN
      RAISE EXCEPTION 'already joined' USING ERRCODE = 'JT001';
    END IF;
  EXCEPTION
    WHEN exclusion_violation THEN
      RETURN jsonb_build_object('ok',false,'code','TIME_CONFLICT');
    WHEN SQLSTATE 'JT001' THEN
      RETURN jsonb_build_object('ok',false,'code','ALREADY_JOINED');
  END;
 
  IF v_swapped THEN PERFORM refresh_slot_status(v_conflict.slot_id); END IF;
  PERFORM refresh_slot_status(p_slot_id);
  RETURN jsonb_build_object('ok', true, 'slot_id', p_slot_id, 'swapped', v_swapped);
END $$;
 
CREATE OR REPLACE FUNCTION leave_slot(p_slot_id UUID) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid  UUID := auth.uid();
  v_slot slots%ROWTYPE;
  v_part participants%ROWTYPE;
  v_next participants%ROWTYPE;
  v_late BOOLEAN;
BEGIN
  IF v_uid IS NULL THEN RETURN jsonb_build_object('ok',false,'code','AUTH_REQUIRED'); END IF;
  SELECT * INTO v_slot FROM slots WHERE id = p_slot_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','SLOT_NOT_FOUND'); END IF;
 
  SELECT * INTO v_part FROM participants
   WHERE slot_id = p_slot_id AND user_id = v_uid AND status = 'joined';
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NOT_JOINED'); END IF;  -- 체크인 후 취소 불가
 
  v_late := NOW() > v_slot.cancel_deadline;
  UPDATE participants SET status = 'cancelled', cancelled_at = NOW(), late_cancel = v_late
   WHERE id = v_part.id;
  IF v_late THEN   -- 수치는 운영 정책으로 확정 (예시값)
    UPDATE users SET manner_score = GREATEST(manner_score - 0.5, 0) WHERE id = v_uid;
  END IF;
 
  -- 호스트 이탈: 가장 먼저 합류한 게스트에게 승계, 없으면 슬롯 취소
  IF v_part.role = 'host' THEN
    SELECT * INTO v_next FROM participants
     WHERE slot_id = p_slot_id AND status = 'joined' AND role = 'guest'
     ORDER BY joined_at LIMIT 1;
    IF FOUND THEN
      UPDATE participants SET role = 'host' WHERE id = v_next.id;
      UPDATE slots SET host_id = v_next.user_id WHERE id = p_slot_id;
      INSERT INTO notifications (user_id, type, payload)
      VALUES (v_next.user_id, 'host_promoted', jsonb_build_object('slot_id', p_slot_id));
    ELSE
      UPDATE slots SET status = 'cancelled', joined_count = 0 WHERE id = p_slot_id;
      RETURN jsonb_build_object('ok', true, 'slot_cancelled', true);
    END IF;
  END IF;
 
  PERFORM refresh_slot_status(p_slot_id);
  RETURN jsonb_build_object('ok', true, 'late_cancel', v_late);
END $$;
 
-- ---------------------------------------------------------------------
-- 6-2. RPC: SNS 연결 / 모임별 공개 / 열람
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION upsert_social_link(p_platform TEXT, p_handle TEXT, p_consent BOOLEAN) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid    UUID := auth.uid();
  v_handle TEXT := regexp_replace(btrim(COALESCE(p_handle, '')), '^@', '');
BEGIN
  IF v_uid IS NULL THEN RETURN jsonb_build_object('ok',false,'code','AUTH_REQUIRED'); END IF;
  IF NOT COALESCE(p_consent, FALSE) THEN RETURN jsonb_build_object('ok',false,'code','CONSENT_REQUIRED'); END IF;
  IF p_platform NOT IN ('instagram','facebook','x','threads','tiktok','line','kakaotalk','wechat') THEN
    RETURN jsonb_build_object('ok',false,'code','UNSUPPORTED_PLATFORM');
  END IF;
  IF v_handle !~ '^[A-Za-z0-9._-]{1,64}$' THEN
    RETURN jsonb_build_object('ok',false,'code','INVALID_HANDLE');
  END IF;
 
  INSERT INTO social_links (user_id, platform, handle, verification, verified_at, consent_at)
  VALUES (v_uid, p_platform, v_handle, 'unverified', NULL, NOW())
  ON CONFLICT (user_id, platform) DO UPDATE
     SET handle       = EXCLUDED.handle,
         -- 계정 ID가 바뀌면 인증은 초기화된다
         verification = CASE WHEN social_links.handle = EXCLUDED.handle THEN social_links.verification ELSE 'unverified' END,
         verified_at  = CASE WHEN social_links.handle = EXCLUDED.handle THEN social_links.verified_at ELSE NULL END,
         consent_at   = NOW();
  RETURN jsonb_build_object('ok', true);
END $$;
 
CREATE OR REPLACE FUNCTION remove_social_link(p_platform TEXT) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN jsonb_build_object('ok',false,'code','AUTH_REQUIRED'); END IF;
  DELETE FROM social_links WHERE user_id = auth.uid() AND platform = p_platform;
  -- 연결이 하나도 없으면 모든 모임의 SNS 공개를 자동으로 끈다
  IF NOT EXISTS (SELECT 1 FROM social_links sl WHERE sl.user_id = auth.uid()) THEN
    UPDATE participants SET share_social = FALSE WHERE user_id = auth.uid() AND share_social;
  END IF;
  RETURN jsonb_build_object('ok', true);
END $$;
 
-- OAuth 확인 또는 운영자 수동 확인 후 서버(service role)가 호출
CREATE OR REPLACE FUNCTION mark_social_verified(p_user_id UUID, p_platform TEXT, p_method TEXT) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_method NOT IN ('verified_oauth','verified_manual') THEN
    RETURN jsonb_build_object('ok',false,'code','INVALID_METHOD');
  END IF;
  UPDATE social_links SET verification = p_method, verified_at = NOW()
   WHERE user_id = p_user_id AND platform = p_platform;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','LINK_NOT_FOUND'); END IF;
  RETURN jsonb_build_object('ok', true);
END $$;
 
REVOKE ALL ON FUNCTION mark_social_verified(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION mark_social_verified(UUID, TEXT, TEXT) TO service_role;
 
-- 합류한 모임에서 내 SNS 공개 여부 변경 (공개 해제는 언제든 가능)
CREATE OR REPLACE FUNCTION set_social_sharing(p_slot_id UUID, p_share BOOLEAN) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN jsonb_build_object('ok',false,'code','AUTH_REQUIRED'); END IF;
  IF p_share AND NOT EXISTS (SELECT 1 FROM social_links sl WHERE sl.user_id = auth.uid()) THEN
    RETURN jsonb_build_object('ok',false,'code','NO_SOCIAL_LINK');
  END IF;
  UPDATE participants pm SET share_social = p_share
    FROM slots s
   WHERE pm.slot_id = p_slot_id AND pm.user_id = auth.uid()
     AND pm.status IN ('joined','checked_in')
     AND s.id = pm.slot_id
     AND (NOT p_share OR s.start_time > NOW());
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NOT_JOINED_OR_STARTED'); END IF;
  RETURN jsonb_build_object('ok', true);
END $$;
 
-- SNS 열람 규칙
--   1) 로그인한 사용자만 열람 가능, 차단 관계는 제외
--   2) 공개를 켠 사람(share_social)의 계정만 반환
--   3) 호스트가 공개를 켰다면, 합류 전이라도 로그인 사용자는 호스트 계정을 열람 가능
--   4) 참가자끼리는 상호 공개: 내가 공개를 켠 경우에만 다른 참가자의 계정을 열람
--   5) Women Only 모임은 비참가 비여성에게 공개하지 않음
CREATE OR REPLACE FUNCTION get_slot_social_links(p_slot_id UUID)
RETURNS TABLE (out_user_id UUID, out_role TEXT, out_platform TEXT, out_handle TEXT, out_verification TEXT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid      UUID := auth.uid();
  v_slot     slots%ROWTYPE;
  v_gender   TEXT;
  v_joined   BOOLEAN;
  v_me_share BOOLEAN;
BEGIN
  IF v_uid IS NULL THEN RETURN; END IF;
  SELECT * INTO v_slot FROM slots WHERE id = p_slot_id;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT u.gender INTO v_gender FROM users u WHERE u.id = v_uid;
 
  SELECT TRUE, pm.share_social INTO v_joined, v_me_share
    FROM participants pm
   WHERE pm.slot_id = p_slot_id AND pm.user_id = v_uid AND pm.status IN ('joined','checked_in');
  v_joined   := COALESCE(v_joined, FALSE);
  v_me_share := COALESCE(v_me_share, FALSE);
 
  IF v_slot.women_only AND NOT v_joined AND v_gender IS DISTINCT FROM 'female' THEN
    RETURN;
  END IF;
 
  RETURN QUERY
  SELECT p.user_id, p.role, s.platform, s.handle, s.verification
    FROM participants p
    JOIN social_links s ON s.user_id = p.user_id
   WHERE p.slot_id = p_slot_id
     AND p.status IN ('joined','checked_in')
     AND p.share_social
     AND p.user_id <> v_uid
     AND NOT EXISTS (
       SELECT 1 FROM blocks b
        WHERE (b.blocker_id = v_uid AND b.blocked_id = p.user_id)
           OR (b.blocked_id = v_uid AND b.blocker_id = p.user_id))
     AND ((v_joined AND v_me_share) OR p.role = 'host');
END $$;
 
-- ---------------------------------------------------------------------
-- 7. 체크인 / 혜택
--    venue_qr : 서버(Route Handler)가 QR 서명을 검증한 뒤 perform_check_in 호출 (service role)
--    host_code: 호스트가 시작 시점에 6자리 코드 발급 → 참가자가 입력
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION perform_check_in(p_user_id UUID, p_slot_id UUID) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_slot    slots%ROWTYPE;
  v_part    participants%ROWTYPE;
  v_benefit venue_benefits%ROWTYPE;
  v_checked INT;
BEGIN
  SELECT * INTO v_slot FROM slots WHERE id = p_slot_id;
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
  UPDATE users SET verified_visits = verified_visits + 1 WHERE id = p_user_id;
 
  -- 체크인 인원이 기준 이상이면, 체크인한 모든 참가자에게 혜택 발급(1인 1회)
  SELECT COUNT(*) INTO v_checked FROM participants WHERE slot_id = p_slot_id AND status = 'checked_in';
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
 
REVOKE ALL ON FUNCTION perform_check_in(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION perform_check_in(UUID, UUID) TO service_role;
 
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
BEGIN
  IF auth.uid() IS NULL THEN RETURN jsonb_build_object('ok',false,'code','AUTH_REQUIRED'); END IF;
  -- 무차별 대입 방지: 앱 서버 단에서 사용자·슬롯별 시도 횟수 제한(Rate limit)을 반드시 병행
  IF NOT EXISTS (SELECT 1 FROM slot_checkin_codes
                  WHERE slot_id = p_slot_id AND code = p_code AND expires_at > NOW()) THEN
    RETURN jsonb_build_object('ok',false,'code','INVALID_CODE');
  END IF;
  RETURN perform_check_in(auth.uid(), p_slot_id);
END $$;
 
CREATE OR REPLACE FUNCTION redeem_benefit(p_redemption_id UUID) RETURNS JSONB   -- 직원 PIN 검증 후 서버가 호출
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE benefit_redemptions SET redeemed_at = NOW()
   WHERE id = p_redemption_id AND redeemed_at IS NULL;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','ALREADY_REDEEMED_OR_INVALID'); END IF;
  RETURN jsonb_build_object('ok', true);
END $$;
 
REVOKE ALL ON FUNCTION redeem_benefit(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION redeem_benefit(UUID) TO service_role;
 
-- ---------------------------------------------------------------------
-- 8. 정기 작업 (pg_cron 활성화 필요): 5분 간격 실행 권장
--    SELECT cron.schedule('jt-slot-maintenance', '*/5 * * * *', $$ SELECT slot_maintenance(); $$);
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION slot_maintenance() RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  -- 1) 시작 1시간 전까지 최소 인원 미달 → 슬롯 취소, 참가자 상태도 cancelled로 정리(시간대 점유 해제), 알림
  WITH cancelled AS (
    UPDATE slots SET status = 'cancelled'
     WHERE status = 'open' AND start_time - INTERVAL '1 hour' <= NOW()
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
 
  -- 2) 종료 후에도 체크인하지 않은 참가자 → no_show + 매너 점수 차감(예시값)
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
END $$;
 
REVOKE ALL ON FUNCTION slot_maintenance() FROM PUBLIC, anon, authenticated;
 
-- ---------------------------------------------------------------------
-- 9. 공개 열람용 뷰 (비로그인 포함): 필요한 컬럼만 노출. 뷰 소유자 권한으로 실행되는 것은 의도된 설계.
-- ---------------------------------------------------------------------
CREATE VIEW slot_roster AS
SELECT p.slot_id,
       p.role,
       p.status,
       u.id                                  AS user_id,
       split_part(u.display_name, ' ', 1)    AS first_name,   -- 성(姓) 비노출
       u.nationality,
       u.age_group,
       u.gender,
       u.verified_visits,
       p.share_social                                              AS shares_social,  -- 이 모임에서 SNS 공개 여부
       EXISTS (SELECT 1 FROM social_links sl
                WHERE sl.user_id = u.id AND sl.verification <> 'unverified') AS sns_verified,
       EXISTS (SELECT 1 FROM identity_verifications iv
                WHERE iv.user_id = u.id)                           AS id_verified
  FROM participants p
  JOIN users u ON u.id = p.user_id
 WHERE p.status IN ('joined','checked_in');
 
-- ---------------------------------------------------------------------
-- 10. RLS 및 권한: 기본 거부, 필요한 것만 허용
-- ---------------------------------------------------------------------
ALTER TABLE areas                ENABLE ROW LEVEL SECURITY;
ALTER TABLE activity_categories  ENABLE ROW LEVEL SECURITY;
ALTER TABLE hotels               ENABLE ROW LEVEL SECURITY;
ALTER TABLE venues               ENABLE ROW LEVEL SECURITY;
ALTER TABLE venue_walk_times     ENABLE ROW LEVEL SECURITY;
ALTER TABLE venue_secrets        ENABLE ROW LEVEL SECURITY;   -- 정책 없음 = 클라이언트 접근 전면 차단
ALTER TABLE venue_benefits       ENABLE ROW LEVEL SECURITY;
ALTER TABLE users                ENABLE ROW LEVEL SECURITY;
ALTER TABLE slots                ENABLE ROW LEVEL SECURITY;
ALTER TABLE slot_checkin_codes   ENABLE ROW LEVEL SECURITY;   -- 정책 없음 = 전면 차단
ALTER TABLE participants         ENABLE ROW LEVEL SECURITY;
ALTER TABLE benefit_redemptions  ENABLE ROW LEVEL SECURITY;
ALTER TABLE reviews              ENABLE ROW LEVEL SECURITY;
ALTER TABLE reports              ENABLE ROW LEVEL SECURITY;
ALTER TABLE blocks               ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications        ENABLE ROW LEVEL SECURITY;
ALTER TABLE social_links         ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity_verifications ENABLE ROW LEVEL SECURITY;
 
-- 공개 읽기: 마스터 데이터
CREATE POLICY read_all ON areas               FOR SELECT USING (enabled);
CREATE POLICY read_all ON activity_categories FOR SELECT USING (enabled);
CREATE POLICY read_all ON hotels              FOR SELECT USING (active);
CREATE POLICY read_all ON venues              FOR SELECT USING (active);
CREATE POLICY read_all ON venue_walk_times    FOR SELECT USING (TRUE);
CREATE POLICY read_all ON venue_benefits      FOR SELECT USING (active);
 
-- 슬롯: 진행 중인 모임은 공개, 내가 참여한 모임은 지난 것도 열람
CREATE POLICY slots_read ON slots FOR SELECT USING (
  status IN ('open','confirmed','full')
  OR host_id = auth.uid()
  OR id IN (SELECT slot_id FROM participants WHERE user_id = auth.uid())
);
 
-- 본인 데이터만
CREATE POLICY users_select_own ON users FOR SELECT USING (id = auth.uid());
CREATE POLICY users_update_own ON users FOR UPDATE USING (id = auth.uid()) WITH CHECK (id = auth.uid());
CREATE POLICY participants_select_own ON participants FOR SELECT USING (user_id = auth.uid());
CREATE POLICY redemptions_select_own ON benefit_redemptions FOR SELECT USING (
  participant_id IN (SELECT id FROM participants WHERE user_id = auth.uid()));
CREATE POLICY reviews_select_own ON reviews FOR SELECT USING (reviewer_id = auth.uid() OR reviewee_id = auth.uid());
CREATE POLICY reports_insert_own ON reports FOR INSERT WITH CHECK (reporter_id = auth.uid());
CREATE POLICY reports_select_own ON reports FOR SELECT USING (reporter_id = auth.uid());
CREATE POLICY blocks_own ON blocks FOR ALL USING (blocker_id = auth.uid()) WITH CHECK (blocker_id = auth.uid());
CREATE POLICY notif_select_own ON notifications FOR SELECT USING (user_id = auth.uid());
CREATE POLICY social_select_own ON social_links FOR SELECT USING (user_id = auth.uid());
CREATE POLICY identity_select_own ON identity_verifications FOR SELECT USING (user_id = auth.uid());
CREATE POLICY notif_update_own ON notifications FOR UPDATE USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
 
-- 클라이언트 직접 쓰기 전면 차단 후, 필요한 최소 권한만 재부여
REVOKE INSERT, UPDATE, DELETE ON
  areas, activity_categories, hotels, venues, venue_walk_times, venue_secrets, venue_benefits,
  users, slots, slot_checkin_codes, participants, benefit_redemptions, reviews,
  reports, blocks, notifications, social_links, identity_verifications
FROM anon, authenticated;
 
GRANT UPDATE (display_name, avatar_url, languages, current_hotel_id) ON users TO authenticated;
-- nationality / age_group / gender / verified_visits / manner_score 등은 RPC 또는 운영자만 변경
GRANT INSERT ON reports TO authenticated;
GRANT INSERT, DELETE ON blocks TO authenticated;
GRANT UPDATE (read_at) ON notifications TO authenticated;
GRANT SELECT ON slot_roster TO anon, authenticated;
 
-- ---------------------------------------------------------------------
-- 11. Realtime: 좌석 수/상태 변화와 알림만 구독 (participants는 구독하지 않음)
-- ---------------------------------------------------------------------
ALTER PUBLICATION supabase_realtime ADD TABLE slots, notifications;
