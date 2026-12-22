-- 탈퇴(01 BR-14, G5): 행을 지우지 않고 익명화한다.
-- 1) users.deleted_at: 탈퇴 시각. 행은 남겨 지난 참가·리뷰·신고·정지·감사 기록이 가리키는 대상을 유지한다.
-- 2) delete_account(p_user): service role 전용. 앱 서버(Server Action)가 로그인 세션으로 본인을 확인한 뒤 부르고,
--    이어서 Auth Admin API의 soft delete로 로그인 수단을 없앤다(이메일이 비워져 같은 이메일로 새 계정 가입 가능).
--    사용자가 직접 부를 수 없게 해 "프로필만 지워지고 로그인은 남는" 상태를 클라이언트가 만들지 못하게 한다.
-- 정리 순서(한 트랜잭션):
--   a) 시작 전 모임에서 빠진다(admin_set_user_suspension과 같은 승계·취소 규칙, 늦은 취소 패널티 없음)
--   b) 처리 중이거나 승인 후 쓰지 않은 장소 요청을 취소한다(운영자 목록에 "승인 뒤 취소"로 남아 점포에 알릴 수 있다)
--   c) 개인정보가 담긴 행을 지운다: SNS 계정, SNS 인증 요청, 본인 인증 결과, 알림, 차단 관계(양방향)
--   d) 운영자였다면 권한을 회수한다(행은 남긴다, 09 1절)
--   e) users의 개인정보 칸을 비운다. is_onboarded=false라 Auth 삭제 전 잠깐 남은 세션으로도 개설·합류할 수 없다
-- 남기는 것: 지난 참가·체크인, 리뷰(쓴 것·받은 것), 신고, 정지 이력, 혜택 사용, 감사 기록, 모임(호스트였던 지난 모임 포함)
-- 정지된 계정은 탈퇴할 수 없다(ACCOUNT_SUSPENDED, 지원 문의). 이미 탈퇴한 계정은 다시 정리하지 않고 ok(재시도용).

ALTER TABLE users ADD COLUMN deleted_at TIMESTAMPTZ;

-- 반환: { ok: true, left_tables, cancelled_tables, cancelled_requests, already_deleted }
--       { ok: false, code: INVALID_INPUT | USER_NOT_FOUND | ACCOUNT_SUSPENDED }
CREATE OR REPLACE FUNCTION delete_account(p_user UUID) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_user      users%ROWTYPE;
  v_part      RECORD;
  v_next      participants%ROWTYPE;
  v_left      INT := 0;
  v_cancelled INT := 0;
  v_requests  INT := 0;
BEGIN
  IF p_user IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT');
  END IF;

  SELECT * INTO v_user FROM users WHERE id = p_user FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'USER_NOT_FOUND');
  END IF;
  IF v_user.deleted_at IS NOT NULL THEN
    RETURN jsonb_build_object('ok', true, 'left_tables', 0, 'cancelled_tables', 0,
                              'cancelled_requests', 0, 'already_deleted', true);
  END IF;
  IF v_user.is_suspended THEN
    RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_SUSPENDED');
  END IF;

  -- a) 시작 전 모임. 모임 id 순으로 잠가 다른 트랜잭션과 잠금 순서를 맞춘다
  FOR v_part IN
    SELECT p.id, p.slot_id, p.role
      FROM participants p
      JOIN slots s ON s.id = p.slot_id
     WHERE p.user_id = p_user
       AND p.status = 'joined'
       AND s.status IN ('open', 'confirmed', 'full')
       AND s.start_time > NOW()
     ORDER BY p.slot_id
  LOOP
    PERFORM 1 FROM slots WHERE id = v_part.slot_id FOR UPDATE;
    UPDATE participants SET status = 'cancelled', cancelled_at = NOW(), late_cancel = false
     WHERE id = v_part.id AND status = 'joined';
    IF NOT FOUND THEN CONTINUE; END IF;
    v_left := v_left + 1;

    IF v_part.role = 'host' THEN
      SELECT * INTO v_next FROM participants
       WHERE slot_id = v_part.slot_id AND status = 'joined' AND role = 'guest'
       ORDER BY joined_at LIMIT 1;
      IF FOUND THEN
        UPDATE participants SET role = 'host' WHERE id = v_next.id;
        UPDATE slots SET host_id = v_next.user_id WHERE id = v_part.slot_id;
        INSERT INTO notifications (user_id, type, payload)
        VALUES (v_next.user_id, 'host_promoted', jsonb_build_object('slot_id', v_part.slot_id));
      ELSE
        UPDATE slots SET status = 'cancelled', joined_count = 0 WHERE id = v_part.slot_id;
        v_cancelled := v_cancelled + 1;
        CONTINUE;
      END IF;
    END IF;

    PERFORM refresh_slot_status(v_part.slot_id);
  END LOOP;

  -- b) 장소 요청(cancel_venue_request와 같은 조건)
  UPDATE venue_requests
     SET status = 'cancelled', cancelled_at = NOW(), updated_at = NOW()
   WHERE user_id = p_user
     AND (status IN ('new', 'contacting') OR (status = 'approved' AND used_slot_id IS NULL));
  GET DIAGNOSTICS v_requests = ROW_COUNT;

  -- c) 개인정보 행
  DELETE FROM social_verification_requests WHERE user_id = p_user;
  DELETE FROM social_links WHERE user_id = p_user;
  DELETE FROM identity_verifications WHERE user_id = p_user;
  DELETE FROM notifications WHERE user_id = p_user;
  DELETE FROM blocks WHERE blocker_id = p_user OR blocked_id = p_user;

  -- d) 운영자 권한
  UPDATE operators SET revoked_at = NOW() WHERE user_id = p_user AND revoked_at IS NULL;

  -- e) 프로필. display_name은 기본값(다른 사람에게는 이름 없는 "Traveler"로 보인다)
  UPDATE users
     SET email = NULL,
         display_name = 'Traveler',
         avatar_url = NULL,
         nationality = NULL,
         age_group = NULL,
         gender = NULL,
         languages = '{}',
         current_hotel_id = NULL,
         email_notifications = false,
         locale = NULL,
         is_onboarded = false,
         deleted_at = NOW()
   WHERE id = p_user;

  RETURN jsonb_build_object('ok', true, 'left_tables', v_left, 'cancelled_tables', v_cancelled,
                            'cancelled_requests', v_requests, 'already_deleted', false);
END $$;

REVOKE ALL ON FUNCTION delete_account(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION delete_account(UUID) TO service_role;

-- 탈퇴한 사람은 리뷰 대상 목록에서 뺀다(본문은 20261219000300_reviews.sql과 같고 deleted_at 조건만 더함)
CREATE OR REPLACE FUNCTION list_my_review_targets()
RETURNS TABLE (out_slot_id UUID, out_user_id UUID, out_first_name TEXT, out_role TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT s.id, p.user_id, NULLIF(split_part(u.display_name, ' ', 1), ''), p.role
    FROM participants me
    JOIN slots s ON s.id = me.slot_id
    JOIN participants p ON p.slot_id = s.id AND p.status = 'checked_in' AND p.user_id <> me.user_id
    JOIN users u ON u.id = p.user_id
   WHERE me.user_id = auth.uid()
     AND me.status = 'checked_in'
     AND u.deleted_at IS NULL
     AND s.status <> 'cancelled'
     AND NOW() >= s.end_time
     AND NOW() <= s.end_time + review_window()
     AND NOT EXISTS (SELECT 1 FROM reviews r
                      WHERE r.slot_id = s.id AND r.reviewer_id = me.user_id AND r.reviewee_id = p.user_id)
   ORDER BY s.end_time DESC, s.id, (p.role = 'host') DESC, p.joined_at, p.user_id;
$$;
REVOKE ALL ON FUNCTION list_my_review_targets() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION list_my_review_targets() TO authenticated;
