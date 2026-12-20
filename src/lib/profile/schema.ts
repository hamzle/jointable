import { z } from "zod";

import { LANGUAGES } from "@/lib/onboarding/schema";

/**
 * 내 프로필 수정 입력(JT-505). 값 범위는 users 테이블 CHECK(users_display_name_valid)와 같다.
 * 표시 이름: 앞뒤 공백 제거 후 1~30자, 제어 문자 없음. 다른 사람에게는 first name만 보인다.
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

export const languagesSchema = z
  .array(z.enum(LANGUAGES), { error: "languages" })
  .min(1, { error: "languages" })
  .refine((list) => new Set(list).size === list.length, { error: "languages" });

/** 검사 실패 사유(메시지 키). 통과하면 null */
export function displayNameError(value: unknown): DisplayNameError | null {
  const parsed = displayNameSchema.safeParse(value);
  if (parsed.success) return null;
  const message = parsed.error.issues[0]?.message;
  return message === "tooLong" || message === "invalid" ? message : "required";
}
