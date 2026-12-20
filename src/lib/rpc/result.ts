// RPC 응답 파싱: 업무 오류(data.ok=false)와 시스템 오류(error, 형식 불일치, 네트워크)를 구분한다.
import type { PostgrestError } from "@supabase/supabase-js";
import { z } from "zod";
import { log } from "@/lib/log";
import { isRpcErrorCode, type RpcErrorCode } from "./codes";

export type RpcDetails = Record<string, unknown>;

export type RpcFailure =
  // 문서에 있는 업무 오류
  | { ok: false; kind: "business"; code: RpcErrorCode; details: RpcDetails }
  // 문서보다 SQL이 먼저 바뀐 경우: 기본 문구로 처리
  | { ok: false; kind: "unknown_code"; code: string; details: RpcDetails }
  // DB 예외, 권한 없음, 응답 형식 불일치, 네트워크 오류. 사용자에게는 기본 문구만
  | { ok: false; kind: "system" };

export type RpcOutcome<T> = { ok: true; data: T } | RpcFailure;

const failureSchema = z.looseObject({ ok: z.literal(false), code: z.string().min(1) });
const successSchema = z.looseObject({ ok: z.literal(true) });

export const SYSTEM_FAILURE: RpcFailure = Object.freeze({ ok: false, kind: "system" });

// 로그에는 RPC 이름과 SQLSTATE 같은 분류 값만 남긴다. DB 메시지에는 입력값(개인정보)이 섞일 수 있다.
// 사용자에게는 기본 문구만 보이고(kind: "system"), 상세는 서버 로그에만 남는다(JT-906).
export function reportRpcSystemError(rpc: string, reason: string, code?: string): void {
  log.error("rpc", "system error", { rpc, reason, code });
}

export function parseRpcResult<T>(
  rpc: string,
  response: { data: unknown; error: PostgrestError | null },
  okSchema: z.ZodType<T>,
): RpcOutcome<T> {
  if (response.error) {
    reportRpcSystemError(rpc, "postgrest", response.error.code || "unknown");
    return SYSTEM_FAILURE;
  }

  const failure = failureSchema.safeParse(response.data);
  if (failure.success) {
    const { code, ...rest } = failure.data;
    const details: RpcDetails = { ...rest };
    delete details.ok;
    if (isRpcErrorCode(code)) return { ok: false, kind: "business", code, details };
    log.warn("rpc", "unknown code", { rpc, code });
    return { ok: false, kind: "unknown_code", code, details };
  }

  if (successSchema.safeParse(response.data).success) {
    const payload = okSchema.safeParse(response.data);
    if (payload.success) return { ok: true, data: payload.data };
  }

  reportRpcSystemError(rpc, "response did not match the RpcResult schema");
  return SYSTEM_FAILURE;
}
