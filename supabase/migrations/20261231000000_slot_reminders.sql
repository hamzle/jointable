-- 모임 리마인더 (I-7)
-- 04 S7의 reminder 알림("곧 시작해요")을 만드는 서버 경로. 5분 주기 slot_maintenance()의 마지막 단계로 넣는다.
-- 결정(사용자 확인): 확정 모임의 참여 중 참가자(호스트 포함)에게 시작 2시간 전, 늦게 확정·합류해도 시작 전이면 한 번.
-- 인앱 + 이메일(email_notification_types). 체크인 오픈 알림은 만들지 않고 리마인더 문구에 체크인 안내를 넣는다.
-- 보낸 리마인더는 모임이 취소되거나 나가도 지우지 않는다(취소 알림이 따로 간다).

-- 리마인더를 보내기 시작하는 시점(시작 몇 시간 전). 내부용
CREATE OR REPLACE FUNCTION reminder_lead() RETURNS INTERVAL
LANGUAGE sql IMMUTABLE AS $$ SELECT INTERVAL '2 hours' $$;
REVOKE ALL ON FUNCTION reminder_lead() FROM PUBLIC, anon, authenticated;

-- 같은 모임·같은 사람에게 리마인더는 한 번만
CREATE UNIQUE INDEX notifications_reminder_once ON notifications (user_id, (payload->>'slot_id')) WHERE type = 'reminder';

-- 정기 작업(5분 주기): 자동 취소 → 노쇼 → 완료 → 요청 만료 → 리마인더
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
REVOKE ALL ON FUNCTION slot_maintenance() FROM PUBLIC, anon, authenticated;

-- 리마인더도 이메일로 보낸다
CREATE OR REPLACE FUNCTION email_notification_types() RETURNS TEXT[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT ARRAY['slot_confirmed','slot_auto_cancelled','slot_cancelled','host_promoted','reminder',
               'venue_request_approved','venue_request_rejected','venue_request_expired',
               'social_verification_approved','social_verification_rejected']
$$;
REVOKE ALL ON FUNCTION email_notification_types() FROM PUBLIC, anon, authenticated;
