-- G11(D-20) 매너 점수 값 고정 (pgTAP). 값을 바꾸면 이 기대값과 01 BR-06·BR-24, 02 표를 함께 고친다.
-- 노쇼로 실제 점수가 내려가는지는 cron.test.sql·leave_swap_rules.test.sql(36.5 → 35.5)이 맡는다. 끝에 롤백한다.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;

SELECT plan(8);

SELECT is(late_cancel_penalty(), 0.5::NUMERIC, '늦은 취소 차감 0.5');
SELECT is(no_show_penalty(), 1.0::NUMERIC, '노쇼 차감 1.0');
SELECT is(review_manner_delta(5), 0.2::NUMERIC, '별점 5 → +0.2');
SELECT is(review_manner_delta(4), 0.1::NUMERIC, '별점 4 → +0.1');
SELECT is(review_manner_delta(3), 0.0::NUMERIC, '별점 3 → 0');
SELECT is(review_manner_delta(2), -0.2::NUMERIC, '별점 2 → −0.2');
SELECT is(review_manner_delta(1), -0.5::NUMERIC, '별점 1 → −0.5');
-- slot_maintenance 본문에 숫자가 다시 박히지 않았는지(값은 한 곳에만)
SELECT ok(pg_get_functiondef('slot_maintenance()'::regprocedure) LIKE '%no_show_penalty()%'
          AND pg_get_functiondef('slot_maintenance()'::regprocedure) NOT LIKE '%manner_score - 1.0%',
          'slot_maintenance는 no_show_penalty()를 쓴다');

SELECT * FROM finish();
ROLLBACK;
