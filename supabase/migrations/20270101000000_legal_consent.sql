-- 약관·개인정보 처리방침 버전 동의 (06 "약관·처리방침 화면", 10 3번)
-- 결정(사용자 확인): 사용자별로 동의한 버전을 기록하고, 현재 버전과 다르면 합류·개설·장소 요청 전에 다시 동의받는다.
-- 약관과 처리방침은 같은 버전 번호로 함께 바꾼다. 버전을 올릴 때는 새 마이그레이션에서 legal_version()만 바꾸고,
-- 앱의 LEGAL_VERSION(src/lib/legal/version.ts)과 문구(messages legal.*)를 함께 바꾼다(Vitest가 같은지 확인).
-- 이 마이그레이션 전에 온보딩한 사용자는 버전이 없어(NULL) 다음 합류·개설 때 한 번 동의한다.

ALTER TABLE users ADD COLUMN legal_version TEXT;
COMMENT ON COLUMN users.legal_version IS '동의한 약관·처리방침 버전. complete_onboarding·accept_legal만 쓴다';

-- 현재 약관·처리방침 버전. 법무 검토 전 초안
CREATE OR REPLACE FUNCTION legal_version() RETURNS TEXT
LANGUAGE sql IMMUTABLE AS $$ SELECT '2026-12-draft'::TEXT $$;
GRANT EXECUTE ON FUNCTION legal_version() TO anon, authenticated, service_role;

-- 온보딩: 동의 시각과 함께 현재 버전을 기록한다(본문은 baseline과 같다)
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
         legal_version = legal_version(),
         is_onboarded = TRUE
   WHERE id = auth.uid() AND is_onboarded = FALSE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','ALREADY_ONBOARDED'); END IF;
  RETURN jsonb_build_object('ok', true);
END $$;

-- 바뀐 약관·처리방침에 다시 동의한다(온보딩을 마친 사용자).
-- 검사 순서: AUTH_REQUIRED → PROFILE_INCOMPLETE(온보딩 전) → CONSENT_REQUIRED(둘 중 하나라도 false)
-- 반환: { ok: true, version }. 이미 현재 버전이어도 ok(시각만 갱신)
CREATE OR REPLACE FUNCTION accept_legal(p_accept_terms BOOLEAN, p_accept_privacy BOOLEAN) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN jsonb_build_object('ok',false,'code','AUTH_REQUIRED'); END IF;
  IF NOT EXISTS (SELECT 1 FROM users WHERE id = auth.uid() AND is_onboarded) THEN
    RETURN jsonb_build_object('ok',false,'code','PROFILE_INCOMPLETE');
  END IF;
  IF NOT (COALESCE(p_accept_terms, FALSE) AND COALESCE(p_accept_privacy, FALSE)) THEN
    RETURN jsonb_build_object('ok',false,'code','CONSENT_REQUIRED');
  END IF;
  UPDATE users SET terms_accepted_at = NOW(), privacy_accepted_at = NOW(), legal_version = legal_version()
   WHERE id = auth.uid();
  RETURN jsonb_build_object('ok', true, 'version', legal_version());
END $$;
REVOKE ALL ON FUNCTION accept_legal(BOOLEAN, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION accept_legal(BOOLEAN, BOOLEAN) TO authenticated;

-- 다시 동의가 필요한가: 온보딩을 마쳤고 정지되지 않았는데 동의한 버전이 현재와 다르다.
-- 로그인 전·온보딩 전·정지는 각 RPC의 기존 검사(AUTH_REQUIRED, PROFILE_INCOMPLETE)에 맡긴다. 내부용
CREATE OR REPLACE FUNCTION legal_consent_outdated(p_user UUID) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM users
     WHERE id = p_user AND is_onboarded AND NOT is_suspended
       AND legal_version IS DISTINCT FROM legal_version()
  )
$$;
REVOKE ALL ON FUNCTION legal_consent_outdated(UUID) FROM PUBLIC, anon, authenticated;

-- 합류·개설·장소 요청: 기존 함수를 *_core로 이름을 바꾸고, 같은 이름·인자의 함수가 동의를 먼저 확인한다.
-- 검사 순서는 기존 AUTH_REQUIRED → PROFILE_INCOMPLETE 바로 뒤에 TERMS_UPDATED가 오는 것과 같다
-- (로그인 전·온보딩 전·정지면 legal_consent_outdated가 false라 core가 기존 코드를 돌려준다).
ALTER FUNCTION join_slot(UUID, BOOLEAN, BOOLEAN) RENAME TO join_slot_core;
ALTER FUNCTION create_slot(TEXT, UUID, TEXT, TEXT, TIMESTAMPTZ, INT, INT, INT, BOOLEAN, BOOLEAN, TEXT, TEXT, JSONB, BOOLEAN)
  RENAME TO create_slot_core;
ALTER FUNCTION request_venue_slot(TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, INT, TEXT) RENAME TO request_venue_slot_core;
REVOKE ALL ON FUNCTION join_slot_core(UUID, BOOLEAN, BOOLEAN) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION create_slot_core(TEXT, UUID, TEXT, TEXT, TIMESTAMPTZ, INT, INT, INT, BOOLEAN, BOOLEAN, TEXT, TEXT, JSONB, BOOLEAN)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION request_venue_slot_core(TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, INT, TEXT)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION join_slot(p_slot_id UUID, p_swap BOOLEAN DEFAULT FALSE, p_share_social BOOLEAN DEFAULT FALSE)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF legal_consent_outdated(auth.uid()) THEN RETURN jsonb_build_object('ok',false,'code','TERMS_UPDATED'); END IF;
  RETURN join_slot_core(p_slot_id, p_swap, p_share_social);
END $$;

CREATE FUNCTION create_slot(
  p_category TEXT, p_venue_id UUID, p_title TEXT, p_description TEXT,
  p_start TIMESTAMPTZ, p_duration_min INT, p_min INT, p_max INT,
  p_women_only BOOLEAN, p_similar_age BOOLEAN, p_main_language TEXT,
  p_meeting_point_text TEXT DEFAULT NULL, p_details JSONB DEFAULT '{}'::JSONB, p_share_social BOOLEAN DEFAULT FALSE
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF legal_consent_outdated(auth.uid()) THEN RETURN jsonb_build_object('ok',false,'code','TERMS_UPDATED'); END IF;
  RETURN create_slot_core(p_category, p_venue_id, p_title, p_description, p_start, p_duration_min, p_min, p_max,
                          p_women_only, p_similar_age, p_main_language, p_meeting_point_text, p_details, p_share_social);
END $$;

CREATE FUNCTION request_venue_slot(
  p_category TEXT, p_place_name TEXT, p_place_address TEXT, p_place_link TEXT,
  p_desired_start TIMESTAMPTZ, p_party_size INT, p_note TEXT DEFAULT NULL
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF legal_consent_outdated(auth.uid()) THEN RETURN jsonb_build_object('ok',false,'code','TERMS_UPDATED'); END IF;
  RETURN request_venue_slot_core(p_category, p_place_name, p_place_address, p_place_link, p_desired_start, p_party_size, p_note);
END $$;

-- 실행 권한은 기존 함수와 같게 둔다(기본 PUBLIC: 로그인 전 호출도 AUTH_REQUIRED를 돌려준다)
