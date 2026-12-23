-- 참가자 목록 뷰(slot_roster)의 행 범위를 모임 읽기 정책(slots_read)과 맞춘다(03 7절 P-1, P-2).
--  - 전에는 모임 공개 여부를 보지 않고 모든 활성 참가 행을 냈다. 그래서 호스트·참가자만 보는 완료된 모임의
--    체크인 참가자도 누구나(비로그인 포함) 읽을 수 있었고, user_id로 한 사람의 참여 이력을 모을 수 있었다.
--  - 이제 그 모임을 볼 수 있는 사람만 참가자를 본다: open·confirmed·full은 누구나(D-2 그대로),
--    취소·완료 모임은 호스트와 그 모임에 참가 행이 있는 사람만. 컬럼은 그대로다.
--  - 뷰는 소유자 권한으로 실행되므로(RLS를 건너뜀) slots_read와 같은 조건을 뷰 안에 직접 쓴다.
--    slots_read를 바꾸면 이 뷰도 함께 고친다(03 3.1).
--  - 갱신할 수 없는 조인 뷰에 남아 있던 쓰기 GRANT(Supabase 기본값)를 정리하고 읽기만 준다(P-2).

CREATE OR REPLACE VIEW slot_roster AS
SELECT p.slot_id,
       p.role,
       p.status,
       u.id AS user_id,
       split_part(u.display_name, ' ', 1) AS first_name,
       u.nationality,
       u.age_group,
       u.gender,
       u.verified_visits,
       p.share_social AS shares_social,
       EXISTS (SELECT 1 FROM social_links sl
                WHERE sl.user_id = u.id AND sl.verification <> 'unverified') AS sns_verified,
       EXISTS (SELECT 1 FROM identity_verifications iv WHERE iv.user_id = u.id) AS id_verified
  FROM participants p
  JOIN users u ON u.id = p.user_id
  JOIN slots s ON s.id = p.slot_id
 WHERE p.status IN ('joined', 'checked_in')
   -- slots_read와 같은 조건
   AND (s.status IN ('open', 'confirmed', 'full')
        OR s.host_id = auth.uid()
        OR EXISTS (SELECT 1 FROM participants me WHERE me.slot_id = s.id AND me.user_id = auth.uid()));

REVOKE ALL ON slot_roster FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON slot_roster TO anon, authenticated, service_role;
