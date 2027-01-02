-- JT-312b 점포 호스트의 제휴 장소 연결(D-21b, 2027-01-02 결정 D-21i~k).
-- 운영자가 점포 계정(store_hosts)을 제휴 장소(venues.source='partner') 하나에 연결한다(1대 1, D-21k).
--  - 연결되면 점포의 자기 장소(source='store')는 닫히고, 점포는 연결된 제휴 장소에서 연다(D-21i).
--    그 모임은 제휴 장소 값(QR 체크인, 혜택)을 따른다. 제휴 장소는 지금처럼 다른 호스트도 쓸 수 있다.
--  - 해제하면 자기 장소가 다시 열린다. 이미 연 제휴 장소 모임은 그대로 둔다.
--  - 연결된 점포 계정은 그 계정이 호스트인 모든 모임에서 "제휴 점포" 배지를 받는다(D-21j):
--    slot_roster.store_partner, is_trust_verified(확인된 호스트)에 포함.
--  - 감사 로그는 앱 서버가 log_admin_action으로 남긴다(store.link / store.unlink).

-- 1. 연결 칸
ALTER TABLE store_hosts ADD COLUMN partner_venue_id UUID UNIQUE REFERENCES venues(id) ON DELETE SET NULL;
ALTER TABLE store_hosts ADD COLUMN linked_at TIMESTAMPTZ;
ALTER TABLE store_hosts ADD CONSTRAINT store_hosts_linked_chk CHECK ((partner_venue_id IS NULL) = (linked_at IS NULL));
COMMENT ON COLUMN store_hosts.partner_venue_id IS '운영자가 연결한 제휴 장소(D-21i~k, JT-312b). 장소 하나에 점포 계정 하나';

-- 1b. 점포 주인은 닫힌 자기 장소도 읽는다. 연결된 동안에도 Me 화면에서 점포 정보를 보고 고칠 수 있게.
--     다른 사용자에게는 read_all 그대로(열린 장소만). 개설 목록은 앱이 active만 고른다
CREATE POLICY read_own_store ON venues FOR SELECT TO authenticated USING (owner_user_id = (SELECT auth.uid()));

-- 2. 확인된 호스트 배지: 인증된 SNS, 본인 인증, 또는 제휴 점포(D-21j)
CREATE OR REPLACE FUNCTION is_trust_verified(p_user UUID) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM social_links sl WHERE sl.user_id = p_user AND sl.verification <> 'unverified')
      OR EXISTS (SELECT 1 FROM identity_verifications iv WHERE iv.user_id = p_user)
      OR EXISTS (SELECT 1 FROM store_hosts sh WHERE sh.user_id = p_user AND sh.partner_venue_id IS NOT NULL);
$$;
COMMENT ON FUNCTION is_trust_verified(UUID) IS '확인된 호스트 배지(D-21): 인증된 SNS(verified_*), 본인 인증, 또는 제휴 점포(D-21j). 개설 자격은 can_host';

-- 3. 참가자 목록에 제휴 점포 여부를 더한다(마지막 컬럼). 행 범위는 20270107000000과 같다
CREATE OR REPLACE VIEW slot_roster AS
SELECT p.slot_id,
       p.role,
       p.status,
       u.id AS user_id,
       split_part(u.display_name, ' ', 1) AS first_name,
       u.nationality,
       u.age_group,
       u.gender,
       u.verified_visits,
       p.share_social AS shares_social,
       EXISTS (SELECT 1 FROM social_links sl
                WHERE sl.user_id = u.id AND sl.verification <> 'unverified') AS sns_verified,
       EXISTS (SELECT 1 FROM identity_verifications iv WHERE iv.user_id = u.id) AS id_verified,
       EXISTS (SELECT 1 FROM store_hosts sh
                WHERE sh.user_id = u.id AND sh.partner_venue_id IS NOT NULL) AS store_partner
  FROM participants p
  JOIN users u ON u.id = p.user_id
  JOIN slots s ON s.id = p.slot_id
 WHERE p.status IN ('joined', 'checked_in')
   -- slots_read와 같은 조건
   AND (s.status IN ('open', 'confirmed', 'full')
        OR s.host_id = auth.uid()
        OR EXISTS (SELECT 1 FROM participants me WHERE me.slot_id = s.id AND me.user_id = auth.uid()));

REVOKE ALL ON slot_roster FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON slot_roster TO anon, authenticated, service_role;

-- 4. 점포 정보 저장: 연결된 동안은 자기 장소를 다시 열지 않는다(나머지는 20270113000000과 같다)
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

-- 5. 연결(운영자, service role)
-- 반환: { ok: true, venue_id }
--       { ok: false, code: NOT_OPERATOR | INVALID_INPUT | STORE_NOT_FOUND | STORE_ALREADY_LINKED
--                         | VENUE_NOT_FOUND | VENUE_ALREADY_LINKED | STORE_HAS_TABLES }
--       같은 장소에 다시 연결하면 그대로 성공(멱등)
CREATE OR REPLACE FUNCTION admin_link_store(p_operator UUID, p_user_id UUID, p_venue_id UUID) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_store store_hosts%ROWTYPE;
BEGIN
  IF p_operator IS NULL
     OR NOT EXISTS (SELECT 1 FROM operators WHERE user_id = p_operator AND revoked_at IS NULL) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_OPERATOR');
  END IF;
  IF p_user_id IS NULL OR p_venue_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT');
  END IF;
  SELECT * INTO v_store FROM store_hosts WHERE user_id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'STORE_NOT_FOUND'); END IF;
  IF v_store.partner_venue_id = p_venue_id THEN
    RETURN jsonb_build_object('ok', true, 'venue_id', p_venue_id);
  END IF;
  IF v_store.partner_venue_id IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'STORE_ALREADY_LINKED');
  END IF;
  PERFORM 1 FROM venues WHERE id = p_venue_id AND source = 'partner' AND active FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'VENUE_NOT_FOUND'); END IF;
  IF EXISTS (SELECT 1 FROM store_hosts WHERE partner_venue_id = p_venue_id) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'VENUE_ALREADY_LINKED');
  END IF;
  -- 자기 장소를 닫으면 그곳의 예정 모임이 보이지 않게 되므로 먼저 끝나거나 취소되어야 한다
  IF EXISTS (SELECT 1 FROM slots WHERE venue_id = v_store.venue_id AND status IN ('open','confirmed','full')) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'STORE_HAS_TABLES');
  END IF;
  UPDATE store_hosts SET partner_venue_id = p_venue_id, linked_at = NOW(), updated_at = NOW()
   WHERE user_id = p_user_id;
  UPDATE venues SET active = FALSE WHERE id = v_store.venue_id;
  RETURN jsonb_build_object('ok', true, 'venue_id', p_venue_id);
END $$;

-- 6. 해제(운영자, service role). 자기 장소를 다시 연다
-- 반환: { ok: true } | { ok: false, code: NOT_OPERATOR | INVALID_INPUT | STORE_NOT_FOUND | STORE_NOT_LINKED }
CREATE OR REPLACE FUNCTION admin_unlink_store(p_operator UUID, p_user_id UUID) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_store store_hosts%ROWTYPE;
BEGIN
  IF p_operator IS NULL
     OR NOT EXISTS (SELECT 1 FROM operators WHERE user_id = p_operator AND revoked_at IS NULL) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_OPERATOR');
  END IF;
  IF p_user_id IS NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT'); END IF;
  SELECT * INTO v_store FROM store_hosts WHERE user_id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'STORE_NOT_FOUND'); END IF;
  IF v_store.partner_venue_id IS NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'STORE_NOT_LINKED'); END IF;
  UPDATE store_hosts SET partner_venue_id = NULL, linked_at = NULL, updated_at = NOW() WHERE user_id = p_user_id;
  UPDATE venues SET active = TRUE WHERE id = v_store.venue_id;
  RETURN jsonb_build_object('ok', true);
END $$;

REVOKE ALL ON FUNCTION admin_link_store(UUID, UUID, UUID), admin_unlink_store(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION admin_link_store(UUID, UUID, UUID), admin_unlink_store(UUID, UUID) TO service_role;
