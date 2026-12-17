"use client";

import { Mars, NonBinary, Venus, type LucideIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import { ICON_PROPS } from "@/components/ui/icon";
import { flagEmoji } from "@/lib/onboarding/countries";
import { cn } from "@/lib/utils";

/**
 * 프로필 칩(05 6.4): 국기 + 국가 코드, first name, 연령대, 성별 아이콘, 방문 인증 횟수.
 * 데이터는 slot_roster 뷰의 값만 받는다(users를 직접 읽지 않는다).
 * 국기 이모지가 안 보이는 환경을 위해 국가 코드를 항상 글자로 함께 보인다.
 */
export type ProfileChipProps = {
  firstName: string | null;
  nationality: string | null;
  ageGroup: string | null;
  gender: string | null;
  verifiedVisits?: number;
  className?: string;
};

const AGE_KEYS: Record<string, "20s" | "30s" | "40s" | "50plus"> = {
  "20s": "20s",
  "30s": "30s",
  "40s": "40s",
  "50s+": "50plus",
};
const GENDER_ICONS: Record<string, LucideIcon> = { female: Venus, male: Mars, nonbinary: NonBinary };
const GENDER_KEYS = ["female", "male", "nonbinary"] as const;

export function ProfileChip({
  firstName,
  nationality,
  ageGroup,
  gender,
  verifiedVisits = 0,
  className,
}: ProfileChipProps) {
  const t = useTranslations("profile");
  const tOnboarding = useTranslations("onboarding");
  const locale = useLocale();
  const country = nationality && /^[A-Z]{2}$/.test(nationality) ? nationality : null;
  const countryName = country
    ? new Intl.DisplayNames([locale, "en"], { type: "region", fallback: "code" }).of(country)
    : null;
  const ageKey = ageGroup ? AGE_KEYS[ageGroup] : undefined;
  const GenderIcon = gender ? GENDER_ICONS[gender] : undefined;
  const genderKey = GENDER_KEYS.find((key) => key === gender);

  return (
    <span data-slot="profile-chip" className={cn("inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-body-sm text-ink", className)}>
      {country ? (
        <span className="inline-flex items-center gap-1">
          <span aria-hidden>{flagEmoji(country)}</span>
          <span aria-hidden className="text-label" data-testid="country-code">
            {country}
          </span>
          <span className="sr-only">{countryName}</span>
        </span>
      ) : null}
      <span className="text-label">{firstName?.trim() || t("fallbackName")}</span>
      {ageKey ? <span>{tOnboarding(`ageGroups.${ageKey}`)}</span> : null}
      {GenderIcon && genderKey ? (
        <span className="inline-flex items-center">
          <GenderIcon {...ICON_PROPS} className="size-4 text-muted-foreground" />
          <span className="sr-only">{tOnboarding(`genders.${genderKey}`)}</span>
        </span>
      ) : null}
      {verifiedVisits > 0 ? (
        <span className="text-muted-foreground">{t("verifiedVisits", { count: verifiedVisits })}</span>
      ) : null}
    </span>
  );
}
