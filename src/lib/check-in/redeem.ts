import "server-only";
// 혜택 사용 처리(JT-407, D-14: 참가자 화면에 직원이 PIN 입력). 02 3.2: 직원 PIN 검증은 앱 서버가 먼저 하고
// redeem_benefit(service role)을 부른다. 6자리 PIN은 추측 가능한 크기라 검증 전에 rate limit을 확인한다(01 G10).
// 순서: 로그인 → 내 체크인 참가와 미사용 발급 행(사용자 세션, RLS) → rate limit → PIN 해시 비교 → redeem_benefit.
// 로그에는 단계만 남긴다(사용자 ID, PIN, 해시를 남기지 않음).
import { verifyStaffPin } from "@/lib/admin/staff-pin";
import { log } from "@/lib/log";
import { loadStaffPinHash } from "@/lib/qr/venue-secret";
import { consumeRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import type { Db } from "@/lib/rpc/call";
import { redeemBenefit } from "@/lib/rpc/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadCheckInTarget } from "./load";

export const STAFF_PIN = /^\d{6}$/;

export type RedeemFailure =
  | "AUTH_REQUIRED"
  /** 6자리 숫자가 아님(시도로 세지 않는다) */
  | "PIN_FORMAT"
  | "WRONG_PIN"
  /** 운영자가 이 장소의 PIN을 아직 정하지 않음 */
  | "PIN_NOT_SET"
  | "RATE_LIMITED"
  /** 내 발급 행이 없거나 이미 사용함 */
  | "ALREADY_REDEEMED_OR_INVALID"
  | "DEFAULT";

export type RedeemResult = { kind: "redeemed" } | { kind: "failed"; reason: RedeemFailure };

const failed = (reason: RedeemFailure): RedeemResult => ({ kind: "failed", reason });

export async function runRedeemBenefit(
  db: Db,
  { slotId, benefitId, pin }: { slotId: string; benefitId: string; pin: string },
): Promise<RedeemResult> {
  const { data: claims } = await db.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) return failed("AUTH_REQUIRED");
  if (!STAFF_PIN.test(pin)) return failed("PIN_FORMAT");

  try {
    // 내가 체크인한 모임의 장소와, 그 참가에 발급된 이 혜택(본인 행만 보인다)
    const target = await loadCheckInTarget(db, { userId, slotId, locale: "en" });
    if (!target || target.participantStatus !== "checked_in" || !target.venueId) return failed("ALREADY_REDEEMED_OR_INVALID");
    const { data: redemption, error } = await db
      .from("benefit_redemptions")
      .select("id, redeemed_at")
      .eq("participant_id", target.participantId)
      .eq("benefit_id", benefitId)
      .maybeSingle();
    if (error) {
      log.error("benefit", "redemption lookup failed", { code: error.code });
      return failed("DEFAULT");
    }
    if (!redemption || redemption.redeemed_at) return failed("ALREADY_REDEEMED_OR_INVALID");

    const admin = createAdminClient();
    for (const [rule, ids] of [
      [RATE_LIMITS.staffPin, [userId, target.venueId]],
      [RATE_LIMITS.staffPinVenue, [target.venueId]],
    ] as const) {
      const limit = await consumeRateLimit(admin, rule, ids);
      if ("error" in limit) {
        log.error("benefit", "staff pin rate limit unavailable");
        return failed("DEFAULT");
      }
      if (!limit.allowed) return failed("RATE_LIMITED");
    }

    const hash = await loadStaffPinHash(target.venueId);
    if (!hash) return failed("PIN_NOT_SET");
    if (!(await verifyStaffPin(pin, hash))) {
      log.warn("benefit", "staff pin mismatch");
      return failed("WRONG_PIN");
    }

    const outcome = await redeemBenefit(admin, { p_redemption_id: redemption.id });
    if (outcome.ok) return { kind: "redeemed" };
    if (outcome.kind === "business" && outcome.code === "ALREADY_REDEEMED_OR_INVALID") return failed("ALREADY_REDEEMED_OR_INVALID");
    log.error("benefit", "redeem failed", { kind: outcome.kind });
    return failed("DEFAULT");
  } catch (error) {
    log.error("benefit", "redeem threw", { name: error instanceof Error ? error.name : "unknown" });
    return failed("DEFAULT");
  }
}
