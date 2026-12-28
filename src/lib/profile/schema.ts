import { z } from "zod";

import { LANGUAGES } from "@/lib/onboarding/schema";

/** 내 프로필 수정 입력(JT-505). 표시 이름 규칙은 온보딩과 함께 쓴다 */
export { DISPLAY_NAME_MAX, displayNameError, displayNameSchema, type DisplayNameError } from "./display-name";

export const languagesSchema = z
  .array(z.enum(LANGUAGES), { error: "languages" })
  .min(1, { error: "languages" })
  .refine((list) => new Set(list).size === list.length, { error: "languages" });
