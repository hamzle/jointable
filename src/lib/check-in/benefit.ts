import { z } from "zod";

/**
 * 체크인 성공 화면의 혜택 카드(04 S5, 05 6.7 BenefitCard, JT-406).
 * - locked: 아직 발급 전(체크인 인원 < 기준). 남은 인원은 화면이 실시간 인원으로 계산한다
 * - active: 발급됨(redeemed_at 없음) → "Show to staff"
 * - used: 사용 처리됨(redeemed_at, 서버가 기록)
 * 발급·사용 판단은 서버(perform_check_in, redeem_benefit)가 한다. 여기서는 읽은 행을 화면 상태로 바꿀 뿐이다.
 */
export type BenefitView =
  | { id: string; text: string; state: "locked"; minCheckedIn: number }
  | { id: string; text: string; state: "active" }
  | { id: string; text: string; state: "used"; redeemedAt: string };

export type BenefitRow = {
  id: string;
  benefit_text: unknown;
  min_checked_in: number;
  valid_from: string | null;
  valid_to: string | null;
};

export type RedemptionRow = { benefit_id: string; redeemed_at: string | null };

const benefitTextSchema = z.record(z.string(), z.string());
const FALLBACK_LOCALES = ["en", "ko"] as const;

/** 다국어 혜택 문구: 내 언어 → en → ko → 처음 값. 읽을 수 없으면 null */
export function localizedBenefitText(raw: unknown, locale: string): string | null {
  const parsed = benefitTextSchema.safeParse(raw);
  if (!parsed.success) return null;
  const texts = parsed.data;
  for (const key of [locale, ...FALLBACK_LOCALES]) {
    const text = texts[key]?.trim();
    if (text) return text;
  }
  return Object.values(texts).find((text) => text.trim())?.trim() ?? null;
}

function inWindow(row: BenefitRow, now: Date): boolean {
  const t = now.getTime();
  if (row.valid_from && Date.parse(row.valid_from) > t) return false;
  if (row.valid_to && Date.parse(row.valid_to) < t) return false;
  return true;
}

/**
 * 장소 혜택(활성, RLS)과 내 발급 행으로 카드 목록을 만든다. 기준 인원이 낮은 순.
 * 발급 행이 있으면 active/used, 없으면 유효 기간 안이고 기준 미달일 때만 locked.
 * (기준을 넘었는데 발급 행이 없으면, 예를 들어 체크인 뒤에 생긴 혜택이면, 내 혜택이 아니므로 보이지 않는다)
 */
export function benefitViews({
  benefits,
  redemptions,
  checkedIn,
  locale,
  now,
}: {
  benefits: readonly BenefitRow[];
  redemptions: readonly RedemptionRow[];
  checkedIn: number;
  locale: string;
  now: Date;
}): BenefitView[] {
  const mine = new Map(redemptions.map((r) => [r.benefit_id, r]));
  return [...benefits]
    .sort((a, b) => a.min_checked_in - b.min_checked_in || a.id.localeCompare(b.id))
    .flatMap((row): BenefitView[] => {
      const text = localizedBenefitText(row.benefit_text, locale);
      if (!text) return [];
      const redemption = mine.get(row.id);
      if (redemption) {
        return [
          redemption.redeemed_at
            ? { id: row.id, text, state: "used", redeemedAt: redemption.redeemed_at }
            : { id: row.id, text, state: "active" },
        ];
      }
      if (inWindow(row, now) && checkedIn < row.min_checked_in) {
        return [{ id: row.id, text, state: "locked", minCheckedIn: row.min_checked_in }];
      }
      return [];
    });
}

/** 실시간 인원이 잠긴 혜택의 기준에 닿았는가(→ 내 발급 행을 다시 읽는다) */
export function reachesLockedBenefit(views: readonly BenefitView[], checkedIn: number): boolean {
  return views.some((v) => v.state === "locked" && checkedIn >= v.minCheckedIn);
}
