import "server-only";
// 운영자 2단계 인증 코드 검증(JT-801). 브라우저에서 Supabase Auth로 바로 검증하지 않고 서버에서 한다:
//  1) 운영자인지 확인 2) 시도 횟수 제한(rate_limits, 사용자별 5분 5회) 3) 검증(세션 쿠키가 aal2로 바뀐다) 4) 감사 기록
// 인증 앱 등록(QR·설정 키 발급)은 브라우저가 Supabase Auth로 한다(검증 전에는 aal2가 되지 않는다).
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { log } from "@/lib/log";
import { consumeRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import type { Db } from "@/lib/rpc/call";
import { logAdminAction } from "@/lib/rpc/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type { Database } from "@/types/database";
import { adminAccess } from "./access";

export const mfaVerifyInput = z.object({
  factorId: z.uuid(),
  code: z.string().regex(/^\d{6}$/),
});

export type MfaVerifyCode = "INVALID_CODE" | "RATE_LIMITED" | "FORBIDDEN" | "SYSTEM";
export type MfaVerifyResult = { ok: true } | { ok: false; code: MfaVerifyCode };

export async function runVerifyMfa(
  supabase: SupabaseClient<Database>,
  admin: () => Db,
  input: unknown,
): Promise<MfaVerifyResult> {
  const parsed = mfaVerifyInput.safeParse(input);
  if (!parsed.success) return { ok: false, code: "INVALID_CODE" };

  const { data } = await supabase.auth.getClaims();
  const sub = data?.claims.sub;
  const aal = data?.claims.aal;
  const user = sub ? { id: sub, aal: typeof aal === "string" ? aal : null } : null;
  const access = await adminAccess(supabase, user);
  if (!user || (access !== "mfa_required" && access !== "ok")) {
    log.warn("admin", "mfa forbidden", { reason: access });
    return { ok: false, code: "FORBIDDEN" };
  }

  const db = admin();
  const limit = await consumeRateLimit(db, RATE_LIMITS.adminMfa, [user.id]);
  if ("error" in limit) return { ok: false, code: "SYSTEM" };
  if (!limit.allowed) return { ok: false, code: "RATE_LIMITED" };

  const verified = await supabase.auth.mfa.challengeAndVerify(parsed.data);
  if (verified.error) {
    const status = verified.error.status;
    if (status === 429) return { ok: false, code: "RATE_LIMITED" };
    // 422(코드 불일치)·400(형식, 만료된 challenge)·404(없는 factor)는 코드 오류로 본다
    if (status === 400 || status === 404 || status === 422) return { ok: false, code: "INVALID_CODE" };
    log.error("admin", "mfa verify failed", { status, code: verified.error.code });
    return { ok: false, code: "SYSTEM" };
  }

  const audit = await logAdminAction(db, { p_operator: user.id, p_action: "session.mfa_verified", p_result: "ok" });
  if (!audit.ok) {
    log.error("admin", "audit write failed", { action: "session.mfa_verified", code: audit.kind === "system" ? "system" : audit.code });
  }
  return { ok: true };
}

/** Server Action(verifyMfaAction)이 부른다. 요청 세션과 service role 클라이언트로 runVerifyMfa를 돌린다 */
export async function verifyMfa(input: unknown): Promise<MfaVerifyResult> {
  return runVerifyMfa(await createClient(), createAdminClient, input);
}
