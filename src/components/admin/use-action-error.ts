"use client";

import { useTranslations } from "next-intl";

import type { OperatorActionCode } from "@/lib/admin/guard";
import type { MessageCode } from "@/lib/rpc/codes";

/**
 * 운영자 Action 실패 코드 → 문구(JT-807). 화면마다 보여 줄 RPC 코드만 넘긴다. 나머지는 일반 오류 문구다.
 * INVALID_INPUT은 폼마다 무엇을 고칠지 다르므로 invalid 문구를 따로 받는다.
 */
export function useActionError(rpcCodes: readonly MessageCode[], invalid: string) {
  const tErrors = useTranslations("errors");
  const tAdmin = useTranslations("admin");
  return (code: OperatorActionCode): string => {
    if (code === "FORBIDDEN" || code === "SYSTEM") return tAdmin(`errors.${code}`);
    if (code === "INVALID_INPUT") return invalid;
    if ((rpcCodes as readonly string[]).includes(code)) return tErrors(`rpc.${code as MessageCode}`);
    return tErrors("rpc.DEFAULT");
  };
}
