"use server";

import { getLocale } from "next-intl/server";
import { z } from "zod";

import type { Locale } from "@/lib/i18n/routing";
import { rpcErrorMessage } from "@/lib/rpc/messages";
import { createClient } from "@/lib/supabase/server";
import { runCreateFlow, type CreateFlowResult } from "./create";
import { createInputSchema } from "./create-form";
import { runJoinFlow, type JoinFlowResult } from "./join";
import { runLeaveFlow, type LeaveFlowResult } from "./leave";
import { runShareFlow, type ShareFlowResult } from "./sharing";

/** 카드·상세·로그인 후 재개에서 쓰는 참여(join_slot). swap=true는 교체 대화상자의 "Swap and join"(JT-209). */
export type JoinActionResult = JoinFlowResult;

const slotIdSchema = z.guid();

export async function joinSlotAction(
  slotId: string,
  options: { safetyConfirmed?: boolean; swap?: boolean; shareSocial?: boolean } = {},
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
    swap: options.swap === true,
    shareSocial: options.shareSocial === true,
  });
}

/** 상세의 "Leave this table" 확인 후 호출(leave_slot, JT-210) */
export async function leaveSlotAction(slotId: string): Promise<LeaveFlowResult> {
  const locale = (await getLocale()) as Locale;
  const parsed = slotIdSchema.safeParse(slotId);
  if (!parsed.success) return { kind: "failed", message: rpcErrorMessage({ ok: false, kind: "system" }, locale) };
  const db = await createClient();
  return runLeaveFlow(db, { slotId: parsed.data, locale });
}

/** 참여 후 상세의 공개 토글(set_social_sharing, JT-211) */
export async function setSocialSharingAction(slotId: string, share: boolean): Promise<ShareFlowResult> {
  const locale = (await getLocale()) as Locale;
  const parsed = slotIdSchema.safeParse(slotId);
  if (!parsed.success || typeof share !== "boolean")
    return { kind: "failed", message: rpcErrorMessage({ ok: false, kind: "system" }, locale) };
  const db = await createClient();
  return runShareFlow(db, { slotId: parsed.data, share, locale });
}

/** 개설 5단계의 "Host this table"(create_slot, JT-305). 형식이 틀리면 RPC를 부르지 않는다 */
export async function createSlotAction(input: unknown): Promise<CreateFlowResult> {
  const locale = (await getLocale()) as Locale;
  const parsed = createInputSchema.safeParse(input);
  if (!parsed.success)
    return { kind: "failed", step: 5, field: "form", message: rpcErrorMessage({ ok: false, kind: "system" }, locale) };
  const db = await createClient();
  return runCreateFlow(db, { input: parsed.data, locale });
}
