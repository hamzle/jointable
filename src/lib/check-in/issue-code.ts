import "server-only";
// 호스트 체크인 코드 발급(issue_checkin_code, 02 2.9, JT-404). 사용자 세션으로 호출한다(호스트 확인은 RPC가 한다).
// 발급과 함께 호스트 본인도 체크인된다(JT-404b). hostCheckedIn은 발급 뒤 호스트의 체크인 여부.
import type { Locale } from "@/lib/i18n/routing";
import type { Db } from "@/lib/rpc/call";
import { rpcErrorMessage, type RpcErrorMessage } from "@/lib/rpc/messages";
import { issueCheckinCode } from "@/lib/rpc/user";

export type IssueCodeResult =
  | { kind: "issued"; code: string; hostCheckedIn: boolean }
  | { kind: "failed"; message: Extract<RpcErrorMessage, { kind: "message" }> };

const DEFAULT_MESSAGE = { kind: "message", key: "DEFAULT", values: {} } as const;

export async function runIssueCodeFlow(db: Db, { slotId, locale }: { slotId: string; locale: Locale }): Promise<IssueCodeResult> {
  const outcome = await issueCheckinCode(db, { p_slot_id: slotId });
  if (outcome.ok) return { kind: "issued", code: outcome.data.code, hostCheckedIn: outcome.data.host_checked_in };
  const message = rpcErrorMessage(outcome, locale);
  // 이 화면에는 대화상자로 처리하는 코드가 없다: 나오면 기본 문구
  return { kind: "failed", message: message.kind === "message" ? message : DEFAULT_MESSAGE };
}
