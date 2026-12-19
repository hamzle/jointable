-- =====================================================================
-- JT-406: slots.checked_in_count (체크인 성공 화면의 "N of M checked in" 실시간 표시)
-- participants는 RLS상 타인 행이 보이지 않아 구독할 수 없다. 체크인 인원을 slots에 두어
-- 이미 쓰는 slots Realtime 구독으로 갱신한다(joined_count와 같은 방식, 표시용).
-- 값은 participants 상태가 checked_in으로 바뀌거나 checked_in에서 벗어날 때 트리거가 다시 센다.
-- =====================================================================

ALTER TABLE slots ADD COLUMN checked_in_count INT NOT NULL DEFAULT 0;   -- checked_in 수 (Realtime 표시용, 서버가 갱신)

UPDATE slots s
   SET checked_in_count = c.n
  FROM (SELECT slot_id, COUNT(*)::INT AS n FROM participants WHERE status = 'checked_in' GROUP BY slot_id) c
 WHERE s.id = c.slot_id;

CREATE OR REPLACE FUNCTION participants_sync_checked_in_count() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE slots
     SET checked_in_count = (SELECT COUNT(*) FROM participants
                              WHERE slot_id = NEW.slot_id AND status = 'checked_in')
   WHERE id = NEW.slot_id;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION participants_sync_checked_in_count() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER participants_checked_in_count
  AFTER UPDATE OF status ON participants
  FOR EACH ROW
  WHEN (OLD.status IS DISTINCT FROM NEW.status AND 'checked_in' IN (OLD.status, NEW.status))
  EXECUTE FUNCTION participants_sync_checked_in_count();

CREATE TRIGGER participants_checked_in_count_insert
  AFTER INSERT ON participants
  FOR EACH ROW
  WHEN (NEW.status = 'checked_in')
  EXECUTE FUNCTION participants_sync_checked_in_count();
