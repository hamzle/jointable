"use server";

import { getLocale } from "next-intl/server";
import { z } from "zod";

import type { Locale } from "@/lib/i18n/routing";
import { rpcErrorMessage } from "@/lib/rpc/messages";
import { createClient } from "@/lib/supabase/server";
import { runCodeCheckIn, type CodeCheckInResult } from "./code-flow";
import { runIssueCodeFlow, type IssueCodeResult } from "./issue-code";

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
