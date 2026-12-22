-- 탈퇴한 계정(users.deleted_at)은 정지하지 않는다(D-19 후속). 로그인할 수 없는 익명 행이라 정지할 의미가 없고,
-- 운영자 화면에서 "정지됨"으로 보이면 헷갈린다. 정지 해제는 막지 않는다(탈퇴 전 정지 상태가 남은 행을 풀 수 있게).
-- 본문은 그대로 두고(20261224000000_user_suspension.sql) 이름을 *_core로 바꾼 뒤 같은 이름의 바깥 함수가 먼저 확인한다
-- (약관 확인과 같은 방식, 20270101000000_legal_consent.sql).
ALTER FUNCTION admin_set_user_suspension(UUID, UUID, BOOLEAN, TEXT, UUID) RENAME TO admin_set_user_suspension_core;
REVOKE ALL ON FUNCTION admin_set_user_suspension_core(UUID, UUID, BOOLEAN, TEXT, UUID) FROM PUBLIC, anon, authenticated, service_role;

-- 검사 순서: 본체와 같은 NOT_OPERATOR·INVALID_INPUT 뒤에 ACCOUNT_DELETED(정지할 때만), 나머지는 본체가 한다
CREATE FUNCTION admin_set_user_suspension(
  p_user_id UUID, p_operator UUID, p_suspend BOOLEAN, p_note TEXT, p_report_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_suspend
     AND p_operator IS NOT NULL
     AND EXISTS (SELECT 1 FROM operators WHERE user_id = p_operator AND revoked_at IS NULL)
     AND EXISTS (SELECT 1 FROM users WHERE id = p_user_id AND deleted_at IS NOT NULL) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_DELETED');
  END IF;
  RETURN admin_set_user_suspension_core(p_user_id, p_operator, p_suspend, p_note, p_report_id);
END $$;

REVOKE ALL ON FUNCTION admin_set_user_suspension(UUID, UUID, BOOLEAN, TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION admin_set_user_suspension(UUID, UUID, BOOLEAN, TEXT, UUID) TO service_role;
