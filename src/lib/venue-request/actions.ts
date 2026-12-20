"use server";

import { getLocale } from "next-intl/server";

import type { Locale } from "@/lib/i18n/routing";
import { createClient } from "@/lib/supabase/server";
import { runCancelRequest, runRequestFlow, type CancelRequestResult, type RequestFlowResult } from "./flow";

/** 장소 요청 시트의 "Send request"(JT-701). 사용자 세션으로 request_venue_slot을 부른다 */
export async function requestPlaceAction(input: unknown): Promise<RequestFlowResult> {
  return runRequestFlow(await createClient(), input, (await getLocale()) as Locale);
}

/** My 요청 카드의 "Cancel request"(JT-702). 사용자 세션으로 cancel_venue_request를 부른다 */
export async function cancelRequestAction(requestId: unknown): Promise<CancelRequestResult> {
  return runCancelRequest(await createClient(), requestId, (await getLocale()) as Locale);
}
