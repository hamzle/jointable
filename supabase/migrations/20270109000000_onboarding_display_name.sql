-- 온보딩에서 표시 이름을 직접 받는다(JT-103). 이메일 코드로 가입하면 계정에 이름이 없어 모두 "Traveler"로 보이던 문제.
-- 규칙은 users_display_name_valid와 같다: 앞뒤 공백 제거 후 1~30자, 제어 문자 금지. 어기면 INVALID_INPUT.
-- p_display_name을 보내지 않으면(NULL) 가입 때 이름을 그대로 둔다(배포 중에 남아 있는 이전 화면이 깨지지 않게).
-- 검사 순서: AUTH_REQUIRED → CONSENT_REQUIRED → INVALID_INPUT(이름) → ALREADY_ONBOARDED
-- 인자가 늘면 다른 함수가 되므로 이전 것을 지운다(둘 다 있으면 7개 인자 호출이 모호해진다).
DROP FUNCTION public.complete_onboarding(TEXT, TEXT, TEXT, TEXT[], BOOLEAN, BOOLEAN, BOOLEAN);

CREATE FUNCTION public.complete_onboarding(
  p_nationality TEXT, p_age_group TEXT, p_gender TEXT, p_languages TEXT[],
  p_adult_confirmed BOOLEAN, p_accept_terms BOOLEAN, p_accept_privacy BOOLEAN,
  p_display_name TEXT DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_name TEXT := btrim(p_display_name);
BEGIN
  IF auth.uid() IS NULL THEN RETURN jsonb_build_object('ok',false,'code','AUTH_REQUIRED'); END IF;
  IF NOT (p_adult_confirmed AND p_accept_terms AND p_accept_privacy) THEN
    RETURN jsonb_build_object('ok',false,'code','CONSENT_REQUIRED');
  END IF;
  IF v_name IS NOT NULL AND (char_length(v_name) NOT BETWEEN 1 AND 30 OR v_name ~ '[[:cntrl:]]') THEN
    RETURN jsonb_build_object('ok',false,'code','INVALID_INPUT');
  END IF;
  UPDATE users
     SET display_name = COALESCE(v_name, display_name),
         nationality = upper(p_nationality), age_group = p_age_group, gender = p_gender,
         languages = COALESCE(p_languages, '{}'),
         adult_confirmed_at = NOW(), terms_accepted_at = NOW(), privacy_accepted_at = NOW(),
         legal_version = legal_version(),
         is_onboarded = TRUE
   WHERE id = auth.uid() AND is_onboarded = FALSE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','ALREADY_ONBOARDED'); END IF;
  RETURN jsonb_build_object('ok', true);
END $$;

-- 권한은 이전 함수와 같다(03 4절)
GRANT EXECUTE ON FUNCTION
  public.complete_onboarding(TEXT, TEXT, TEXT, TEXT[], BOOLEAN, BOOLEAN, BOOLEAN, TEXT)
TO anon, authenticated, service_role;
