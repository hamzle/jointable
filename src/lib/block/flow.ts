import "server-only";
// 차단과 해제(02 7절: blocks INSERT/DELETE, 본인 blocker_id만, RLS).
// 사용자 세션으로 쓴다. 로그에는 단계와 DB 코드만 남긴다(사용자 ID를 남기지 않음).
// 상대에게는 아무것도 알리지 않는다(04 S8). 합류 차단은 join_slot이 NOT_AVAILABLE로 처리한다(01 BR-10).
import { z } from "zod";

import type { Db } from "@/lib/rpc/call";
import { log } from "@/lib/log";

export type BlockResult = { kind: "done" } | { kind: "failed"; key: "AUTH_REQUIRED" | "DEFAULT" };

const targetSchema = z.guid();
const UNIQUE_VIOLATION = "23505";

async function viewer(db: Db): Promise<string | null> {
  const { data: claims } = await db.auth.getClaims();
  return claims?.claims.sub ?? null;
}

export async function runBlock(db: Db, target: unknown): Promise<BlockResult> {
  const userId = await viewer(db);
  if (!userId) return { kind: "failed", key: "AUTH_REQUIRED" };
  const parsed = targetSchema.safeParse(target);
  // 화면이 막는 경우(나 자신, 잘못된 ID)라 따로 문구를 두지 않는다
  if (!parsed.success || parsed.data === userId) return { kind: "failed", key: "DEFAULT" };

  const { error } = await db.from("blocks").insert({ blocker_id: userId, blocked_id: parsed.data });
  // 이미 차단했으면 원하는 상태라 성공으로 본다
  if (error && error.code !== UNIQUE_VIOLATION) {
    log.error("block", "insert failed", { code: error.code });
    return { kind: "failed", key: "DEFAULT" };
  }
  return { kind: "done" };
}

export async function runUnblock(db: Db, target: unknown): Promise<BlockResult> {
  const userId = await viewer(db);
  if (!userId) return { kind: "failed", key: "AUTH_REQUIRED" };
  const parsed = targetSchema.safeParse(target);
  if (!parsed.success) return { kind: "failed", key: "DEFAULT" };

  // 이미 해제된 행이면 지울 것이 없을 뿐이다
  const { error } = await db.from("blocks").delete().eq("blocker_id", userId).eq("blocked_id", parsed.data);
  if (error) {
    log.error("block", "delete failed", { code: error.code });
    return { kind: "failed", key: "DEFAULT" };
  }
  return { kind: "done" };
}
