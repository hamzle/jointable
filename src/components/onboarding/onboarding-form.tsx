"use client";

import { Info } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { FilterChips } from "@/components/ui/filter-chips";
import { ICON_PROPS } from "@/components/ui/icon";
import type { Locale } from "@/lib/i18n/routing";
import type { CountryCode } from "@/lib/onboarding/countries";
import {
  AGE_GROUPS,
  GENDERS,
  LANGUAGES,
  onboardingSchema,
  toCompleteOnboardingArgs,
  type OnboardingField,
} from "@/lib/onboarding/schema";
import {
  accountDisplayName,
  DISPLAY_NAME_MAX,
  displayNameError,
  type DisplayNameError,
} from "@/lib/profile/display-name";
import { rpcErrorMessage } from "@/lib/rpc/messages";
import { completeOnboarding } from "@/lib/rpc/user";
import { createClient } from "@/lib/supabase/client";
import { LegalReader } from "@/components/legal/legal-reader";
import { CountryCombobox } from "./country-combobox";

type ErrorKey = "country" | "ageGroup" | "gender" | "languages";
const FIELD_ERROR: Partial<Record<OnboardingField, ErrorKey>> = {
  nationality: "country",
  ageGroup: "ageGroup",
  gender: "gender",
  languages: "languages",
};

const CHOICE_CLASS =
  "inline-flex h-11 cursor-pointer items-center rounded-chip border border-border bg-surface px-4 text-label text-ink has-checked:border-soju-700 has-checked:bg-soju-100 has-checked:text-soju-700 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-(--jt-focus)";

/**
 * 온보딩 1단계(04 S1, 02 2.1). Zod로 먼저 검사하고 통과해야 complete_onboarding을 부른다.
 * 이미 온보딩한 사용자(ALREADY_ONBOARDED)는 오류 없이 다음으로 넘어간다.
 */
/** completed: 이번에 온보딩함(다음은 SNS 단계). alreadyOnboarded: 이미 했음(SNS 단계 없이 진행) */
export type OnboardingResult = "completed" | "alreadyOnboarded";

export function OnboardingForm({ onComplete }: { onComplete: (result: OnboardingResult) => Promise<void> | void }) {
  const t = useTranslations("onboarding");
  const tMe = useTranslations("me");
  const tErrors = useTranslations("errors");
  const locale = useLocale() as Locale;
  const id = React.useId();

  // null: 아직 고치지 않음(로그인 계정의 이름을 보인다)
  const [typedName, setTypedName] = React.useState<string | null>(null);
  const [accountName, setAccountName] = React.useState("");
  const [nameError, setNameError] = React.useState<DisplayNameError | null>(null);
  const [nationality, setNationality] = React.useState<CountryCode | null>(null);
  const [ageGroup, setAgeGroup] = React.useState<string | null>(null);
  const [gender, setGender] = React.useState<string | null>(null);
  const [languages, setLanguages] = React.useState<string[]>([]);
  const [adult, setAdult] = React.useState(false);
  const [terms, setTerms] = React.useState(false);
  const [privacy, setPrivacy] = React.useState(false);
  const [errors, setErrors] = React.useState<Partial<Record<ErrorKey, boolean>>>({});
  const [submitError, setSubmitError] = React.useState<string | null>(null);

  // Google·Apple 계정의 이름을 미리 채운다. 읽지 못하면 빈 칸으로 두고 직접 입력받는다
  React.useEffect(() => {
    let active = true;
    createClient()
      .auth.getSession()
      .then(({ data }) => {
        if (active) setAccountName(accountDisplayName(data.session?.user.user_metadata));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const displayName = typedName ?? accountName;
  const consentsMissing = !(adult && terms && privacy);
  const ids = {
    name: `${id}-name`,
    nameHint: `${id}-name-hint`,
    nameError: `${id}-name-error`,
    country: `${id}-country`,
    countryError: `${id}-country-error`,
    ageGroupError: `${id}-age-error`,
    genderError: `${id}-gender-error`,
    genderNote: `${id}-gender-note`,
    languagesError: `${id}-languages-error`,
    consentReason: `${id}-consent-reason`,
    submitError: `${id}-submit-error`,
  };

  async function submit() {
    if (consentsMissing) return;
    const parsed = onboardingSchema.safeParse({
      displayName,
      nationality,
      ageGroup,
      gender,
      languages,
      adultConfirmed: adult,
      acceptTerms: terms,
      acceptPrivacy: privacy,
    });
    if (!parsed.success) {
      const next: Partial<Record<ErrorKey, boolean>> = {};
      for (const issue of parsed.error.issues) {
        const key = FIELD_ERROR[issue.path[0] as OnboardingField];
        if (key) next[key] = true;
      }
      setErrors(next);
      setNameError(displayNameError(displayName));
      setSubmitError(null);
      return;
    }
    setErrors({});
    setNameError(null);
    const outcome = await completeOnboarding(createClient(), toCompleteOnboardingArgs(parsed.data));
    if (outcome.ok || (outcome.kind === "business" && outcome.code === "ALREADY_ONBOARDED")) {
      setSubmitError(null);
      await onComplete(outcome.ok ? "completed" : "alreadyOnboarded");
      return;
    }
    const message = rpcErrorMessage(outcome, locale);
    setSubmitError(message.kind === "message" ? tErrors(`rpc.${message.key}`, message.values) : tErrors("rpc.DEFAULT"));
  }

  const fieldError = (key: ErrorKey, errorId: string) =>
    errors[key] ? (
      <p id={errorId} className="text-caption text-destructive">
        {t(`errors.${key}`)}
      </p>
    ) : null;

  return (
    <form className="flex flex-col gap-6" noValidate onSubmit={(event) => event.preventDefault()}>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={ids.name} className="text-label text-ink">
          {t("name")}
        </label>
        <input
          id={ids.name}
          type="text"
          name="displayName"
          autoComplete="name"
          maxLength={DISPLAY_NAME_MAX + 10}
          value={displayName}
          onChange={(event) => {
            setTypedName(event.target.value);
            setNameError(null);
          }}
          aria-invalid={nameError ? true : undefined}
          aria-describedby={nameError ? `${ids.nameHint} ${ids.nameError}` : ids.nameHint}
          className="h-12 w-full rounded-input border border-border-strong bg-surface px-4 text-body text-ink aria-invalid:border-destructive"
        />
        <p id={ids.nameHint} className="text-caption text-muted-foreground">
          {tMe("nameHint", { max: DISPLAY_NAME_MAX })}
        </p>
        {nameError ? (
          <p id={ids.nameError} className="text-caption text-destructive">
            {tMe(`nameErrors.${nameError}`, { max: DISPLAY_NAME_MAX })}
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor={ids.country} className="text-label text-ink">
          {t("country")}
        </label>
        <CountryCombobox
          id={ids.country}
          value={nationality}
          onChange={(code) => {
            setNationality(code);
            if (code) setErrors((e) => ({ ...e, country: false }));
          }}
          invalid={Boolean(errors.country)}
          describedBy={errors.country ? ids.countryError : undefined}
          noResults={t("countryNoResults")}
        />
        {fieldError("country", ids.countryError)}
      </div>

      <fieldset
        className="flex flex-col gap-2"
        aria-describedby={errors.ageGroup ? ids.ageGroupError : undefined}
      >
        <legend className="mb-2 text-label text-ink">{t("ageGroup")}</legend>
        <div className="flex flex-wrap gap-2">
          {AGE_GROUPS.map((value) => (
            <label key={value} className={CHOICE_CLASS}>
              <input
                type="radio"
                name={`${id}-age`}
                value={value}
                checked={ageGroup === value}
                onChange={() => {
                  setAgeGroup(value);
                  setErrors((e) => ({ ...e, ageGroup: false }));
                }}
                className="sr-only"
              />
              {t(`ageGroups.${value === "50s+" ? "50plus" : value}`)}
            </label>
          ))}
        </div>
        {fieldError("ageGroup", ids.ageGroupError)}
      </fieldset>

      <fieldset
        className="flex flex-col gap-2"
        aria-describedby={[ids.genderNote, errors.gender ? ids.genderError : null].filter(Boolean).join(" ")}
      >
        <legend className="mb-2 text-label text-ink">{t("gender")}</legend>
        <div className="flex flex-wrap gap-2">
          {GENDERS.map((value) => (
            <label key={value} className={CHOICE_CLASS}>
              <input
                type="radio"
                name={`${id}-gender`}
                value={value}
                checked={gender === value}
                onChange={() => {
                  setGender(value);
                  setErrors((e) => ({ ...e, gender: false }));
                }}
                className="sr-only"
              />
              {t(`genders.${value}`)}
            </label>
          ))}
        </div>
        {fieldError("gender", ids.genderError)}
        <p id={ids.genderNote} className="flex gap-2 text-caption text-muted-foreground">
          <Info {...ICON_PROPS} className="mt-0.5 size-4 shrink-0" />
          {t("genderNote")}
        </p>
      </fieldset>

      <div className="flex flex-col gap-2">
        <p className="text-label text-ink" aria-hidden>
          {t("languages")}
        </p>
        <FilterChips
          label={t("languages")}
          options={LANGUAGES.map((code) => ({ value: code, label: t(`languageNames.${code}`) }))}
          selected={languages}
          onToggle={(value) => {
            setLanguages((list) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]));
            setErrors((e) => ({ ...e, languages: false }));
          }}
        />
        {fieldError("languages", ids.languagesError)}
      </div>

      <div className="flex flex-col gap-1">
        {(
          [
            ["adult", adult, setAdult],
            ["terms", terms, setTerms],
            ["privacy", privacy, setPrivacy],
          ] as const
        ).map(([key, checked, set]) => (
          <div key={key} className="flex flex-col">
            <label className="flex min-h-11 cursor-pointer items-center gap-3 text-body text-ink">
              <input
                type="checkbox"
                checked={checked}
                onChange={(event) => set(event.target.checked)}
                className="size-5 shrink-0 accent-(--jt-soju-700)"
              />
              {t(`consents.${key}`)}
            </label>
            {/* 동의하기 전에 본문을 시트 안에서 펼쳐 읽는다 */}
            {key === "adult" ? null : <LegalReader doc={key} />}
          </div>
        ))}
      </div>

      <div className="flex flex-col gap-2">
        {consentsMissing ? (
          <p id={ids.consentReason} className="text-caption text-muted-foreground">
            {t("consentReason")}
          </p>
        ) : null}
        {submitError ? (
          <p id={ids.submitError} role="alert" className="text-caption text-destructive">
            {submitError}
          </p>
        ) : null}
        <Button
          type="submit"
          aria-disabled={consentsMissing || undefined}
          aria-describedby={consentsMissing ? ids.consentReason : submitError ? ids.submitError : undefined}
          className="w-full"
          onClick={submit}
        >
          {t("continue")}
        </Button>
      </div>
    </form>
  );
}
