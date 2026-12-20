import "server-only";

import { z } from "zod";

import type { Locale } from "@/lib/i18n/routing";
import type { Db } from "@/lib/rpc/call";
import { rpcErrorMessage, type RpcMessageKey, type RpcMessageValues } from "@/lib/rpc/messages";
import { cancelVenueRequest, requestVenueSlot } from "@/lib/rpc/user";
import { requestErrors, requestInputSchema, toRequestArgs, type RequestErrorKey, type RequestField } from "./schema";

/**
 * 장소 요청 보내기(04 S4b, 02 2.11, JT-701). 입력을 Zod로 먼저 막고 request_venue_slot을 부른다.
 * 실패 코드는 errors.rpc.<CODE> 문구로 바꾸고, 문구를 보일 자리를 정한다.
 * - REQUEST_TOO_SOON·START_TOO_FAR: 시간 입력 옆
 * - TOO_MANY_REQUESTS: 요청 목록(/my) 링크와 함께
 * - NON_PARTNER_NOT_ALLOWED·CATEGORY_DISABLED: 진입할 수 없다는 안내 화면
 * - HOST_VERIFICATION_REQUIRED: 호스트 인증 게이트
 */
export type RequestMessage = { key: RpcMessageKey; values: RpcMessageValues };

export type RequestFlowResult =
  | { kind: "sent"; requestId: string }
  | { kind: "signedOut" }
  | { kind: "hostGate" }
  | { kind: "notAllowed"; message: RequestMessage }
  | { kind: "invalid"; errors: Partial<Record<RequestField, RequestErrorKey>> }
  | { kind: "failed"; field: "start" | "form" | "tooMany"; message: RequestMessage };

const DEFAULT: RequestMessage = { key: "DEFAULT", values: {} };
const requestIdSchema = z.guid();

export async function runRequestFlow(db: Db, input: unknown, locale: Locale): Promise<RequestFlowResult> {
  const parsed = requestInputSchema.safeParse(input);
  if (!parsed.success) {
    const errors = requestErrors(input);
    // 카테고리 형식이 틀린 경우(주소를 고친 경우)만 필드 오류가 없다
    return Object.keys(errors).length
      ? { kind: "invalid", errors }
      : { kind: "notAllowed", message: { key: "NON_PARTNER_NOT_ALLOWED", values: {} } };
  }

  const outcome = await requestVenueSlot(db, toRequestArgs(parsed.data));
  if (outcome.ok) return { kind: "sent", requestId: outcome.data.request_id };

  const mapped = rpcErrorMessage(outcome, locale);
  const message: RequestMessage = mapped.kind === "message" ? { key: mapped.key, values: mapped.values } : DEFAULT;
  if (outcome.kind !== "business") return { kind: "failed", field: "form", message: DEFAULT };
  switch (outcome.code) {
    case "AUTH_REQUIRED":
      return { kind: "signedOut" };
    case "HOST_VERIFICATION_REQUIRED":
      return { kind: "hostGate" };
    case "NON_PARTNER_NOT_ALLOWED":
    case "CATEGORY_DISABLED":
      return { kind: "notAllowed", message };
    case "REQUEST_TOO_SOON":
    case "START_TOO_FAR":
      return { kind: "failed", field: "start", message };
    case "TOO_MANY_REQUESTS":
      return { kind: "failed", field: "tooMany", message };
    default:
      return { kind: "failed", field: "form", message };
  }
}

export type CancelRequestResult =
  | { kind: "cancelled" }
  | { kind: "signedOut" }
  | { kind: "failed"; message: RequestMessage };

/** 요청 취소(02 2.12, JT-702). 미사용 상태에서만 된다(REQUEST_NOT_CANCELLABLE) */
export async function runCancelRequest(db: Db, requestId: unknown, locale: Locale): Promise<CancelRequestResult> {
  const parsed = requestIdSchema.safeParse(requestId);
  if (!parsed.success) return { kind: "failed", message: { key: "REQUEST_NOT_FOUND", values: {} } };
  const outcome = await cancelVenueRequest(db, { p_request_id: parsed.data });
  if (outcome.ok) return { kind: "cancelled" };
  if (outcome.kind === "business" && outcome.code === "AUTH_REQUIRED") return { kind: "signedOut" };
  const mapped = rpcErrorMessage(outcome, locale);
  return { kind: "failed", message: mapped.kind === "message" ? { key: mapped.key, values: mapped.values } : DEFAULT };
}
