import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { REVIEW_TAGS, reviewItemsSchema, toReviewItems } from "@/lib/review/schema";

const A = "00000000-0000-4000-a000-00000000000a";
const B = "00000000-0000-4000-a000-00000000000b";

describe("review tags", () => {
  it("match the tags the database accepts", () => {
    const sql = readFileSync("supabase/migrations/20261219000300_reviews.sql", "utf8");
    const lists = [...sql.matchAll(/ARRAY\[([^\]]+)\]/g)].map((m) =>
      [...m[1]!.matchAll(/'([a-z_]+)'/g)].map((x) => x[1]),
    );
    expect(lists).toHaveLength(2); // CHECK 제약과 submit_review
    for (const list of lists) expect(list).toEqual([...REVIEW_TAGS]);
  });
});

describe("toReviewItems", () => {
  it("sends only rated people, with unique tags, in target order", () => {
    const items = toReviewItems([{ userId: A }, { userId: B }], { [B]: 4 }, { [A]: ["friendly"], [B]: ["on_time", "on_time"] });
    expect(items).toEqual([{ reviewee_id: B, rating: 4, tags: ["on_time"] }]);
    expect(reviewItemsSchema.safeParse(items).success).toBe(true);
  });

  it("needs at least one rated person", () => {
    expect(reviewItemsSchema.safeParse(toReviewItems([{ userId: A }], {}, {})).success).toBe(false);
  });
});
