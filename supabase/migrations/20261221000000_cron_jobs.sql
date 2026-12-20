-- JT-901 크론 등록과 실패 감시
--  1. pg_cron 확장
--  2. 등록: jt-slot-maintenance(5분), jt-email-dispatch(1분), jt-cron-history-purge(매일, 실행 기록 7일 보관)
--  3. 감시: cron_monitors(잡별 허용 지연) + cron_health()(서버 전용). 앱의 GET /api/health/cron이 읽어
--     외부 업타임 모니터에 200/503으로 알린다.
-- cron.schedule은 같은 이름이면 갱신하므로 다시 적용해도 잡이 늘지 않는다.

CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;

-- ---------------------------------------------------------------------
-- 1. 등록
-- ---------------------------------------------------------------------
SELECT cron.schedule('jt-slot-maintenance', '*/5 * * * *', 'SELECT public.slot_maintenance();');
-- Vault 값(email_dispatch_url, email_cron_secret)이 없으면 아무것도 하지 않는다(02 3.8 운영 설정)
SELECT cron.schedule('jt-email-dispatch', '* * * * *', 'SELECT public.request_email_dispatch();');
-- pg_cron은 실행 기록을 지우지 않는다. 감시에 필요한 기간만 남긴다.
SELECT cron.schedule('jt-cron-history-purge', '17 3 * * *',
  $$DELETE FROM cron.job_run_details WHERE end_time < NOW() - INTERVAL '7 days'$$);

-- ---------------------------------------------------------------------
-- 2. 감시 대상과 허용 지연(운영 값). 마지막 성공이 max_lag보다 오래되면 비정상이다.
-- ---------------------------------------------------------------------
CREATE TABLE cron_monitors (
  job_name TEXT PRIMARY KEY,
  max_lag  INTERVAL NOT NULL CHECK (max_lag > INTERVAL '0')
);
ALTER TABLE cron_monitors ENABLE ROW LEVEL SECURITY;  -- 정책 없음: 클라이언트 접근 차단
REVOKE ALL ON cron_monitors FROM anon, authenticated;

-- 5분 주기는 3회, 1분 주기는 5회를 놓치면 알린다
INSERT INTO cron_monitors (job_name, max_lag) VALUES
  ('jt-slot-maintenance', INTERVAL '15 minutes'),
  ('jt-email-dispatch',   INTERVAL '5 minutes');

-- ---------------------------------------------------------------------
-- 3. cron_health(): 감시 대상별 상태(서버 전용)
--   healthy = 잡이 등록·활성 AND 마지막 성공이 max_lag 안 AND 가장 최근 실행이 실패가 아님
--   실행 기록이 아직 없으면(배포 직후) 비정상으로 본다.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION cron_health()
RETURNS TABLE (job_name TEXT, active BOOLEAN, last_status TEXT, last_run_at TIMESTAMPTZ,
               last_success_at TIMESTAMPTZ, healthy BOOLEAN)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT m.job_name,
         COALESCE(j.active, FALSE),
         latest.status,
         latest.start_time,
         ok.end_time,
         COALESCE(j.active, FALSE)
           AND ok.end_time IS NOT NULL AND ok.end_time >= NOW() - m.max_lag
           AND COALESCE(latest.status, '') <> 'failed'
    FROM cron_monitors m
    LEFT JOIN cron.job j ON j.jobname = m.job_name
    LEFT JOIN LATERAL (
      SELECT d.status, d.start_time FROM cron.job_run_details d
       WHERE d.jobid = j.jobid ORDER BY d.start_time DESC NULLS LAST LIMIT 1
    ) latest ON TRUE
    LEFT JOIN LATERAL (
      SELECT MAX(d.end_time) AS end_time FROM cron.job_run_details d
       WHERE d.jobid = j.jobid AND d.status = 'succeeded'
    ) ok ON TRUE
   ORDER BY m.job_name;
$$;
REVOKE ALL ON FUNCTION cron_health() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION cron_health() TO service_role;
