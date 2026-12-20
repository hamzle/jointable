-- JT-505: 표시 이름 규칙. 앞뒤 공백 없이 1~30자, 줄바꿈 등 제어 문자 금지.
-- 다른 사람에게는 첫 단어(first name)만 보인다(slot_roster, list_my_blocks, list_my_review_targets).
-- 가입 트리거도 같은 규칙으로 정리해 넣는다(OAuth 이름이 길거나 비어 있어도 가입이 실패하지 않게).

CREATE OR REPLACE FUNCTION normalize_display_name(p_name TEXT) RETURNS TEXT
LANGUAGE sql IMMUTABLE AS $$
  SELECT COALESCE(
    NULLIF(btrim(left(btrim(regexp_replace(COALESCE(p_name, ''), '[[:cntrl:][:space:]]+', ' ', 'g')), 30)), ''),
    'Traveler')
$$;
REVOKE ALL ON FUNCTION normalize_display_name(TEXT) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION handle_new_user() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.users (id, email, display_name, avatar_url)
  VALUES (
    NEW.id,
    NEW.email,
    normalize_display_name(COALESCE(NULLIF(NEW.raw_user_meta_data->>'full_name',''),
                                    NULLIF(NEW.raw_user_meta_data->>'name',''))),
    NEW.raw_user_meta_data->>'avatar_url'
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END $$;

-- 기존 행을 먼저 정리한 뒤 제약을 건다(규칙에 안 맞는 행이 남아 있으면 그 사람의 다른 수정까지 막히므로)
UPDATE users SET display_name = normalize_display_name(display_name)
 WHERE display_name IS DISTINCT FROM normalize_display_name(display_name);

ALTER TABLE users
  ADD CONSTRAINT users_display_name_valid CHECK (
    display_name = btrim(display_name)
    AND char_length(display_name) BETWEEN 1 AND 30
    AND display_name !~ '[[:cntrl:]]'
  );
