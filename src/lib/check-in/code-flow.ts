import "server-only";
// 참가자의 체크인 코드 입력(check_in_with_code, 02 2.10, JT-405). 6자리 코드는 추측 가능한 크기라
// RPC를 부르기 전에 사용자·슬롯별 rate limit(1분 5회, 02 3.7)을 확인한다(01 G10). 넘으면 RPC를 부르지 않는다.
// 로그에는 단계만 남긴다(사용자 ID·코드 남기지 않음).
import type { Locale } from "@/lib/i18n/routing";
import { consumeRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import type { Db } from "@/lib/rpc/call";
import { rpcErrorMessage, type RpcErrorMessage } from "@/lib/rpc/messages";
import { checkInWithCode } from "@/lib/rpc/user";
import { createAdminClient } from "@/lib/supabase/admin";
import { log } from "@/lib/log";

export const CHECKIN_CODE = /^\d{6}$/;

type Message = Extract<RpcErrorMessage, { kind: "message" }>;
export type CodeCheckInResult =
  | { kind: "checkedIn"; already: boolean; checkedInCount: number | null }
  | { kind: "failed"; message: Message };

const message = (key: Message["key"]): Message => ({ kind: "message", key, values: {} });

export async function runCodeCheckIn(
  db: Db,
  { slotId, code, locale }: { slotId: string; code: string; locale: Locale },
): Promise<CodeCheckInResult> {
  const { data: claims } = await db.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) return { kind: "failed", message: message("AUTH_REQUIRED") };
  // 형식이 틀리면(6자리 숫자가 아님) 시도로 세지 않고 RPC도 부르지 않는다
  if (!CHECKIN_CODE.test(code)) return { kind: "failed", message: message("INVALID_CODE") };

  const limit = await consumeRateLimit(createAdminClient(), RATE_LIMITS.codeCheckIn, [userId, slotId.toLowerCase()]);
  if ("error" in limit) {
    log.error("check-in", "code rate limit unavailable");
    return { kind: "failed", message: message("DEFAULT") };
  }
  if (!limit.allowed) return { kind: "failed", message: message("RATE_LIMITED") };

  const outcome = await checkInWithCode(db, { p_slot_id: slotId, p_code: code });
  if (outcome.ok) return { kind: "checkedIn", already: false, checkedInCount: outcome.data.checked_in_count };
  if (outcome.kind === "business" && outcome.code === "ALREADY_CHECKED_IN") {
    return { kind: "checkedIn", already: true, checkedInCount: null };
  }
  const mapped = rpcErrorMessage(outcome, locale);
  return { kind: "failed", message: mapped.kind === "message" ? mapped : message("DEFAULT") };
}
