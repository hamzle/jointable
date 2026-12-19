-- JT-603: 내 차단 목록 읽기.
-- users는 직접 조회하지 않고 slot_roster는 활성 참가자만 보여서, 상대가 모임을 나가면 이름을 읽을 수 없다.
-- 내가 차단한 사람의 user_id, first name(성 비노출, slot_roster와 같은 규칙), 차단 시각만 돌려준다.
CREATE OR REPLACE FUNCTION list_my_blocks()
RETURNS TABLE (out_user_id UUID, out_first_name TEXT, out_blocked_at TIMESTAMPTZ)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT b.blocked_id,
         NULLIF(split_part(u.display_name, ' ', 1), ''),
         b.created_at
    FROM blocks b
    JOIN users u ON u.id = b.blocked_id
   WHERE b.blocker_id = auth.uid()
   ORDER BY b.created_at DESC, b.blocked_id;
$$;

REVOKE ALL ON FUNCTION list_my_blocks() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION list_my_blocks() TO authenticated;
