-- JT-403: 서버 rate limit 저장소 (06-backlog D-16 → Postgres 테이블로 결정)
-- 앱 서버(service role)가 무차별 대입 가능 경로(QR 체크인, 체크인 코드, 직원 PIN)에서 시도 횟수를 센다(01 G10).
-- 고정 창(fixed window) 방식: 키마다 창 시작 시각과 횟수를 두고, 창이 지나면 1부터 다시 센다.
-- 키에는 개인정보를 넣지 않는다(예: 'checkin:qr:<user_id>:<slot_id>').

CREATE TABLE rate_limits (
  key          TEXT PRIMARY KEY CHECK (char_length(key) BETWEEN 1 AND 200),
  window_start TIMESTAMPTZ NOT NULL,
  hits         INT NOT NULL CHECK (hits >= 1)
);
CREATE INDEX rate_limits_window_start_idx ON rate_limits (window_start);

-- 기본 거부: 클라이언트는 읽기·쓰기 모두 불가. service role도 함수로만 쓴다.
ALTER TABLE rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON rate_limits FROM PUBLIC, anon, authenticated;

-- 한 번의 시도를 기록하고 허용 여부를 돌려준다.
-- 반환: { ok: true, allowed: boolean, retry_after_seconds: int } / { ok: false, code: 'INVALID_INPUT' }
CREATE OR REPLACE FUNCTION hit_rate_limit(p_key TEXT, p_max INT, p_window_seconds INT) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_window INTERVAL;
  v_start  TIMESTAMPTZ;
  v_hits   INT;
BEGIN
  IF p_key IS NULL OR char_length(p_key) NOT BETWEEN 1 AND 200
     OR p_max IS NULL OR p_max < 1
     OR p_window_seconds IS NULL OR p_window_seconds NOT BETWEEN 1 AND 86400 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT');
  END IF;
  v_window := make_interval(secs => p_window_seconds);

  -- 같은 키의 동시 요청은 행 잠금으로 직렬화된다(ON CONFLICT DO UPDATE).
  INSERT INTO rate_limits AS r (key, window_start, hits) VALUES (p_key, NOW(), 1)
  ON CONFLICT (key) DO UPDATE SET
    window_start = CASE WHEN r.window_start <= NOW() - v_window THEN NOW() ELSE r.window_start END,
    hits         = CASE WHEN r.window_start <= NOW() - v_window THEN 1 ELSE r.hits + 1 END
  RETURNING window_start, hits INTO v_start, v_hits;

  -- 오래된 키 정리: 하루 지난 창은 의미가 없다. 호출 100번에 한 번꼴로만 지운다.
  IF random() < 0.01 THEN
    DELETE FROM rate_limits WHERE window_start < NOW() - INTERVAL '1 day';
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'allowed', v_hits <= p_max,
    'retry_after_seconds',
      CASE WHEN v_hits <= p_max THEN 0
           ELSE GREATEST(1, CEIL(EXTRACT(EPOCH FROM (v_start + v_window - NOW()))))::INT END
  );
END $$;

REVOKE ALL ON FUNCTION hit_rate_limit(TEXT, INT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION hit_rate_limit(TEXT, INT, INT) TO service_role;
