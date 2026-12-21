"use client";

import { useTranslations } from "next-intl";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { saveBenefitAction } from "@/lib/admin/actions";
import {
  BENEFIT_LOCALES,
  BENEFIT_REQUIRED_LOCALES,
  BENEFIT_TEXT_MAX,
  MIN_CHECKED_IN_MAX,
  MIN_CHECKED_IN_MIN,
  benefitInput,
  type BenefitLocale,
} from "@/lib/admin/venue-fields";
import { useRouter } from "@/lib/i18n/navigation";
import { useActionError } from "./use-action-error";
import { useHydrated } from "./use-hydrated";

export type BenefitFormValues = {
  text: Record<BenefitLocale, string>;
  minCheckedIn: string;
  validFrom: string;
  validTo: string;
  active: boolean;
};

export const EMPTY_BENEFIT: BenefitFormValues = {
  text: { en: "", ko: "", ja: "", zh: "" },
  minCheckedIn: "4",
  validFrom: "",
  validTo: "",
  active: true,
};

const RPC_CODES = ["NOT_OPERATOR", "VENUE_NOT_FOUND", "BENEFIT_NOT_FOUND"] as const;
const inputClass = "min-h-11 rounded-input border border-border-strong bg-surface px-3 py-2 text-body text-ink";
const isRequired = (locale: BenefitLocale) => (BENEFIT_REQUIRED_LOCALES as readonly string[]).includes(locale);

/**
 * 혜택 만들기·고치기(JT-807). 문구는 en·ko 필수, ja·zh 선택(비면 영어로 대체). 기간은 서울 날짜.
 * benefitId가 없으면 새 혜택이고, 저장하면 폼을 비운다.
 */
export function BenefitForm({
  venueId,
  benefitId,
  initial,
  title,
  children,
}: {
  venueId: string;
  benefitId?: string;
  initial: BenefitFormValues;
  title: string;
  /** 제목 아래에 보여 줄 내용(발급 현황 등) */
  children?: React.ReactNode;
}) {
  const t = useTranslations("admin.venues.benefits");
  const router = useRouter();
  const hydrated = useHydrated();
  const toast = useToast();
  const [values, setValues] = React.useState(initial);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const errorId = React.useId();
  const titleId = React.useId();
  const message = useActionError(RPC_CODES, t("invalid"));

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const input = {
      venueId,
      benefitId,
      text: values.text,
      minCheckedIn: Number(values.minCheckedIn),
      validFrom: values.validFrom,
      validTo: values.validTo,
      active: values.active,
    };
    if (!benefitInput.safeParse(input).success) {
      setError(t("invalid"));
      return;
    }
    setPending(true);
    setError(null);
    const result = await saveBenefitAction(input);
    setPending(false);
    if (!result.ok) {
      setError(message(result.code));
      return;
    }
    if (result.data.created) setValues(EMPTY_BENEFIT);
    toast.show({ message: result.data.created ? t("created") : t("saved") });
    router.refresh();
  };

  return (
    <form
      onSubmit={(event) => void submit(event)}
      noValidate
      className="flex flex-col gap-4 rounded-card border border-border bg-surface p-4"
      data-testid={benefitId ? "benefit-form" : "new-benefit-form"}
      data-hydrated={hydrated || undefined}
      data-benefit-id={benefitId}
      aria-labelledby={titleId}
      aria-describedby={error ? errorId : undefined}
    >
      <div className="flex flex-col gap-1">
        <h3 id={titleId} className="text-label text-ink">
          {title}
        </h3>
        {children}
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 md:grid-cols-2">
        {BENEFIT_LOCALES.map((locale) => (
          <label key={locale} className="flex flex-col gap-1">
            <span className="text-label text-ink">{t(`text.${locale}`)}</span>
            <input
              name={`text-${locale}`}
              lang={locale}
              required={isRequired(locale)}
              maxLength={BENEFIT_TEXT_MAX}
              value={values.text[locale]}
              onChange={(event) => setValues((prev) => ({ ...prev, text: { ...prev.text, [locale]: event.target.value } }))}
              className={inputClass}
            />
          </label>
        ))}
        <p className="text-caption text-muted-foreground md:col-span-2">{t("textHint", { max: BENEFIT_TEXT_MAX })}</p>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 md:grid-cols-3">
        <label className="flex flex-col gap-1">
          <span className="text-label text-ink">{t("minCheckedIn")}</span>
          <input
            name="minCheckedIn"
            type="number"
            min={MIN_CHECKED_IN_MIN}
            max={MIN_CHECKED_IN_MAX}
            required
            value={values.minCheckedIn}
            onChange={(event) => setValues((prev) => ({ ...prev, minCheckedIn: event.target.value }))}
            className={inputClass}
          />
          <span className="text-caption text-muted-foreground">{t("minCheckedInHint", { min: MIN_CHECKED_IN_MIN, max: MIN_CHECKED_IN_MAX })}</span>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-label text-ink">{t("validFrom")}</span>
          <input
            name="validFrom"
            type="date"
            value={values.validFrom}
            onChange={(event) => setValues((prev) => ({ ...prev, validFrom: event.target.value }))}
            className={inputClass}
          />
          <span className="text-caption text-muted-foreground">{t("validHint")}</span>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-label text-ink">{t("validTo")}</span>
          <input
            name="validTo"
            type="date"
            value={values.validTo}
            onChange={(event) => setValues((prev) => ({ ...prev, validTo: event.target.value }))}
            className={inputClass}
          />
        </label>
      </div>
      <label className="flex min-h-11 items-center gap-3 text-body text-ink">
        <input
          type="checkbox"
          name="active"
          checked={values.active}
          onChange={(event) => setValues((prev) => ({ ...prev, active: event.target.checked }))}
          className="size-5 shrink-0 accent-primary"
        />
        {t("active")}
      </label>
      {error ? (
        <p id={errorId} className="text-body-sm text-danger-600" role="alert">
          {error}
        </p>
      ) : null}
      <Button type="submit" variant={benefitId ? "secondary" : "primary"} pending={pending} className="self-start">
        {benefitId ? t("submitUpdate") : t("submitCreate")}
      </Button>
    </form>
  );
}
