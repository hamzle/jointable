-- JT-803: 사용자 정지·해제 (운영자)
-- 1) users.is_suspended(기존 칸)는 플래그만 둔다. 사용자는 자기 users 행을 읽을 수 있으므로 사유·이력은 별도 표
--    user_suspensions에 둔다(클라이언트 접근 전면 차단, service role은 읽기만, 쓰기는 아래 RPC만).
-- 2) 정지·해제는 service role 전용 RPC admin_set_user_suspension으로만 한다.
--    정지하면 시작 전 모임에서 그 사용자를 뺀다(leave_slot과 같은 승계·취소 규칙, 늦은 취소 패널티 없음).
--    해제는 플래그만 되돌린다(빠진 모임은 복구하지 않는다).
-- 정지된 사용자의 개설·합류·장소 요청은 기존 create_slot·join_slot·request_venue_slot이 PROFILE_INCOMPLETE로 막는다(01 2.5).

CREATE TABLE user_suspensions (
  id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id          UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  action           TEXT NOT NULL CHECK (action IN ('suspend', 'unsuspend')),
  -- 운영자 행이 지워져도 이력은 남긴다(admin_audit_log와 같은 이유로 FK 없음)
  operator_id      UUID NOT NULL,
  note             TEXT NOT NULL CHECK (char_length(note) BETWEEN 1 AND 500),
  report_id        UUID REFERENCES reports(id) ON DELETE SET NULL,
  left_tables      INT NOT NULL DEFAULT 0 CHECK (left_tables >= 0),
  cancelled_tables INT NOT NULL DEFAULT 0 CHECK (cancelled_tables >= 0),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX user_suspensions_user_idx ON user_suspensions (user_id, created_at DESC);
CREATE INDEX users_suspended_idx ON users (id) WHERE is_suspended;

ALTER TABLE user_suspensions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON user_suspensions FROM PUBLIC, anon, authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON user_suspensions FROM service_role;
GRANT SELECT ON user_suspensions TO service_role;

-- 정지·해제. 운영자 권한·2단계 인증은 앱 서버가 확인하고, 여기서도 활성 운영자인지 다시 본다(G15 보강).
-- p_note: 사유(필수, 앞뒤 공백 제거 후 1~500자). 운영자만 본다.
-- p_report_id: 관련 신고(선택). 그 신고의 대상이 p_user_id여야 한다.
-- 정지 시 정리 대상: 그 사용자의 joined 참가 중 모임이 open/confirmed/full이고 아직 시작하지 않은 것.
--   게스트면 자리만 비운다. 호스트면 가장 먼저 합류한 joined 게스트에게 승계(host_promoted 알림),
--   없으면 모임을 취소한다(leave_slot과 같다. G21 한계도 같다).
-- 반환: { ok: true, suspended, left_tables, cancelled_tables }
--       { ok: false, code: NOT_OPERATOR | INVALID_INPUT | CANNOT_SUSPEND_SELF | USER_NOT_FOUND | ALREADY_SUSPENDED | NOT_SUSPENDED }
CREATE OR REPLACE FUNCTION admin_set_user_suspension(
  p_user_id UUID, p_operator UUID, p_suspend BOOLEAN, p_note TEXT, p_report_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_note      TEXT := NULLIF(btrim(p_note), '');
  v_suspended BOOLEAN;
  v_part      RECORD;
  v_next      participants%ROWTYPE;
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
  END IF;

  INSERT INTO user_suspensions (user_id, action, operator_id, note, report_id, left_tables, cancelled_tables)
  VALUES (p_user_id, CASE WHEN p_suspend THEN 'suspend' ELSE 'unsuspend' END, p_operator, v_note, p_report_id, v_left, v_cancelled);

  RETURN jsonb_build_object('ok', true, 'suspended', p_suspend, 'left_tables', v_left, 'cancelled_tables', v_cancelled);
END $$;

REVOKE ALL ON FUNCTION admin_set_user_suspension(UUID, UUID, BOOLEAN, TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION admin_set_user_suspension(UUID, UUID, BOOLEAN, TEXT, UUID) TO service_role;
