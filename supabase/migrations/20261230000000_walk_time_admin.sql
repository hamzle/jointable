-- 숙소→장소 도보 시간 입력 (JT-808, D-7)
-- D-7: 앱은 도보 시간을 계산하지 않는다. 운영자가 지도 앱의 도보 경로 시간을 재서 숙소 단위 CSV로 올리고,
-- 올린 파일 내용이 그 숙소의 도보 시간 전부가 된다(파일에 없는 장소는 지운다). 값은 1~60분.
-- 쓰기는 service role 전용 RPC로만 한다. 운영자 권한·2단계 인증은 앱 서버가 먼저 확인하고 여기서도 다시 본다.

-- 1~60분. 기존 행(개발용 시드 최대 22분)은 범위 안이다
ALTER TABLE venue_walk_times
  ADD CONSTRAINT venue_walk_times_minutes_range CHECK (walk_minutes BETWEEN 1 AND 60);

-- 한 숙소의 도보 시간을 p_rows로 바꾼다. p_rows = [{ "venue_id": uuid, "minutes": 1~60 }, ...] (최대 500개, 빈 배열이면 모두 지움)
-- 반환: { ok: true, added, updated, removed, unchanged, total }
--       { ok: false, code: NOT_OPERATOR | HOTEL_NOT_FOUND | INVALID_INPUT | VENUE_NOT_FOUND }
CREATE OR REPLACE FUNCTION admin_replace_walk_times(p_hotel_id UUID, p_operator UUID, p_rows JSONB) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_added     INT;
  v_updated   INT;
  v_removed   INT;
  v_unchanged INT;
  v_total     INT;
BEGIN
  IF p_operator IS NULL
     OR NOT EXISTS (SELECT 1 FROM operators WHERE user_id = p_operator AND revoked_at IS NULL) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_OPERATOR');
  END IF;
  -- 같은 숙소를 두 운영자가 동시에 바꾸면 차례로 처리한다
  PERFORM 1 FROM hotels WHERE id = p_hotel_id FOR UPDATE;
  IF p_hotel_id IS NULL OR NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'HOTEL_NOT_FOUND');
  END IF;

  IF p_rows IS NULL OR jsonb_typeof(p_rows) <> 'array' OR jsonb_array_length(p_rows) > 500 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT');
  END IF;
  -- 각 항목: 객체, venue_id는 uuid 문자열, minutes는 1~60 정수
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_rows) e
     WHERE jsonb_typeof(e) <> 'object'
        OR jsonb_typeof(e->'venue_id') IS DISTINCT FROM 'string'
        OR (e->>'venue_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        OR jsonb_typeof(e->'minutes') IS DISTINCT FROM 'number'
        OR (e->>'minutes') !~ '^[0-9]+$'
        OR (e->>'minutes')::NUMERIC NOT BETWEEN 1 AND 60
  ) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT');
  END IF;

  CREATE TEMP TABLE IF NOT EXISTS pg_temp.walk_input (venue_id UUID, minutes INT) ON COMMIT DROP;
  TRUNCATE pg_temp.walk_input;
  INSERT INTO pg_temp.walk_input
  SELECT (e->>'venue_id')::UUID, (e->>'minutes')::INT FROM jsonb_array_elements(p_rows) e;

  -- 같은 장소 두 번
  IF (SELECT COUNT(*) <> COUNT(DISTINCT venue_id) FROM pg_temp.walk_input) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT');
  END IF;
  IF EXISTS (SELECT 1 FROM pg_temp.walk_input i WHERE NOT EXISTS (SELECT 1 FROM venues v WHERE v.id = i.venue_id)) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'VENUE_NOT_FOUND');
  END IF;

  SELECT COUNT(*) FILTER (WHERE w.venue_id IS NULL),
         COUNT(*) FILTER (WHERE w.venue_id IS NOT NULL AND w.walk_minutes <> i.minutes),
         COUNT(*) FILTER (WHERE w.venue_id IS NOT NULL AND w.walk_minutes = i.minutes),
         COUNT(*)
    INTO v_added, v_updated, v_unchanged, v_total
    FROM pg_temp.walk_input i
    LEFT JOIN venue_walk_times w ON w.hotel_id = p_hotel_id AND w.venue_id = i.venue_id;

  DELETE FROM venue_walk_times w
   WHERE w.hotel_id = p_hotel_id
     AND NOT EXISTS (SELECT 1 FROM pg_temp.walk_input i WHERE i.venue_id = w.venue_id);
  GET DIAGNOSTICS v_removed = ROW_COUNT;

  INSERT INTO venue_walk_times (hotel_id, venue_id, walk_minutes)
  SELECT p_hotel_id, venue_id, minutes FROM pg_temp.walk_input
  ON CONFLICT (hotel_id, venue_id) DO UPDATE SET walk_minutes = EXCLUDED.walk_minutes
   WHERE venue_walk_times.walk_minutes IS DISTINCT FROM EXCLUDED.walk_minutes;

  RETURN jsonb_build_object('ok', true, 'added', v_added, 'updated', v_updated, 'removed', v_removed,
                            'unchanged', v_unchanged, 'total', v_total);
END $$;
REVOKE ALL ON FUNCTION admin_replace_walk_times(UUID, UUID, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION admin_replace_walk_times(UUID, UUID, JSONB) TO service_role;
