-- JT-804: 모임 강제 취소 (운영자, 01 S9·G18)
-- 1) 취소 기록 표 slot_cancellations: 사유 코드·메모(운영자만), 관련 신고, 정리한 인원. 클라이언트 접근 전면 차단,
--    service role은 읽기만, 쓰기는 아래 RPC만.
-- 2) 새 알림 slot_cancelled(인앱 + 이메일). 참가자에게는 사유 없이 일반 문구만 보인다.
-- 3) admin_cancel_slot: 종료 전 모임(open/confirmed/full)을 취소한다. joined 참가는 cancelled(시간대 점유 해제, 불변식 5),
--    checked_in 참가는 그대로 둔다(방문 기록·혜택 유지).

CREATE TABLE slot_cancellations (
  id                     BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  slot_id                UUID NOT NULL UNIQUE REFERENCES slots(id) ON DELETE CASCADE,
  -- 운영자 행이 지워져도 기록은 남긴다(admin_audit_log와 같은 이유로 FK 없음)
  operator_id            UUID NOT NULL,
  reason                 TEXT NOT NULL CHECK (reason IN ('venue_unavailable', 'safety', 'host_request', 'other')),
  note                   TEXT NOT NULL CHECK (char_length(note) BETWEEN 1 AND 500),
  report_id              UUID REFERENCES reports(id) ON DELETE SET NULL,
  previous_status        TEXT NOT NULL CHECK (previous_status IN ('open', 'confirmed', 'full')),
  cancelled_participants INT NOT NULL CHECK (cancelled_participants >= 0),
  checked_in_kept        INT NOT NULL CHECK (checked_in_kept >= 0),
  created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE slot_cancellations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON slot_cancellations FROM PUBLIC, anon, authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON slot_cancellations FROM service_role;
GRANT SELECT ON slot_cancellations TO service_role;

-- 이메일로도 보내는 알림 종류에 slot_cancelled를 더한다(20261219000400의 목록 + slot_cancelled)
CREATE OR REPLACE FUNCTION email_notification_types() RETURNS TEXT[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT ARRAY['slot_confirmed','slot_auto_cancelled','slot_cancelled','host_promoted',
               'venue_request_approved','venue_request_rejected','venue_request_expired']
$$;
REVOKE ALL ON FUNCTION email_notification_types() FROM PUBLIC, anon, authenticated;

-- 강제 취소. 운영자 권한·2단계 인증은 앱 서버가 확인하고, 여기서도 활성 운영자인지 다시 본다(G15 보강).
-- p_reason: venue_unavailable | safety | host_request | other, p_note: 필수(앞뒤 공백 제거 후 1~500자).
-- p_report_id: 관련 신고(선택). 그 신고의 모임이 p_slot_id여야 한다.
-- 반환: { ok: true, cancelled_participants, checked_in_kept, notified }
--       { ok: false, code: NOT_OPERATOR | INVALID_INPUT | SLOT_NOT_FOUND | SLOT_CLOSED }
CREATE OR REPLACE FUNCTION admin_cancel_slot(
  p_slot_id UUID, p_operator UUID, p_reason TEXT, p_note TEXT, p_report_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_note      TEXT := NULLIF(btrim(p_note), '');
  v_slot      slots%ROWTYPE;
  v_cancelled INT;
  v_kept      INT;
  v_notified  INT;
BEGIN
  IF p_operator IS NULL
     OR NOT EXISTS (SELECT 1 FROM operators WHERE user_id = p_operator AND revoked_at IS NULL) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_OPERATOR');
  END IF;
  IF p_slot_id IS NULL
     OR p_reason IS NULL OR p_reason NOT IN ('venue_unavailable', 'safety', 'host_request', 'other')
     OR v_note IS NULL OR char_length(v_note) > 500 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT');
  END IF;
  IF p_report_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM reports WHERE id = p_report_id AND slot_id = p_slot_id) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT');
  END IF;

  SELECT * INTO v_slot FROM slots WHERE id = p_slot_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'SLOT_NOT_FOUND');
  END IF;
  -- 이미 끝난 모임(취소·완료, 또는 종료 시각이 지나 크론이 정리할 모임)은 취소하지 않는다
  IF v_slot.status NOT IN ('open', 'confirmed', 'full') OR v_slot.end_time <= NOW() THEN
    RETURN jsonb_build_object('ok', false, 'code', 'SLOT_CLOSED');
  END IF;

  -- 알림은 정리 전의 활성 참가자 전원(호스트·게스트, 체크인한 사람 포함)에게
  INSERT INTO notifications (user_id, type, payload)
  SELECT user_id, 'slot_cancelled', jsonb_build_object('slot_id', p_slot_id)
    FROM participants WHERE slot_id = p_slot_id AND status IN ('joined', 'checked_in');
  GET DIAGNOSTICS v_notified = ROW_COUNT;

  UPDATE participants SET status = 'cancelled', cancelled_at = NOW(), late_cancel = false
   WHERE slot_id = p_slot_id AND status = 'joined';
  GET DIAGNOSTICS v_cancelled = ROW_COUNT;
  SELECT COUNT(*) INTO v_kept FROM participants WHERE slot_id = p_slot_id AND status = 'checked_in';

  UPDATE slots SET status = 'cancelled' WHERE id = p_slot_id;

  INSERT INTO slot_cancellations (slot_id, operator_id, reason, note, report_id, previous_status, cancelled_participants, checked_in_kept)
  VALUES (p_slot_id, p_operator, p_reason, v_note, p_report_id, v_slot.status, v_cancelled, v_kept);

  RETURN jsonb_build_object('ok', true, 'cancelled_participants', v_cancelled, 'checked_in_kept', v_kept, 'notified', v_notified);
END $$;

REVOKE ALL ON FUNCTION admin_cancel_slot(UUID, UUID, TEXT, TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION admin_cancel_slot(UUID, UUID, TEXT, TEXT, UUID) TO service_role;
