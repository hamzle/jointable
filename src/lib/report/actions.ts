"use server";

import { createClient } from "@/lib/supabase/server";
import { runReport, type ReportResult } from "./flow";

/** 신고 보내기(04 S8, JT-602). 입력 검증과 쓰기는 서버 흐름이 한다 */
export async function submitReportAction(input: unknown): Promise<ReportResult> {
  return runReport(await createClient(), input);
}
