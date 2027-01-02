-- JT-311(D-21): 호스트의 SNS는 호스트가 되는 조건이므로 모임별 공개 토글 없이 로그인 사용자에게 합류 전에도 공개한다.
-- 게스트 규칙은 그대로다(기본 비공개, 모임별 동의, 게스트끼리는 상호 공개). Women Only 모임의 비참가 비여성 비공개와
-- 차단 관계 제외도 그대로다(BR-16).
--
-- 1) 호스트 참가 행의 share_social은 항상 TRUE다. 개설(create_slot), 승계(promote_next_host), 공개 끄기(set_social_sharing),
--    연결 삭제(remove_social_link) 어느 경로로 바뀌어도 트리거가 TRUE로 되돌린다. 그래서 호스트는 공개를 켠 게스트를
--    상호 공개 규칙대로 볼 수 있고, slot_roster.shares_social도 호스트는 TRUE다.
-- 2) get_slot_social_links는 호스트 계정을 share_social과 관계없이 돌려준다(위 트리거가 있어도 명시한다).

CREATE OR REPLACE FUNCTION participants_host_always_shares() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.role = 'host' THEN NEW.share_social := TRUE; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION participants_host_always_shares() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION participants_host_always_shares() TO service_role;
COMMENT ON FUNCTION participants_host_always_shares() IS '호스트 참가 행은 항상 SNS 공개(D-21, JT-311)';

CREATE TRIGGER participants_host_always_shares
  BEFORE INSERT OR UPDATE OF role, share_social ON participants
  FOR EACH ROW EXECUTE FUNCTION participants_host_always_shares();

UPDATE participants SET share_social = TRUE WHERE role = 'host' AND NOT share_social;

-- SNS 열람 규칙(BR-16, D-21)
--   1) 로그인한 사용자만 열람 가능, 차단 관계는 제외
--   2) 호스트 계정은 합류 전이라도 로그인 사용자에게 공개(토글 없음)
--   3) 게스트 계정은 공개를 켠(share_social) 경우에만, 그리고 보는 사람이 참가자이면서 공개를 켰을 때만(상호 공개).
--      호스트는 항상 공개이므로 공개를 켠 게스트를 본다
--   4) Women Only 모임은 비참가 비여성에게 공개하지 않음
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

  SELECT TRUE, pm.share_social OR pm.role = 'host' INTO v_joined, v_me_share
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
     AND p.user_id <> v_uid
     AND NOT EXISTS (
       SELECT 1 FROM blocks b
        WHERE (b.blocker_id = v_uid AND b.blocked_id = p.user_id)
           OR (b.blocked_id = v_uid AND b.blocker_id = p.user_id))
     AND (p.role = 'host' OR (p.share_social AND v_joined AND v_me_share));
END $$;
