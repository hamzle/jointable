-- JT-604: 리뷰(상호 평가). D-10 결정
--  - 작성 자격: 그 모임에 체크인한 참가자가 체크인한 다른 참가자(호스트 포함)를, 종료 후 7일 안에. 취소된 모임은 불가
--  - 대상마다 1회(UNIQUE). 건너뛴 사람은 기한 안에 나중에 평가할 수 있다
--  - 매너 점수: 별점 5 +0.2, 4 +0.1, 3 0, 2 −0.2, 1 −0.5 (예시값, 운영 정책으로 조정. 01 G11). 0.0~99.9로 제한
--  - 태그: 긍정 5 + 부정 3 (선택)
--  - 공개: 개별 리뷰는 작성자 본인만 읽는다. 받은 사람은 매너 점수 변화로만 안다

-- 받은 사람이 개별 리뷰와 작성자를 볼 수 있던 정책을 작성자 본인으로 좁힌다
DROP POLICY IF EXISTS reviews_select_own ON reviews;
CREATE POLICY reviews_select_reviewer ON reviews FOR SELECT USING (reviewer_id = auth.uid());

ALTER TABLE reviews
  ADD CONSTRAINT reviews_tags_allowed CHECK (
    tags <@ ARRAY['friendly','on_time','good_conversation','respectful','helpful_with_language',
                  'late','rude','unresponsive']::TEXT[]
  ) NOT VALID;

-- 리뷰 기한(종료 후). 작성(submit_review)과 목록(list_my_review_targets)이 같은 값을 쓴다
CREATE OR REPLACE FUNCTION review_window() RETURNS INTERVAL
LANGUAGE sql IMMUTABLE AS $$ SELECT INTERVAL '7 days' $$;
REVOKE ALL ON FUNCTION review_window() FROM PUBLIC, anon, authenticated;

-- 별점 → 매너 점수 가감(예시값)
CREATE OR REPLACE FUNCTION review_manner_delta(p_rating INT) RETURNS NUMERIC
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE p_rating WHEN 5 THEN 0.2 WHEN 4 THEN 0.1 WHEN 3 THEN 0.0 WHEN 2 THEN -0.2 WHEN 1 THEN -0.5 END
$$;
REVOKE ALL ON FUNCTION review_manner_delta(INT) FROM PUBLIC, anon, authenticated;

-- 내가 아직 평가하지 않은 사람(기한 안, 내가 체크인한 모임의 체크인한 다른 참가자). 이름은 first name만
CREATE OR REPLACE FUNCTION list_my_review_targets()
RETURNS TABLE (out_slot_id UUID, out_user_id UUID, out_first_name TEXT, out_role TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT s.id, p.user_id, NULLIF(split_part(u.display_name, ' ', 1), ''), p.role
    FROM participants me
    JOIN slots s ON s.id = me.slot_id
    JOIN participants p ON p.slot_id = s.id AND p.status = 'checked_in' AND p.user_id <> me.user_id
    JOIN users u ON u.id = p.user_id
   WHERE me.user_id = auth.uid()
     AND me.status = 'checked_in'
     AND s.status <> 'cancelled'
     AND NOW() >= s.end_time
     AND NOW() <= s.end_time + review_window()
     AND NOT EXISTS (SELECT 1 FROM reviews r
                      WHERE r.slot_id = s.id AND r.reviewer_id = me.user_id AND r.reviewee_id = p.user_id)
   ORDER BY s.end_time DESC, s.id, (p.role = 'host') DESC, p.joined_at, p.user_id;
$$;
REVOKE ALL ON FUNCTION list_my_review_targets() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION list_my_review_targets() TO authenticated;

-- 한 모임의 리뷰를 한 번에 보낸다. p_reviews: [{ "reviewee_id": uuid, "rating": 1~5, "tags": [text] }]
-- 검사 순서: AUTH_REQUIRED → SLOT_NOT_FOUND → NOT_JOINED(내가 체크인하지 않음) → REVIEW_CLOSED(종료 전·기한 후·취소)
--           → INVALID_INPUT(빈 목록, 형식, 별점, 태그, 중복, 나 자신, 체크인하지 않은 대상) → ALREADY_REVIEWED
CREATE OR REPLACE FUNCTION submit_review(p_slot_id UUID, p_reviews JSONB) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid     UUID := auth.uid();
  v_slot    slots%ROWTYPE;
  v_item    JSONB;
  v_target  UUID;
  v_rating  INT;
  v_tags    TEXT[];
  v_seen    UUID[] := '{}';
  v_allowed CONSTANT TEXT[] := ARRAY['friendly','on_time','good_conversation','respectful','helpful_with_language',
                                     'late','rude','unresponsive'];
BEGIN
  IF v_uid IS NULL THEN RETURN jsonb_build_object('ok',false,'code','AUTH_REQUIRED'); END IF;
  SELECT * INTO v_slot FROM slots WHERE id = p_slot_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','SLOT_NOT_FOUND'); END IF;

  IF NOT EXISTS (SELECT 1 FROM participants
                  WHERE slot_id = p_slot_id AND user_id = v_uid AND status = 'checked_in') THEN
    RETURN jsonb_build_object('ok',false,'code','NOT_JOINED');
  END IF;

  IF v_slot.status = 'cancelled' OR NOW() < v_slot.end_time OR NOW() > v_slot.end_time + review_window() THEN
    RETURN jsonb_build_object('ok',false,'code','REVIEW_CLOSED');
  END IF;

  IF p_reviews IS NULL OR jsonb_typeof(p_reviews) <> 'array' OR jsonb_array_length(p_reviews) = 0 THEN
    RETURN jsonb_build_object('ok',false,'code','INVALID_INPUT');
  END IF;

  -- 형식·대상 검사를 먼저 모두 끝낸다(일부만 저장되지 않게)
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_reviews) LOOP
    BEGIN
      v_target := (v_item->>'reviewee_id')::UUID;
      v_rating := (v_item->>'rating')::INT;
      v_tags   := COALESCE(ARRAY(SELECT DISTINCT jsonb_array_elements_text(COALESCE(v_item->'tags', '[]'::JSONB))), '{}');
    EXCEPTION WHEN OTHERS THEN
      RETURN jsonb_build_object('ok',false,'code','INVALID_INPUT');
    END;
    IF v_target IS NULL OR v_target = v_uid OR v_target = ANY(v_seen)
       OR v_rating IS NULL OR v_rating NOT BETWEEN 1 AND 5
       OR NOT (v_tags <@ v_allowed)
       OR NOT EXISTS (SELECT 1 FROM participants
                       WHERE slot_id = p_slot_id AND user_id = v_target AND status = 'checked_in') THEN
      RETURN jsonb_build_object('ok',false,'code','INVALID_INPUT');
    END IF;
    v_seen := v_seen || v_target;
  END LOOP;

  IF EXISTS (SELECT 1 FROM reviews
              WHERE slot_id = p_slot_id AND reviewer_id = v_uid AND reviewee_id = ANY(v_seen)) THEN
    RETURN jsonb_build_object('ok',false,'code','ALREADY_REVIEWED');
  END IF;

  BEGIN
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_reviews) LOOP
      v_target := (v_item->>'reviewee_id')::UUID;
      v_rating := (v_item->>'rating')::INT;
      v_tags   := COALESCE(ARRAY(SELECT DISTINCT jsonb_array_elements_text(COALESCE(v_item->'tags', '[]'::JSONB))), '{}');
      INSERT INTO reviews (slot_id, reviewer_id, reviewee_id, rating, tags)
      VALUES (p_slot_id, v_uid, v_target, v_rating, v_tags);
      UPDATE users SET manner_score = LEAST(GREATEST(manner_score + review_manner_delta(v_rating), 0), 99.9)
       WHERE id = v_target;
    END LOOP;
  EXCEPTION WHEN unique_violation THEN
    -- 동시에 두 번 보낸 경우. 이 블록의 쓰기는 모두 되돌려진다
    RETURN jsonb_build_object('ok',false,'code','ALREADY_REVIEWED');
  END;

  RETURN jsonb_build_object('ok',true,'count',jsonb_array_length(p_reviews));
END $$;
REVOKE ALL ON FUNCTION submit_review(UUID, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION submit_review(UUID, JSONB) TO authenticated;
