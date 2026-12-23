import "server-only";
// 본인 인증 흐름(JT-504, D-5). 시작: 로그인 확인 → rate limit → Veriff 세션 → start_identity_verification → Veriff 화면 주소.
// 웹훅: 서명 확인 → 세션 id·상태만 → record_identity_decision. 사용자는 웹훅 본문이 아니라 우리 세션 기록으로 찾는다.
import { log } from "@/lib/log";
import { consumeRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import type { Db } from "@/lib/rpc/call";
import { recordIdentityDecision, startIdentityVerification } from "@/lib/rpc/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  createVeriffSession,
  parseVeriffDecision,
  VERIFF_PROVIDER,
  veriffConfig,
  VeriffError,
  verifyVeriffSignature,
} from "./veriff";

export type StartIdentityResult =
  | { kind: "redirect"; url: string }
  | { kind: "failed"; key: "AUTH_REQUIRED" | "RATE_LIMITED" | "ACCOUNT_SUSPENDED" | "NOT_CONFIGURED" | "DEFAULT" };

export async function runStartIdentity(db: Db, fetchImpl: typeof fetch = fetch): Promise<StartIdentityResult> {
  const config = veriffConfig();
  if (!config) return { kind: "failed", key: "NOT_CONFIGURED" };
  const { data: claims } = await db.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) return { kind: "failed", key: "AUTH_REQUIRED" };

  const admin = createAdminClient();
  // 세션마다 사업자 비용이 들 수 있어 사용자별로 묶는다
  const limit = await consumeRateLimit(admin, RATE_LIMITS.identityStart, [userId]);
  if ("error" in limit) return { kind: "failed", key: "DEFAULT" };
  if (!limit.allowed) return { kind: "failed", key: "RATE_LIMITED" };

  let session: { id: string; url: string };
  try {
    session = await createVeriffSession(config, fetchImpl);
  } catch (error) {
    if (error instanceof VeriffError) log.warn("identity", "session failed", { step: "create", status: error.status });
    else log.error("identity", "session threw", { kind: "thrown", name: error instanceof Error ? error.name : undefined });
    return { kind: "failed", key: "DEFAULT" };
  }

  const outcome = await startIdentityVerification(admin, {
    p_user_id: userId,
    p_provider: VERIFF_PROVIDER,
    p_session_id: session.id,
  });
  if (!outcome.ok) {
    if (outcome.kind === "business" && outcome.code === "ACCOUNT_SUSPENDED") return { kind: "failed", key: "ACCOUNT_SUSPENDED" };
    log.warn("identity", "record session failed", { code: outcome.kind === "business" ? outcome.code : "system" });
    return { kind: "failed", key: "DEFAULT" };
  }
  return { kind: "redirect", url: session.url };
}

/**
 * 결정 웹훅 응답 상태: 처리했거나 버릴 것이면 200(재전송 불필요), 서명이 틀리면 401, 모양이 틀리면 400,
 * 설정이 없으면 503, 저장 실패면 500(Veriff가 다시 보내게 한다).
 */
export async function handleVeriffWebhook(rawBody: string, signature: string | null): Promise<number> {
  const config = veriffConfig();
  if (!config) return 503;
  if (!verifyVeriffSignature(rawBody, signature, config.sharedSecret)) {
    log.warn("identity", "webhook signature mismatch", { step: "webhook" });
    return 401;
  }
  const decision = parseVeriffDecision(rawBody);
  if (!decision) {
    log.warn("identity", "webhook ignored", { step: "webhook", reason: "unexpected payload" });
    return 400;
  }
  const outcome = await recordIdentityDecision(createAdminClient(), {
    p_provider: VERIFF_PROVIDER,
    p_session_id: decision.sessionId,
    p_status: decision.status,
  });
  if (outcome.ok) {
    log.info("identity", "decision recorded", { step: "webhook", kind: decision.status });
    return 200;
  }
  if (outcome.kind === "business") {
    // 모르는 세션(탈퇴 등)은 버린다
    log.warn("identity", "decision ignored", { step: "webhook", code: outcome.code });
    return 200;
  }
  return 500;
}
