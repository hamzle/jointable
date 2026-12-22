import "server-only";
import { parseIntent } from "@/lib/intent";
import type { Locale } from "@/lib/i18n/routing";
import { needsLegalConsent } from "@/lib/legal/version";
import type { Db } from "@/lib/rpc/call";
import { log } from "@/lib/log";

/**
 * 로그인·온보딩 뒤 보존한 의도를 이어서 실행한다(04 1절).
 * 쿠키 값은 믿지 않는다: 스키마로 다시 검증하고, 실제 규칙 검사는 RPC(join_slot)가 한다.
 * 참여 의도는 여기서 RPC를 부르지 않고 클라이언트 참여 흐름에 넘긴다(첫 참여 안내를 거치도록).
 * 실행 직전에 의도를 지운다(consume) → 같은 의도로 두 번 호출하지 않고, 실패해도 자동 재시도하지 않는다.
 */
export type ResumeResult =
  | { kind: "none" }
  | { kind: "signedOut" }
  | { kind: "onboarding" }
  /** 바뀐 약관에 다시 동의해야 한다. 의도는 남겨 두고 동의 후 다시 resume */
  | { kind: "consent" }
  | { kind: "navigate"; to: string }
  /** 참여는 클라이언트의 참여 흐름(JoinFlow)이 이어서 한다: 첫 참여 안내, 결과 문구, 교체 대화상자(JT-208) */
  | { kind: "join"; slotId: string };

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

  const { data: profile, error } = await db
    .from("users")
    .select("is_onboarded, is_suspended, legal_version")
    .eq("id", userId)
    .maybeSingle();
  if (error) log.error("auth", "profile lookup failed", { code: error.code });
  // 온보딩 전이면 의도를 남겨 두고 온보딩으로 보낸다(완료 후 다시 resume)
  if (!profile?.is_onboarded) return { kind: "onboarding" };
  if (needsLegalConsent(profile)) return { kind: "consent" };

  await consume();
  switch (intent.kind) {
    case "navigate":
      return { kind: "navigate", to: intent.to };
    case "create":
      return { kind: "navigate", to: "/slots/new" };
    case "join":
      return { kind: "join", slotId: intent.slotId };
  }
}
