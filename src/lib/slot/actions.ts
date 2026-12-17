"use server";

import { getLocale } from "next-intl/server";
import { z } from "zod";

import type { Locale } from "@/lib/i18n/routing";
import { rpcErrorMessage, type RpcErrorMessage } from "@/lib/rpc/messages";
import { errorDetails } from "@/lib/rpc/schemas";
import { joinSlot } from "@/lib/rpc/user";
import { createClient } from "@/lib/supabase/server";

/**
 * 카드에서 참여(join_slot, p_swap=false). 첫 참여 안내 시트·성공 토스트는 JT-208, 교체 실행은 JT-209에서 붙인다.
 * 결과는 화면 분기에 필요한 값만 돌려준다. DB 오류 문구는 넘기지 않는다.
 */
export type JoinActionResult =
  | { kind: "joined" }
  | { kind: "conflict"; conflictSlotId: string | null }
  | { kind: "failed"; message: RpcErrorMessage };

const slotIdSchema = z.guid();

export async function joinSlotAction(slotId: string): Promise<JoinActionResult> {
  const locale = (await getLocale()) as Locale;
  const parsed = slotIdSchema.safeParse(slotId);
  if (!parsed.success) return { kind: "failed", message: rpcErrorMessage({ ok: false, kind: "system" }, locale) };

  const db = await createClient();
  const outcome = await joinSlot(db, { p_slot_id: parsed.data, p_swap: false, p_share_social: false });
  if (outcome.ok) return { kind: "joined" };
  if (outcome.kind === "business" && outcome.code === "TIME_CONFLICT") {
    const details = errorDetails.TIME_CONFLICT.safeParse(outcome.details);
    return { kind: "conflict", conflictSlotId: details.success ? (details.data.conflict_slot_id ?? null) : null };
  }
  return { kind: "failed", message: rpcErrorMessage(outcome, locale) };
}
