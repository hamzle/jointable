"use server";

import { getLocale } from "next-intl/server";
import { z } from "zod";

import type { Locale } from "@/lib/i18n/routing";
import { rpcErrorMessage } from "@/lib/rpc/messages";
import { createClient } from "@/lib/supabase/server";
import { runJoinFlow, type JoinFlowResult } from "./join";

/** 카드·상세·로그인 후 재개에서 쓰는 참여(join_slot, p_swap=false). 교체 실행은 JT-209. */
export type JoinActionResult = JoinFlowResult;

const slotIdSchema = z.guid();

export async function joinSlotAction(
  slotId: string,
  options: { safetyConfirmed?: boolean } = {},
): Promise<JoinActionResult> {
  const locale = (await getLocale()) as Locale;
  const parsed = slotIdSchema.safeParse(slotId);
  if (!parsed.success)
    return {
      kind: "failed",
      message: rpcErrorMessage({ ok: false, kind: "system" }, locale),
    };
  const db = await createClient();
  return runJoinFlow(db, {
    slotId: parsed.data,
    locale,
    safetyConfirmed: options.safetyConfirmed === true,
  });
}
