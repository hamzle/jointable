-- D-9: 나가기·교체·호스트 이탈 한계 결정 (01 7절 G7·G8·G12·G21)
--  - G7  취소 마감(cancel_deadline)이 지난 모임을 교체(swap)로 빠지면 나가기와 같이 늦은 취소다(late_cancel, 매너 점수 차감).
--        TIME_CONFLICT 응답에 conflict_late_cancel을 넣어 확인 대화상자가 미리 알린다. 성공 응답에는 swap_late_cancel.
--  - G8  지금 그대로: 시작 후에도 체크인 전이면 나갈 수 있고 늦은 취소로 처리한다(코드 변경 없음).
--  - G12 코드 체크인(host_code) 모임에서 호스트가 끝까지 체크인하지 않으면 게스트는 노쇼가 아니라 패널티 없는 취소,
--        호스트만 노쇼(slot_maintenance 2a).
--  - G21 호스트가 빠질 때 승계 대상에 체크인한 게스트도 넣는다(가장 먼저 합류한 사람). leave_slot, 정지, 탈퇴가
--        같은 규칙을 쓰도록 promote_next_host()로 모은다.
-- 함수 본문은 각 원본(baseline, user_suspension, account_deletion, slot_reminders)에서 바뀐 부분만 고쳤다.

-- 늦은 취소 매너 점수 차감값(예시값, G11). leave_slot과 교체가 같은 값을 쓴다
CREATE OR REPLACE FUNCTION late_cancel_penalty() RETURNS NUMERIC
LANGUAGE sql IMMUTABLE AS $$ SELECT 0.5::NUMERIC $$;
REVOKE ALL ON FUNCTION late_cancel_penalty() FROM PUBLIC, anon, authenticated;

-- 호스트 승계(G21). 호출하는 쪽이 모임 행을 잠근 뒤 부른다. 남은 게스트(joined·checked_in) 중 가장 먼저 합류한 사람을
-- 호스트로 올리고 host_promoted 알림을 넣는다. 새 호스트 id, 없으면 NULL
CREATE OR REPLACE FUNCTION promote_next_host(p_slot_id UUID) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_next participants%ROWTYPE;
BEGIN
  SELECT * INTO v_next FROM participants
   WHERE slot_id = p_slot_id AND status IN ('joined','checked_in') AND role = 'guest'
   ORDER BY joined_at LIMIT 1;
  IF NOT FOUND THEN RETURN NULL; END IF;
  UPDATE participants SET role = 'host' WHERE id = v_next.id;
  UPDATE slots SET host_id = v_next.user_id WHERE id = p_slot_id;
  INSERT INTO notifications (user_id, type, payload)
  VALUES (v_next.user_id, 'host_promoted', jsonb_build_object('slot_id', p_slot_id));
  RETURN v_next.user_id;
END $$;
REVOKE ALL ON FUNCTION promote_next_host(UUID) FROM PUBLIC, anon, authenticated;

-- 아래 CREATE OR REPLACE는 기존 권한(GRANT/REVOKE)을 그대로 유지한다

-- G7: 교체 늦은 취소
CREATE OR REPLACE FUNCTION join_slot_core(p_slot_id UUID, p_swap BOOLEAN DEFAULT FALSE,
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
  v_swap_late BOOLEAN := FALSE;  -- 교체로 빠지는 모임의 취소 마감이 지났는가(D-9 G7)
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
    SELECT NOW() > cancel_deadline INTO v_swap_late FROM slots WHERE id = v_conflict.slot_id;
    IF NOT p_swap THEN
      -- conflict_late_cancel: 교체하면 겹치는 모임은 늦은 취소가 된다(확인 대화상자에 알린다)
      RETURN jsonb_build_object('ok',false,'code','TIME_CONFLICT','conflict_slot_id',v_conflict.slot_id,
                                'conflict_late_cancel',COALESCE(v_swap_late, FALSE));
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
    -- 취소 마감이 지난 모임을 교체로 빠지면 나가기와 같이 늦은 취소다(D-9 G7). 합류가 실패하면 차감도 롤백된다
    IF v_swapped THEN
      v_swap_late := COALESCE(v_swap_late, FALSE);
      UPDATE participants SET status = 'cancelled', cancelled_at = NOW(), late_cancel = v_swap_late
       WHERE id = v_conflict.id;
      IF v_swap_late THEN
        UPDATE users SET manner_score = GREATEST(manner_score - late_cancel_penalty(), 0) WHERE id = v_uid;
      END IF;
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
  RETURN jsonb_build_object('ok', true, 'slot_id', p_slot_id, 'swapped', v_swapped,
                            'swap_late_cancel', v_swapped AND v_swap_late);
END $$;

-- G21: 나가기 승계
CREATE OR REPLACE FUNCTION leave_slot(p_slot_id UUID) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid  UUID := auth.uid();
  v_slot slots%ROWTYPE;
  v_part participants%ROWTYPE;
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
    UPDATE users SET manner_score = GREATEST(manner_score - late_cancel_penalty(), 0) WHERE id = v_uid;
  END IF;
 
  -- 호스트 이탈: 가장 먼저 합류한 게스트(체크인한 사람 포함, D-9 G21)에게 승계, 없으면 슬롯 취소
  IF v_part.role = 'host' AND promote_next_host(p_slot_id) IS NULL THEN
    UPDATE slots SET status = 'cancelled', joined_count = 0 WHERE id = p_slot_id;
    RETURN jsonb_build_object('ok', true, 'slot_cancelled', true);
  END IF;
 
  PERFORM refresh_slot_status(p_slot_id);
  RETURN jsonb_build_object('ok', true, 'late_cancel', v_late);
END $$;

-- G21: 정지 승계(바깥 함수 admin_set_user_suspension은 그대로)
CREATE OR REPLACE FUNCTION admin_set_user_suspension_core(
  p_user_id UUID, p_operator UUID, p_suspend BOOLEAN, p_note TEXT, p_report_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_note      TEXT := NULLIF(btrim(p_note), '');
  v_suspended BOOLEAN;
  v_part      RECORD;
  v_left      INT := 0;
  v_cancelled INT := 0;
BEGIN
  IF p_operator IS NULL
     OR NOT EXISTS (SELECT 1 FROM operators WHERE user_id = p_operator AND revoked_at IS NULL) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_OPERATOR');
  END IF;
  IF p_user_id IS NULL OR p_suspend IS NULL OR v_note IS NULL OR char_length(v_note) > 500 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT');
  END IF;
  IF p_report_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM reports WHERE id = p_report_id AND target_user_id = p_user_id) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT');
  END IF;
  IF p_user_id = p_operator THEN
    RETURN jsonb_build_object('ok', false, 'code', 'CANNOT_SUSPEND_SELF');
  END IF;

  SELECT is_suspended INTO v_suspended FROM users WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'USER_NOT_FOUND');
  END IF;
  -- 같은 상태로는 바꾸지 않는다(다른 운영자가 먼저 처리한 경우도 여기서 막힌다)
  IF p_suspend AND v_suspended THEN
    RETURN jsonb_build_object('ok', false, 'code', 'ALREADY_SUSPENDED');
  END IF;
  IF NOT p_suspend AND NOT v_suspended THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_SUSPENDED');
  END IF;

  UPDATE users SET is_suspended = p_suspend WHERE id = p_user_id;

  IF p_suspend THEN
    -- 모임 id 순으로 잠가 다른 트랜잭션과 잠금 순서를 맞춘다
    FOR v_part IN
      SELECT p.id, p.slot_id, p.role
        FROM participants p
        JOIN slots s ON s.id = p.slot_id
       WHERE p.user_id = p_user_id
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

      -- 호스트면 승계(체크인한 게스트 포함, D-9 G21), 없으면 모임 취소
      IF v_part.role = 'host' AND promote_next_host(v_part.slot_id) IS NULL THEN
        UPDATE slots SET status = 'cancelled', joined_count = 0 WHERE id = v_part.slot_id;
        v_cancelled := v_cancelled + 1;
        CONTINUE;
      END IF;

      PERFORM refresh_slot_status(v_part.slot_id);
    END LOOP;
  END IF;

  INSERT INTO user_suspensions (user_id, action, operator_id, note, report_id, left_tables, cancelled_tables)
  VALUES (p_user_id, CASE WHEN p_suspend THEN 'suspend' ELSE 'unsuspend' END, p_operator, v_note, p_report_id, v_left, v_cancelled);

  RETURN jsonb_build_object('ok', true, 'suspended', p_suspend, 'left_tables', v_left, 'cancelled_tables', v_cancelled);
END $$;

-- G21: 탈퇴 승계
CREATE OR REPLACE FUNCTION delete_account(p_user UUID) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_user      users%ROWTYPE;
  v_part      RECORD;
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

    -- 호스트면 승계(체크인한 게스트 포함, D-9 G21), 없으면 모임 취소
    IF v_part.role = 'host' AND promote_next_host(v_part.slot_id) IS NULL THEN
      UPDATE slots SET status = 'cancelled', joined_count = 0 WHERE id = v_part.slot_id;
      v_cancelled := v_cancelled + 1;
      CONTINUE;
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

-- G12: 호스트 불참 코드 모임
CREATE OR REPLACE FUNCTION slot_maintenance() RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  -- 1) confirm_deadline까지 min 미달 → 슬롯 취소, 참가자도 cancelled(시간대 점유 해제), 알림
  WITH cancelled AS (
    UPDATE slots SET status = 'cancelled'
     WHERE status = 'open' AND confirm_deadline <= NOW()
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

  -- 2a) 코드 체크인(host_code) 모임에서 호스트가 끝까지 체크인하지 않았으면 게스트는 체크인할 방법이 없었다(D-9 G12).
  --     게스트는 노쇼가 아니라 패널티 없는 취소로 남기고, 호스트는 아래 2)에서 노쇼가 된다
  UPDATE participants p SET status = 'cancelled', cancelled_at = NOW(), late_cancel = FALSE
    FROM slots s
   WHERE p.slot_id = s.id AND s.status IN ('confirmed','full')
     AND s.end_time < NOW() AND s.checkin_method = 'host_code'
     AND p.status = 'joined' AND p.role = 'guest'
     AND NOT EXISTS (SELECT 1 FROM participants h
                      WHERE h.slot_id = s.id AND h.role = 'host' AND h.status = 'checked_in');

  -- 2) 종료 후에도 체크인하지 않은 참가자 → no_show + 매너 점수 차감(예시값, G11)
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

  -- 4) 장소 요청 만료: 처리 중 요청은 희망 시작 3시간 전, 미사용 승인은 승인 시간대 종료 후
  WITH expired AS (
    UPDATE venue_requests SET status = 'expired', updated_at = NOW()
     WHERE (status IN ('new','contacting') AND desired_start - INTERVAL '3 hours' <= NOW())
        OR (status = 'approved' AND used_slot_id IS NULL AND approved_end <= NOW())
    RETURNING id, user_id
  )
  INSERT INTO notifications (user_id, type, payload)
  SELECT e.user_id, 'venue_request_expired', jsonb_build_object('request_id', e.id)
    FROM expired e;

  -- 5) 리마인더(I-7): 확정(confirmed/full) 모임의 참여 중(joined) 참가자에게 시작 2시간 전부터 시작 전까지 한 번.
  --    2시간 전이 지난 뒤 확정되거나 합류해도 시작 전이면 보낸다. 같은 모임·같은 사람에게 두 번 보내지 않는다
  --    (notifications_reminder_once). 위 1)에서 취소된 모임은 빠진다. 이미 보낸 리마인더는 취소·나가기 뒤에도 그대로 둔다.
  INSERT INTO notifications (user_id, type, payload)
  SELECT p.user_id, 'reminder', jsonb_build_object('slot_id', s.id)
    FROM slots s
    JOIN participants p ON p.slot_id = s.id AND p.status = 'joined'
   WHERE s.status IN ('confirmed','full')
     AND s.start_time > NOW()
     AND s.start_time <= NOW() + reminder_lead()
  ON CONFLICT (user_id, (payload->>'slot_id')) WHERE type = 'reminder' DO NOTHING;
END $$;
