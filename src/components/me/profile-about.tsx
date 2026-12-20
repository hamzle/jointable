import { Info } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";

import { ICON_PROPS } from "@/components/ui/icon";
import { flagEmoji } from "@/lib/onboarding/countries";
import type { MyProfile } from "@/lib/profile/flow";

const AGE_KEYS: Record<string, "20s" | "30s" | "40s" | "50plus"> = {
  "20s": "20s",
  "30s": "30s",
  "40s": "40s",
  "50s+": "50plus",
};
const GENDER_KEYS = ["female", "male", "nonbinary", "undisclosed"] as const;

/**
 * 읽기 전용 프로필(JT-505): 국적, 연령대, 성별. 수정 컨트롤 없이 "고객지원으로 변경" 안내만 둔다.
 * 성별은 Women Only 자격과 이어져 있어 사용자가 직접 바꿀 수 없다(BR, 02 7절).
 * 국기 이모지가 안 보이는 환경을 위해 국가 코드를 함께 쓴다.
 */
export async function ProfileAbout({
  profile,
  supportHref,
}: {
  profile: Pick<MyProfile, "nationality" | "ageGroup" | "gender">;
  supportHref: string | null;
}) {
  const t = await getTranslations("me");
  const tOnboarding = await getTranslations("onboarding");
  const locale = await getLocale();

  const country = profile.nationality && /^[A-Z]{2}$/.test(profile.nationality) ? profile.nationality : null;
  const countryName = country
    ? new Intl.DisplayNames([locale, "en"], { type: "region", fallback: "code" }).of(country)
    : null;
  const ageKey = profile.ageGroup ? AGE_KEYS[profile.ageGroup] : undefined;
  const genderKey = GENDER_KEYS.find((key) => key === profile.gender);
  const notSet = t("notSet");

  return (
    <section aria-labelledby="me-about-title" className="flex flex-col gap-3 rounded-card border border-border bg-surface p-4">
      <h2 id="me-about-title" className="text-title text-ink">
        {t("aboutTitle")}
      </h2>
      <dl className="flex flex-col gap-2 text-body">
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">{tOnboarding("country")}</dt>
          <dd className="text-right text-ink" data-testid="me-country">
            {country ? (
              <>
                <span aria-hidden>{flagEmoji(country)} </span>
                {countryName} ({country})
              </>
            ) : (
              notSet
            )}
          </dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">{tOnboarding("ageGroup")}</dt>
          <dd className="text-right text-ink">{ageKey ? tOnboarding(`ageGroups.${ageKey}`) : notSet}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">{tOnboarding("gender")}</dt>
          <dd className="text-right text-ink" data-testid="me-gender">
            {genderKey ? tOnboarding(`genders.${genderKey}`) : notSet}
          </dd>
        </div>
      </dl>
      <p className="flex gap-2 text-caption text-muted-foreground" data-testid="me-support-note">
        <Info {...ICON_PROPS} className="mt-0.5 size-4 shrink-0" />
        <span>
          {t("supportNote")}{" "}
          {supportHref ? (
            <a href={supportHref} className="text-indigo-600 underline underline-offset-4">
              {t("supportLink")}
            </a>
          ) : null}
        </span>
      </p>
    </section>
  );
}
