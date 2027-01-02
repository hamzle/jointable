-- G11 결정(D-20): 매너 점수 값은 지금까지의 예시값을 파일럿 값으로 확정한다. 파일럿 데이터를 보고 조정한다.
--   늦은 취소 −0.5(late_cancel_penalty), 노쇼 −1.0(no_show_penalty), 리뷰 별점 5/4/3/2/1 → +0.2/+0.1/0/−0.2/−0.5(review_manner_delta).
-- 매너 점수는 아직 화면에 보이지 않고 아무것도 막지 않는다(기록용, 시작값 36.5, 0~99.9).
-- 이 파일은 slot_maintenance에 박혀 있던 노쇼 값 1.0을 no_show_penalty()로 옮기고, 함수 설명의 "예시값"을 고친다. 동작은 바뀌지 않는다.

-- 노쇼 매너 점수 차감값(G11, D-20). slot_maintenance가 쓴다
CREATE OR REPLACE FUNCTION no_show_penalty() RETURNS NUMERIC
LANGUAGE sql IMMUTABLE AS $$ SELECT 1.0::NUMERIC $$;
REVOKE ALL ON FUNCTION no_show_penalty() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION no_show_penalty() TO service_role;

COMMENT ON FUNCTION late_cancel_penalty() IS '늦은 취소 매너 점수 차감값(G11, D-20 확정)';
COMMENT ON FUNCTION no_show_penalty() IS '노쇼 매너 점수 차감값(G11, D-20 확정)';
COMMENT ON FUNCTION review_manner_delta(INT) IS '리뷰 별점별 매너 점수 가감값(G11, D-20 확정)';

-- 20270106000000_leave_swap_rules.sql의 정의에서 2) 노쇼 차감만 no_show_penalty()로 바꿨다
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

  -- 2) 종료 후에도 체크인하지 않은 참가자 → no_show + 매너 점수 차감(no_show_penalty, G11)
  WITH ns AS (
    UPDATE participants p SET status = 'no_show'
      FROM slots s
     WHERE p.slot_id = s.id AND s.status IN ('confirmed','full')
       AND s.end_time < NOW() AND p.status = 'joined'
    RETURNING p.user_id
  )
  UPDATE users u SET manner_score = GREATEST(u.manner_score - no_show_penalty(), 0)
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
