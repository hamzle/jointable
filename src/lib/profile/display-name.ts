import { z } from "zod";

/**
 * 표시 이름 규칙(JT-103 온보딩, JT-505 내 프로필). users 테이블 CHECK(users_display_name_valid)와 같다.
 * 앞뒤 공백 제거 후 1~30자, 제어 문자 없음. 다른 사람에게는 first name만 보인다.
 */
export const DISPLAY_NAME_MAX = 30;

// 제어 문자(개행·탭 포함). DB CHECK의 [[:cntrl:]]와 같은 범위
const CONTROL_CHARS = /\p{Cc}/u;

export const displayNameSchema = z
  .string({ error: "required" })
  .trim()
  .min(1, { error: "required" })
  .refine((value) => [...value].length <= DISPLAY_NAME_MAX, { error: "tooLong" })
  .refine((value) => !CONTROL_CHARS.test(value), { error: "invalid" });
export type DisplayNameError = "required" | "tooLong" | "invalid";

/** 검사 실패 사유(메시지 키). 통과하면 null */
export function displayNameError(value: unknown): DisplayNameError | null {
  const parsed = displayNameSchema.safeParse(value);
  if (parsed.success) return null;
  const message = parsed.error.issues[0]?.message;
  return message === "tooLong" || message === "invalid" ? message : "required";
}

/**
 * 로그인 계정(Google, Apple)이 준 이름. 온보딩 입력을 미리 채울 때 쓴다. 이메일 코드 가입처럼 없으면 빈 문자열.
 * 고르는 순서와 정리 방식은 가입 트리거(handle_new_user, normalize_display_name)와 같다.
 */
export function accountDisplayName(metadata: Record<string, unknown> | null | undefined): string {
  const raw = metadata?.full_name || metadata?.name;
  if (typeof raw !== "string") return "";
  const clean = raw.replace(/[\p{Cc}\s]+/gu, " ").trim();
  return [...clean].slice(0, DISPLAY_NAME_MAX).join("").trim();
}
