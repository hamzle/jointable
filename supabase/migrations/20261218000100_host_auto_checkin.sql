-- JT-404b: host_code 모임에서 호스트가 체크인 코드를 받으면 호스트 본인도 체크인한다.
-- 호스트는 현장에서 코드를 보여 주는 사람이므로 따로 입력하지 않는다(코드는 위치가 아니라 "호스트에게 받았다"만 증명하므로
-- 직접 입력과 증명 효과가 같다). 방문 인증 부풀리기는 BR-22(체크인 인원이 min 이상)가 그대로 막는다.
-- 호스트 체크인이 안 되는 경우(확정 전, 이미 체크인 등)에도 코드 발급은 그대로 성공한다.
-- 검사 순서와 코드 형식·유효 시간(10분)은 v2.2와 같다.
CREATE OR REPLACE FUNCTION issue_checkin_code(p_slot_id UUID) RETURNS JSONB   -- 호스트 전용
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_slot slots%ROWTYPE;
  v_code TEXT := lpad((floor(random() * 1000000))::int::text, 6, '0');
BEGIN
  SELECT * INTO v_slot FROM slots WHERE id = p_slot_id;
  IF NOT FOUND OR v_slot.host_id IS DISTINCT FROM auth.uid() THEN
    RETURN jsonb_build_object('ok',false,'code','HOST_ONLY');
  END IF;
  IF v_slot.checkin_method <> 'host_code' THEN
    RETURN jsonb_build_object('ok',false,'code','CHECKIN_METHOD_MISMATCH');
  END IF;
  IF NOW() < v_slot.start_time - INTERVAL '30 minutes' OR NOW() > v_slot.end_time THEN
    RETURN jsonb_build_object('ok',false,'code','OUT_OF_WINDOW');
  END IF;
  INSERT INTO slot_checkin_codes (slot_id, code, expires_at)
  VALUES (p_slot_id, v_code, NOW() + INTERVAL '10 minutes')
  ON CONFLICT (slot_id) DO UPDATE SET code = EXCLUDED.code, expires_at = EXCLUDED.expires_at;

  -- 호스트 자동 체크인: 결과(확정 전·이미 체크인 등)는 무시한다. 확정·창·참가 상태 검사와
  -- 방문 인증(BR-22)·혜택 발급은 perform_check_in이 슬롯 행을 잠근 채 처리한다.
  PERFORM perform_check_in(auth.uid(), p_slot_id);

  RETURN jsonb_build_object(
    'ok', true,
    'code', v_code,
    'host_checked_in', EXISTS (SELECT 1 FROM participants
                                WHERE slot_id = p_slot_id AND user_id = auth.uid() AND status = 'checked_in')
  );
END $$;
