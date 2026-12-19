// 리뷰 입력(02 2.13 submit_review, JT-604). 태그 목록은 SQL(reviews_tags_allowed, submit_review)과 같아야 한다
// (tests/review.test.ts가 마이그레이션과 대조한다). 최종 검증은 서버가 한다.
import { z } from "zod";

export const POSITIVE_REVIEW_TAGS = ["friendly", "on_time", "good_conversation", "respectful", "helpful_with_language"] as const;
export const NEGATIVE_REVIEW_TAGS = ["late", "rude", "unresponsive"] as const;
export const REVIEW_TAGS = [...POSITIVE_REVIEW_TAGS, ...NEGATIVE_REVIEW_TAGS] as const;
export type ReviewTag = (typeof REVIEW_TAGS)[number];

export const RATINGS = [1, 2, 3, 4, 5] as const;

export const reviewItemSchema = z.object({
  reviewee_id: z.guid(),
  rating: z.number().int().min(1).max(5),
  tags: z.array(z.enum(REVIEW_TAGS)),
});
export const reviewItemsSchema = z.array(reviewItemSchema).min(1);
export type ReviewItem = z.infer<typeof reviewItemSchema>;

/** 화면 상태(사람별 별점·태그)를 보낼 목록으로. 별점이 없는 사람은 건너뛴 것이다 */
export function toReviewItems(
  targets: readonly { userId: string }[],
  ratings: Readonly<Record<string, number | undefined>>,
  tags: Readonly<Record<string, readonly ReviewTag[] | undefined>>,
): ReviewItem[] {
  return targets.flatMap((t) => {
    const rating = ratings[t.userId];
    if (!rating) return [];
    return [{ reviewee_id: t.userId, rating, tags: [...new Set(tags[t.userId] ?? [])] }];
  });
}
