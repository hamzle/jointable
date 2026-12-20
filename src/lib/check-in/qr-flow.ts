import "server-only";
// QR 체크인(venue_qr, 04 S5, 02 3.1, JT-403). Route Handler에서 부른다.
// 순서: 세션 사용자 → rate limit(사용자·슬롯) → 슬롯 조회(세션, RLS) → checkin_method='venue_qr'
//       → QR 서명 검증(lib/qr) → QR 장소 = 슬롯 장소 → perform_check_in(service role)
// - rate limit을 서명 검증보다 먼저 둔다: 서명 추측 시도도 횟수에 들어간다.
// - 방식 확인을 서명보다 먼저 둔다: 코드 방식 모임에는 어떤 QR이든 "코드로 체크인" 안내가 맞다.
// - 로그에는 단계와 코드만 남긴다(사용자 ID·QR 문자열 남기지 않음).
import { verifyVenueQr } from "@/lib/qr";
import { consumeRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { performCheckIn } from "@/lib/rpc/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type { QrCheckInResponse } from "./qr-response";
import { log } from "@/lib/log";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type QrCheckInOutcome = { status: number; body: QrCheckInResponse };

const fail = (status: number, code: Extract<QrCheckInResponse, { ok: false }>["code"], retryAfterSeconds?: number) => ({
  status,
  body: { ok: false as const, code, ...(retryAfterSeconds ? { retryAfterSeconds } : {}) },
});

export async function runQrCheckIn({ slotId, payload }: { slotId: string; payload: string }): Promise<QrCheckInOutcome> {
  const db = await createClient();
  const { data: claims } = await db.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) return fail(401, "AUTH_REQUIRED");
  if (!UUID.test(slotId)) return fail(404, "SLOT_NOT_FOUND");

  const admin = createAdminClient();
  const limit = await consumeRateLimit(admin, RATE_LIMITS.qrCheckIn, [userId, slotId.toLowerCase()]);
  if ("error" in limit) {
    log.error("check-in", "qr rate limit unavailable");
    return fail(503, "DEFAULT");
  }
  if (!limit.allowed) return fail(429, "RATE_LIMITED", limit.retryAfterSeconds);

  const { data: slot, error } = await db.from("slots").select("venue_id, checkin_method").eq("id", slotId).maybeSingle();
  if (error) {
    log.error("check-in", "qr slot lookup failed", { code: error.code });
    return fail(500, "DEFAULT");
  }
  if (!slot) return fail(404, "SLOT_NOT_FOUND");
  if (slot.checkin_method !== "venue_qr") return fail(200, "USE_HOST_CODE");

  let verified;
  try {
    verified = await verifyVenueQr(payload);
  } catch {
    log.error("check-in", "qr venue secret lookup failed");
    return fail(500, "DEFAULT");
  }
  if (!verified.ok) return fail(200, "INVALID_QR");
  if (verified.venueId !== slot.venue_id?.toLowerCase()) return fail(200, "VENUE_MISMATCH");

  const result = await performCheckIn(admin, { p_user_id: userId, p_slot_id: slotId });
  if (result.ok) return { status: 200, body: { ok: true, already: false, checkedInCount: result.data.checked_in_count } };
  if (result.kind === "business" && result.code === "ALREADY_CHECKED_IN") {
    return { status: 200, body: { ok: true, already: true, checkedInCount: null } };
  }
  if (result.kind === "business") return fail(200, result.code);
  return fail(500, "DEFAULT");
}
