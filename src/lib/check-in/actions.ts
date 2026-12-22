"use server";

import { getLocale } from "next-intl/server";
import { z } from "zod";

import type { Locale } from "@/lib/i18n/routing";
import { rpcErrorMessage } from "@/lib/rpc/messages";
import { createClient } from "@/lib/supabase/server";
import { runCodeCheckIn, type CodeCheckInResult } from "./code-flow";
import { runIssueCodeFlow, type IssueCodeResult } from "./issue-code";
import { runRedeemBenefit, type RedeemResult } from "./redeem";

const slotIdSchema = z.guid();

/** 호스트의 "Show check-in code" / "New code"(issue_checkin_code, JT-404). 재발급하면 이전 코드는 무효 */
export async function issueCheckinCodeAction(slotId: string): Promise<IssueCodeResult> {
  const locale = (await getLocale()) as Locale;
  const parsed = slotIdSchema.safeParse(slotId);
  if (!parsed.success) {
    const message = rpcErrorMessage({ ok: false, kind: "system" }, locale);
    return { kind: "failed", message: message.kind === "message" ? message : { kind: "message", key: "DEFAULT", values: {} } };
  }
  const db = await createClient();
  return runIssueCodeFlow(db, { slotId: parsed.data, locale });
}

/** 참가자의 체크인 코드 입력(check_in_with_code, JT-405). rate limit은 서버 흐름에서 RPC 전에 확인한다 */
export async function checkInWithCodeAction(slotId: string, code: string): Promise<CodeCheckInResult> {
  const locale = (await getLocale()) as Locale;
  const parsed = slotIdSchema.safeParse(slotId);
  if (!parsed.success || typeof code !== "string") {
    return { kind: "failed", message: { kind: "message", key: "DEFAULT", values: {} } };
  }
  const db = await createClient();
  return runCodeCheckIn(db, { slotId: parsed.data, code: code.trim(), locale });
}

/**
 * 혜택 사용 처리(JT-407, D-14). 참가자 화면의 "Show to staff"에서 직원이 장소 PIN을 넣는다.
 * PIN 검증·rate limit·redeem_benefit은 서버 흐름이 한다. PIN은 저장하거나 로그에 남기지 않는다.
 */
export async function redeemBenefitAction(slotId: string, benefitId: string, pin: string): Promise<RedeemResult> {
  if (!slotIdSchema.safeParse(slotId).success || !slotIdSchema.safeParse(benefitId).success || typeof pin !== "string") {
    return { kind: "failed", reason: "DEFAULT" };
  }
  const db = await createClient();
  return runRedeemBenefit(db, { slotId, benefitId, pin: pin.trim() });
}
