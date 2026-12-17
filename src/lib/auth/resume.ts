import "server-only";
import { parseIntent } from "@/lib/intent";
import type { Locale } from "@/lib/i18n/routing";
import { rpcErrorMessage, type RpcErrorMessage } from "@/lib/rpc/messages";
import { joinSlot } from "@/lib/rpc/user";
import type { Db } from "@/lib/rpc/call";

/**
 * 로그인·온보딩 뒤 보존한 의도를 이어서 실행한다(04 1절).
 * 쿠키 값은 믿지 않는다: 스키마로 다시 검증하고, 실제 규칙 검사는 RPC(join_slot)가 한다.
 * 실행 직전에 의도를 지운다(consume) → 같은 의도로 두 번 호출하지 않고, 실패해도 자동 재시도하지 않는다.
 */
export type ResumeResult =
  | { kind: "none" }
  | { kind: "signedOut" }
  | { kind: "onboarding" }
  | { kind: "navigate"; to: string }
  | { kind: "joined"; slotId: string; group: string }
  | { kind: "joinFailed"; message: RpcErrorMessage };

export async function resumeIntent(
  db: Db,
  rawIntent: string | undefined,
  locale: Locale,
  consume: () => void | Promise<void>,
): Promise<ResumeResult> {
  const intent = parseIntent(rawIntent);
  if (!intent) {
    if (rawIntent) await consume(); // 형식이 틀린 값은 버린다
    return { kind: "none" };
  }

  const { data: claims } = await db.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) return { kind: "signedOut" };

  const { data: profile, error } = await db.from("users").select("is_onboarded").eq("id", userId).maybeSingle();
  if (error) console.error("[auth] profile lookup failed", error.code);
  // 온보딩 전이면 의도를 남겨 두고 온보딩으로 보낸다(완료 후 다시 resume)
  if (!profile?.is_onboarded) return { kind: "onboarding" };

  await consume();
  switch (intent.kind) {
    case "navigate":
      return { kind: "navigate", to: intent.to };
    case "create":
      return { kind: "navigate", to: "/slots/new" };
    case "join": {
      // SNS 공개는 기본 비공개(모임별 동의로만 공개)
      const outcome = await joinSlot(db, { p_slot_id: intent.slotId, p_swap: false, p_share_social: false });
      if (!outcome.ok) return { kind: "joinFailed", message: rpcErrorMessage(outcome, locale) };
      const { data: slot } = await db
        .from("slots")
        .select("activity_categories(group_code)")
        .eq("id", intent.slotId)
        .maybeSingle();
      return { kind: "joined", slotId: intent.slotId, group: slot?.activity_categories?.group_code ?? "other" };
    }
  }
}
