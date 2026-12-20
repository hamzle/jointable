import "server-only";
// 신고 보내기(02 7절: reports INSERT, 본인 reporter_id만. RLS + 칸 단위 GRANT로 status는 항상 'new').
// 사용자 세션으로 넣는다. 로그에는 단계와 DB 코드만 남긴다(신고 내용·사용자 ID를 남기지 않음).
import type { Db } from "@/lib/rpc/call";
import { reportSchema } from "./schema";
import { log } from "@/lib/log";

export type ReportResult = { kind: "sent" } | { kind: "failed"; key: "AUTH_REQUIRED" | "DEFAULT" };

export async function runReport(db: Db, input: unknown): Promise<ReportResult> {
  const { data: claims } = await db.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) return { kind: "failed", key: "AUTH_REQUIRED" };

  const parsed = reportSchema.safeParse(input);
  // 화면이 막는 경우(사유 없음, 너무 긴 입력, 나 자신)라 따로 문구를 두지 않는다
  if (!parsed.success || parsed.data.targetUserId === userId) return { kind: "failed", key: "DEFAULT" };

  const { reason, detail, slotId, targetUserId } = parsed.data;
  const { error } = await db.from("reports").insert({
    reporter_id: userId,
    reason,
    detail,
    slot_id: slotId,
    target_user_id: targetUserId,
  });
  if (error) {
    log.error("report", "insert failed", { code: error.code });
    return { kind: "failed", key: "DEFAULT" };
  }
  return { kind: "sent" };
}
