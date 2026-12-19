import { describe, expect, it } from "vitest";

import { benefitViews, localizedBenefitText, reachesLockedBenefit, type BenefitRow } from "@/lib/check-in/benefit";

const NOW = new Date("2026-12-19T10:00:00Z");
const TEXT = { en: "Free side dish", ko: "사이드 무료", ja: "サイド無料" };
const row = (over: Partial<BenefitRow> = {}): BenefitRow => ({
  id: "b1",
  benefit_text: TEXT,
  min_checked_in: 4,
  valid_from: null,
  valid_to: null,
  ...over,
});

describe("localizedBenefitText", () => {
  it("uses the locale, then en, then ko, then any value", () => {
    expect(localizedBenefitText(TEXT, "ja")).toBe("サイド無料");
    expect(localizedBenefitText(TEXT, "zh")).toBe("Free side dish");
    expect(localizedBenefitText({ ko: "사이드 무료" }, "zh")).toBe("사이드 무료");
    expect(localizedBenefitText({ fr: "Accompagnement" }, "en")).toBe("Accompagnement");
    expect(localizedBenefitText({ en: "  " , ko: "사이드" }, "en")).toBe("사이드");
  });

  it("returns null for unreadable text", () => {
    expect(localizedBenefitText(null, "en")).toBeNull();
    expect(localizedBenefitText({ en: 3 }, "en")).toBeNull();
    expect(localizedBenefitText({}, "en")).toBeNull();
  });
});

describe("benefitViews", () => {
  const base = { locale: "en", now: NOW };

  it("is locked below the threshold without a redemption", () => {
    expect(benefitViews({ ...base, benefits: [row()], redemptions: [], checkedIn: 3 })).toEqual([
      { id: "b1", text: "Free side dish", state: "locked", minCheckedIn: 4 },
    ]);
  });

  it("is active once issued and used once redeemed", () => {
    expect(
      benefitViews({ ...base, benefits: [row()], redemptions: [{ benefit_id: "b1", redeemed_at: null }], checkedIn: 4 }),
    ).toEqual([{ id: "b1", text: "Free side dish", state: "active" }]);
    expect(
      benefitViews({
        ...base,
        benefits: [row()],
        redemptions: [{ benefit_id: "b1", redeemed_at: "2026-12-19T10:12:00Z" }],
        checkedIn: 4,
      }),
    ).toEqual([{ id: "b1", text: "Free side dish", state: "used", redeemedAt: "2026-12-19T10:12:00Z" }]);
  });

  it("hides benefits that were not issued to me or are outside their dates", () => {
    // 기준을 넘었는데 내 발급 행이 없다(체크인 뒤에 생긴 혜택 등)
    expect(benefitViews({ ...base, benefits: [row()], redemptions: [], checkedIn: 5 })).toEqual([]);
    expect(
      benefitViews({ ...base, benefits: [row({ valid_to: "2026-12-18T00:00:00Z" })], redemptions: [], checkedIn: 1 }),
    ).toEqual([]);
    expect(
      benefitViews({ ...base, benefits: [row({ valid_from: "2026-12-20T00:00:00Z" })], redemptions: [], checkedIn: 1 }),
    ).toEqual([]);
    expect(benefitViews({ ...base, benefits: [row({ benefit_text: "x" })], redemptions: [], checkedIn: 1 })).toEqual([]);
  });

  it("keeps an issued benefit even after its dates end, and sorts by threshold", () => {
    const views = benefitViews({
      ...base,
      benefits: [row({ id: "b2", min_checked_in: 6 }), row({ valid_to: "2026-12-18T00:00:00Z" })],
      redemptions: [{ benefit_id: "b1", redeemed_at: null }],
      checkedIn: 4,
    });
    expect(views.map((v) => [v.id, v.state])).toEqual([
      ["b1", "active"],
      ["b2", "locked"],
    ]);
  });
});

describe("reachesLockedBenefit", () => {
  const views = benefitViews({ locale: "en", now: NOW, benefits: [row()], redemptions: [], checkedIn: 2 });
  it("is true once the live count reaches a locked threshold", () => {
    expect(reachesLockedBenefit(views, 3)).toBe(false);
    expect(reachesLockedBenefit(views, 4)).toBe(true);
    expect(reachesLockedBenefit([{ id: "b1", text: "x", state: "active" }], 9)).toBe(false);
  });
});
