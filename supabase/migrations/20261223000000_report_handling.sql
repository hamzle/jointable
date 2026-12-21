-- JT-802: 신고 큐 처리 (운영자)
-- 1) reports에 처리 칸(handled_by, handled_at, resolution_note)을 더한다. 메모는 운영자 화면에서만 보인다:
--    신고자는 본인 신고를 읽을 수 있으므로(reports_select_own) 칸 단위로 SELECT를 좁혀 처리 칸을 뺀다.
-- 2) 상태 변경은 service role 전용 RPC admin_set_report_status로만 한다.
--    new → reviewing/resolved/dismissed, reviewing → resolved/dismissed, resolved/dismissed → reviewing(다시 열기)

ALTER TABLE reports
  ADD COLUMN handled_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN handled_at      TIMESTAMPTZ,
  ADD COLUMN resolution_note TEXT CHECK (resolution_note IS NULL OR char_length(resolution_note) BETWEEN 1 AND 500);

CREATE INDEX reports_status_created_idx ON reports (status, created_at);
CREATE INDEX reports_target_user_idx ON reports (target_user_id) WHERE target_user_id IS NOT NULL;
CREATE INDEX reports_reporter_idx ON reports (reporter_id);

-- 신고자가 읽을 수 있는 칸: 처리 칸은 뺀다(운영자 메모 비공개)
REVOKE SELECT ON reports FROM anon, authenticated;
GRANT SELECT (id, reporter_id, target_user_id, slot_id, reason, detail, status, created_at) ON reports TO authenticated;

-- 신고 상태를 바꾼다. 운영자 권한·2단계 인증은 앱 서버가 확인하고, 여기서도 활성 운영자인지 다시 본다(G15 보강).
-- p_expected: 화면에서 본 현재 상태. 그사이 다른 운영자가 바꿨으면 REPORT_STALE(덮어쓰지 않는다).
-- p_note: NULL이면 기존 메모 유지, 빈 문자열(공백만)이면 지운다, 아니면 바꾼다(앞뒤 공백 제거, 500자 이하).
-- 반환: { ok: true, status } / { ok: false, code: NOT_OPERATOR | INVALID_INPUT | REPORT_NOT_FOUND | REPORT_STALE | INVALID_TRANSITION }
CREATE OR REPLACE FUNCTION admin_set_report_status(
  p_report_id UUID, p_operator UUID, p_expected TEXT, p_status TEXT, p_note TEXT DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_current TEXT;
  v_note    TEXT := NULLIF(btrim(p_note), '');
BEGIN
  IF p_operator IS NULL
     OR NOT EXISTS (SELECT 1 FROM operators WHERE user_id = p_operator AND revoked_at IS NULL) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_OPERATOR');
  END IF;
  IF p_report_id IS NULL
     OR p_expected IS NULL OR p_expected NOT IN ('new', 'reviewing', 'resolved', 'dismissed')
     OR p_status IS NULL OR p_status NOT IN ('reviewing', 'resolved', 'dismissed')
     OR char_length(v_note) > 500 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT');
  END IF;

  SELECT status INTO v_current FROM reports WHERE id = p_report_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'REPORT_NOT_FOUND');
  END IF;
  IF v_current <> p_expected THEN
    RETURN jsonb_build_object('ok', false, 'code', 'REPORT_STALE', 'status', v_current);
  END IF;
  IF NOT (
       (v_current = 'new' AND p_status IN ('reviewing', 'resolved', 'dismissed'))
    OR (v_current = 'reviewing' AND p_status IN ('resolved', 'dismissed'))
    OR (v_current IN ('resolved', 'dismissed') AND p_status = 'reviewing')
  ) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_TRANSITION');
  END IF;

  UPDATE reports
     SET status          = p_status,
         handled_by      = p_operator,
         handled_at      = NOW(),
         resolution_note = CASE WHEN p_note IS NULL THEN resolution_note ELSE v_note END
   WHERE id = p_report_id;

  RETURN jsonb_build_object('ok', true, 'status', p_status);
END $$;

REVOKE ALL ON FUNCTION admin_set_report_status(UUID, UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION admin_set_report_status(UUID, UUID, TEXT, TEXT, TEXT) TO service_role;
