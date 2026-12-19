-- =====================================================================
-- JT-602: 신고(reports) 클라이언트 쓰기 범위 좁히기
-- 기존: authenticated에 reports 모든 칸 INSERT 허용 → status를 'resolved'로 넣을 수 있었다.
-- 변경: 사용자가 채우는 칸만 INSERT 허용(status는 항상 기본값 'new', id·created_at도 기본값).
--       detail은 500자 이하(venue_requests.note와 같은 한도).
-- RLS(reports_insert_own: reporter_id = auth.uid())는 그대로다.
-- =====================================================================

REVOKE INSERT ON reports FROM authenticated;
GRANT INSERT (reporter_id, target_user_id, slot_id, reason, detail) ON reports TO authenticated;

-- 기존 행은 검사하지 않고(NOT VALID) 새 행부터 적용한다
ALTER TABLE reports
  ADD CONSTRAINT reports_detail_length CHECK (detail IS NULL OR char_length(detail) <= 500) NOT VALID;
