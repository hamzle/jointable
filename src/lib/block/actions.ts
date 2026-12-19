"use server";

import { createClient } from "@/lib/supabase/server";
import { runBlock, runUnblock, type BlockResult } from "./flow";

/** 차단(04 S8, JT-603). 신고 완료 후 확인 시트에서 부른다 */
export async function blockUserAction(userId: unknown): Promise<BlockResult> {
  return runBlock(await createClient(), userId);
}

/** 차단 해제(/me/blocks) */
export async function unblockUserAction(userId: unknown): Promise<BlockResult> {
  return runUnblock(await createClient(), userId);
}
