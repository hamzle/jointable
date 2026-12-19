-- JT-605: 이메일 알림. D-4 결정
--  - 발송: Resend(HTTP API). 앱 서버(/api/cron/email)가 보낸다. 서비스 키·발송 키는 앱 서버 환경변수
--  - 주기: pg_cron이 1분마다 request_email_dispatch()를 실행 → pg_net으로 앱 라우트를 호출(비밀값은 Vault)
--  - 수신 설정: 기본 켜짐, Me 화면 토글과 메일의 원클릭 해제로 끈다(users.email_notifications)
--  - 언어: users.locale(앱 언어. 로그인·언어 변경 때 저장), 없으면 en
CREATE EXTENSION IF NOT EXISTS pg_net;

ALTER TABLE users
  ADD COLUMN email_notifications BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN locale TEXT CHECK (locale IN ('en','ko','ja','zh'));
GRANT UPDATE (email_notifications, locale) ON users TO authenticated;

-- 이메일로도 보내는 알림 종류(04 S7). 리마인더·확정 해제는 인앱만
CREATE OR REPLACE FUNCTION email_notification_types() RETURNS TEXT[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT ARRAY['slot_confirmed','slot_auto_cancelled','host_promoted',
               'venue_request_approved','venue_request_rejected','venue_request_expired']
$$;
REVOKE ALL ON FUNCTION email_notification_types() FROM PUBLIC, anon, authenticated;

-- 발송 상태: none(이메일 대상 아님) → pending → sending → sent / skipped(끔·주소 없음·오래됨) / failed(3회 실패)
ALTER TABLE notifications
  ADD COLUMN email_state TEXT NOT NULL DEFAULT 'none'
    CHECK (email_state IN ('none','pending','sending','sent','skipped','failed')),
  ADD COLUMN email_attempts INT NOT NULL DEFAULT 0,
  ADD COLUMN email_claimed_at TIMESTAMPTZ,
  ADD COLUMN emailed_at TIMESTAMPTZ;
-- 기존 알림은 'none'으로 남는다(배포 직후 지난 알림을 한꺼번에 보내지 않는다)
CREATE INDEX idx_notifications_email_pending ON notifications (created_at)
  WHERE email_state IN ('pending','sending');

CREATE OR REPLACE FUNCTION notifications_set_email_state() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.email_state := CASE WHEN NEW.type = ANY(email_notification_types()) THEN 'pending' ELSE 'none' END;
  NEW.email_attempts := 0;
  NEW.email_claimed_at := NULL;
  NEW.emailed_at := NULL;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION notifications_set_email_state() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER notifications_email_state BEFORE INSERT ON notifications
  FOR EACH ROW EXECUTE FUNCTION notifications_set_email_state();

-- 보낼 알림을 가져간다(서버 전용). 받을 수 없는 사람과 하루 지난 알림은 skipped로 닫는다.
-- 10분 넘게 sending인 행(발송 중 중단)은 다시 가져간다. 3번째 시도까지.
CREATE OR REPLACE FUNCTION claim_email_notifications(p_limit INT DEFAULT 50)
RETURNS TABLE (out_id UUID, out_user_id UUID, out_type TEXT, out_payload JSONB, out_email TEXT, out_locale TEXT,
               out_created_at TIMESTAMPTZ)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  -- 세 번째 시도 중 멈춘 행은 실패로 닫는다
  UPDATE notifications SET email_state = 'failed', email_claimed_at = NULL
   WHERE email_state = 'sending' AND email_attempts >= 3 AND email_claimed_at < NOW() - INTERVAL '10 minutes';

  UPDATE notifications n SET email_state = 'skipped'
    FROM users u
    LEFT JOIN auth.users au ON au.id = u.id
   WHERE n.user_id = u.id
     AND n.email_state = 'pending'
     AND (NOT u.email_notifications
          OR NULLIF(COALESCE(au.email::TEXT, u.email), '') IS NULL
          OR n.created_at < NOW() - INTERVAL '1 day');

  RETURN QUERY
  WITH picked AS (
    SELECT n.id FROM notifications n
     WHERE (n.email_state = 'pending'
            OR (n.email_state = 'sending' AND n.email_claimed_at < NOW() - INTERVAL '10 minutes'))
       AND n.email_attempts < 3
     ORDER BY n.created_at
     LIMIT GREATEST(LEAST(p_limit, 100), 1)
     FOR UPDATE SKIP LOCKED
  ), claimed AS (
    UPDATE notifications n
       SET email_state = 'sending', email_attempts = n.email_attempts + 1, email_claimed_at = NOW()
      FROM picked WHERE n.id = picked.id
    RETURNING n.id, n.user_id, n.type, n.payload, n.created_at
  )
  SELECT c.id, c.user_id, c.type, c.payload, COALESCE(au.email::TEXT, u.email), COALESCE(u.locale, 'en'), c.created_at
    FROM claimed c
    JOIN users u ON u.id = c.user_id
    LEFT JOIN auth.users au ON au.id = c.user_id
   ORDER BY c.created_at;
END $$;
REVOKE ALL ON FUNCTION claim_email_notifications(INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION claim_email_notifications(INT) TO service_role;

-- 발송 결과(서버 전용). 실패는 3회째에 failed, 그 전에는 다음 실행에서 다시 보낸다
CREATE OR REPLACE FUNCTION finish_email_notification(p_id UUID, p_sent BOOLEAN) RETURNS VOID
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE notifications
     SET email_state = CASE WHEN p_sent THEN 'sent' WHEN email_attempts >= 3 THEN 'failed' ELSE 'pending' END,
         emailed_at = CASE WHEN p_sent THEN NOW() ELSE emailed_at END,
         email_claimed_at = NULL
   WHERE id = p_id AND email_state = 'sending';
$$;
REVOKE ALL ON FUNCTION finish_email_notification(UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION finish_email_notification(UUID, BOOLEAN) TO service_role;

-- 원클릭 해제(서버 전용, 서명 확인 후 호출)
CREATE OR REPLACE FUNCTION disable_email_notifications(p_user_id UUID) RETURNS VOID
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE users SET email_notifications = FALSE WHERE id = p_user_id;
$$;
REVOKE ALL ON FUNCTION disable_email_notifications(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION disable_email_notifications(UUID) TO service_role;

-- pg_cron이 1분마다 부른다. 보낼 것이 있을 때만 앱 라우트를 호출한다.
-- Vault 비밀값: email_dispatch_url(https://<앱>/api/cron/email), email_cron_secret(EMAIL_CRON_SECRET과 같은 값)
-- 없으면 아무것도 하지 않는다(로컬·미설정 환경). 실행: SELECT cron.schedule('jt-email-dispatch', '* * * * *', 'SELECT request_email_dispatch();');
CREATE OR REPLACE FUNCTION request_email_dispatch() RETURNS BIGINT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_url    TEXT;
  v_secret TEXT;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM notifications
                  WHERE email_state = 'pending'
                     OR (email_state = 'sending' AND email_claimed_at < NOW() - INTERVAL '10 minutes')) THEN
    RETURN NULL;
  END IF;
  SELECT decrypted_secret INTO v_url FROM vault.decrypted_secrets WHERE name = 'email_dispatch_url';
  SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'email_cron_secret';
  IF v_url IS NULL OR v_secret IS NULL THEN RETURN NULL; END IF;
  RETURN net.http_post(
    url := v_url,
    body := '{}'::JSONB,
    headers := jsonb_build_object('Authorization', 'Bearer ' || v_secret, 'Content-Type', 'application/json'),
    timeout_milliseconds := 30000
  );
END $$;
REVOKE ALL ON FUNCTION request_email_dispatch() FROM PUBLIC, anon, authenticated;
