import "server-only";

import type { Locale } from "@/lib/i18n/routing";
import type { Db } from "@/lib/rpc/call";
import { rpcErrorMessage, type RpcErrorMessage } from "@/lib/rpc/messages";
import { setSocialSharing } from "@/lib/rpc/user";

/**
 * 참여 후 SNS 공개 토글(02 2.7). 낙관적 UI 없이 결과로만 바꾼다.
 * NO_SOCIAL_LINK·NOT_JOINED_OR_STARTED 등은 04 4절 문구. 공개 해제는 시작 후에도 된다(서버 규칙).
 */
export type ShareFlowResult =
  | { kind: "saved"; share: boolean }
  | { kind: "signedOut" }
  | { kind: "failed"; message: RpcErrorMessage };

export async function runShareFlow(
  db: Db,
  { slotId, share, locale }: { slotId: string; share: boolean; locale: Locale },
): Promise<ShareFlowResult> {
  const outcome = await setSocialSharing(db, { p_slot_id: slotId, p_share: share });
  if (outcome.ok) return { kind: "saved", share };
  if (outcome.kind === "business" && outcome.code === "AUTH_REQUIRED") return { kind: "signedOut" };
  return { kind: "failed", message: rpcErrorMessage(outcome, locale) };
}
