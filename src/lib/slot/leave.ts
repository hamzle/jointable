import "server-only";

import type { Locale } from "@/lib/i18n/routing";
import type { Db } from "@/lib/rpc/call";
import { rpcErrorMessage, type RpcErrorMessage } from "@/lib/rpc/messages";
import { leaveSlot } from "@/lib/rpc/user";

/**
 * 나가기(04 S3 취소 버튼, 02 2.4). 응답은 두 형태다.
 * - { late_cancel }: 정상 취소. 마감(cancel_deadline) 이후면 늦은 취소(매너 점수 차감은 서버가 한다)
 * - { slot_cancelled: true }: 혼자 남은 호스트가 떠나 모임이 취소됨
 * 체크인한 뒤에는 서버가 NOT_JOINED로 거절한다. 시작 후 나가기는 G8(D-9) 결정 전까지 서버 동작대로 허용한다.
 */
export type LeaveFlowResult =
  | { kind: "left"; late: boolean }
  | { kind: "slotCancelled" }
  | { kind: "signedOut" }
  | { kind: "failed"; message: RpcErrorMessage };

export async function runLeaveFlow(db: Db, { slotId, locale }: { slotId: string; locale: Locale }): Promise<LeaveFlowResult> {
  const outcome = await leaveSlot(db, { p_slot_id: slotId });
  if (outcome.ok) {
    return outcome.data.slot_cancelled ? { kind: "slotCancelled" } : { kind: "left", late: outcome.data.late_cancel === true };
  }
  if (outcome.kind === "business" && outcome.code === "AUTH_REQUIRED") return { kind: "signedOut" };
  return { kind: "failed", message: rpcErrorMessage(outcome, locale) };
}
