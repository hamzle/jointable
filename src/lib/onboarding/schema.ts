import { z } from "zod";
import { displayNameSchema } from "@/lib/profile/display-name";
import { COUNTRY_CODES } from "./countries";

/**
 * 온보딩 1단계 입력(04 S1, 02 2.1). 값 범위는 users 테이블 CHECK와 같다.
 * 클라이언트에서 먼저 검사해 범위 밖 값이면 RPC를 부르지 않는다. 최종 판단은 complete_onboarding이 한다.
 */
export const AGE_GROUPS = ["20s", "30s", "40s", "50s+"] as const;
export const GENDERS = ["female", "male", "nonbinary", "undisclosed"] as const;
/** 사용 언어 칩. 저장 값은 대문자 코드(02 create_slot의 main_language와 같은 형식) */
export const LANGUAGES = ["EN", "KO", "JA", "ZH", "ES", "FR", "DE", "VI"] as const;

export const onboardingSchema = z.object({
  displayName: displayNameSchema,
  nationality: z.enum(COUNTRY_CODES, { error: "country" }),
  ageGroup: z.enum(AGE_GROUPS, { error: "ageGroup" }),
  gender: z.enum(GENDERS, { error: "gender" }),
  languages: z
    .array(z.enum(LANGUAGES), { error: "languages" })
    .min(1, { error: "languages" })
    .refine((list) => new Set(list).size === list.length, { error: "languages" }),
  adultConfirmed: z.literal(true, { error: "consent" }),
  acceptTerms: z.literal(true, { error: "consent" }),
  acceptPrivacy: z.literal(true, { error: "consent" }),
});
export type OnboardingInput = z.infer<typeof onboardingSchema>;
export type OnboardingField = keyof OnboardingInput;

export function toCompleteOnboardingArgs(input: OnboardingInput) {
  return {
    p_nationality: input.nationality,
    p_age_group: input.ageGroup,
    p_gender: input.gender,
    p_languages: [...input.languages],
    p_adult_confirmed: input.adultConfirmed,
    p_accept_terms: input.acceptTerms,
    p_accept_privacy: input.acceptPrivacy,
    p_display_name: input.displayName,
  };
}
