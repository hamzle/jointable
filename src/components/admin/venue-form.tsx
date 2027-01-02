"use client";

import { useLocale, useTranslations } from "next-intl";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { saveVenueAction } from "@/lib/admin/actions";
import {
  MAX_CONCURRENT_MAX,
  MAX_CONCURRENT_MIN,
  VENUE_ADDRESS_MAX,
  VENUE_NAME_MAX,
  PARTNER_VENUE_TYPES,
  VENUE_URL_MAX,
  venueInput,
  type PartnerVenueType,
} from "@/lib/admin/venue-fields";
import type { AreaOption } from "@/lib/admin/venues";
import { useRouter } from "@/lib/i18n/navigation";
import { useActionError } from "./use-action-error";
import { useHydrated } from "./use-hydrated";

export type VenueFormValues = {
  nameKo: string;
  nameEn: string;
  venueType: PartnerVenueType;
  areaCode: string;
  address: string;
  latitude: string;
  longitude: string;
  officialUrl: string;
  maxConcurrentSlots: string;
  active: boolean;
};

const RPC_CODES = ["NOT_OPERATOR", "VENUE_NOT_FOUND"] as const;

const inputClass = "min-h-11 rounded-input border border-border-strong bg-surface px-3 py-2 text-body text-ink";

/**
 * 제휴 장소 만들기·고치기 폼(JT-807). venueId가 없으면 새로 만들고 상세 화면으로 간다.
 * 숨기면(active 끔) 끝나지 않은 모임이 있을 때 그대로 진행된다고 알린다. 최종 검증은 DB(admin_save_venue)가 한다.
 */
export function VenueForm({ venueId, initial, areas }: { venueId?: string; initial: VenueFormValues; areas: AreaOption[] }) {
  const t = useTranslations("admin.venues");
  const locale = useLocale();
  const router = useRouter();
  const hydrated = useHydrated();
  const toast = useToast();
  const [values, setValues] = React.useState(initial);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const errorId = React.useId();
  const message = useActionError(RPC_CODES, t("form.invalid"));
  const set = <K extends keyof VenueFormValues>(key: K) => (value: VenueFormValues[K]) => setValues((prev) => ({ ...prev, [key]: value }));

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const input = {
      venueId,
      nameKo: values.nameKo,
      nameEn: values.nameEn,
      venueType: values.venueType,
      areaCode: values.areaCode,
      address: values.address,
      latitude: Number(values.latitude.trim() === "" ? Number.NaN : values.latitude),
      longitude: Number(values.longitude.trim() === "" ? Number.NaN : values.longitude),
      officialUrl: values.officialUrl,
      maxConcurrentSlots: Number(values.maxConcurrentSlots),
      active: values.active,
    };
    // 화면에서 먼저 걸러 바로 알린다(서버도 같은 규칙으로 다시 본다)
    if (!venueInput.safeParse(input).success) {
      setError(t("form.invalid"));
      return;
    }
    setPending(true);
    setError(null);
    const result = await saveVenueAction(input);
    setPending(false);
    if (!result.ok) {
      setError(message(result.code));
      return;
    }
    if (result.data.created) {
      toast.show({ message: t("form.created") });
      router.push(`/admin/venues/${result.data.venueId}`);
      return;
    }
    const hidden = !values.active && result.data.upcomingTables > 0;
    toast.show({ message: hidden ? `${t("form.saved")} ${t("form.hiddenWithTables", { count: result.data.upcomingTables })}` : t("form.saved") });
    router.refresh();
  };

  const field = (label: string, control: React.ReactNode, hint?: string) => (
    <label className="flex flex-col gap-1">
      <span className="text-label text-ink">{label}</span>
      {control}
      {hint ? <span className="text-caption text-muted-foreground">{hint}</span> : null}
    </label>
  );

  return (
    <form
      onSubmit={(event) => void submit(event)}
      noValidate
      className="flex flex-col gap-4 rounded-card border border-border bg-surface p-4"
      data-testid="venue-form"
      data-hydrated={hydrated || undefined}
      aria-labelledby="venue-form-title"
      aria-describedby={error ? errorId : undefined}
    >
      <h2 id="venue-form-title" className="text-title text-ink">
        {t("form.title")}
      </h2>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2">
        {field(
          t("form.nameKo"),
          <input name="nameKo" lang="ko" required maxLength={VENUE_NAME_MAX} value={values.nameKo} onChange={(e) => set("nameKo")(e.target.value)} className={inputClass} />,
        )}
        {field(
          t("form.nameEn"),
          <input name="nameEn" lang="en" maxLength={VENUE_NAME_MAX} value={values.nameEn} onChange={(e) => set("nameEn")(e.target.value)} className={inputClass} />,
          t("form.optional"),
        )}
        {field(
          t("form.type"),
          <select name="venueType" value={values.venueType} onChange={(e) => set("venueType")(e.target.value as PartnerVenueType)} className={inputClass}>
            {PARTNER_VENUE_TYPES.map((type) => (
              <option key={type} value={type}>
                {t(`types.${type}`)}
              </option>
            ))}
          </select>,
        )}
        {field(
          t("form.area"),
          <select name="areaCode" required value={values.areaCode} onChange={(e) => set("areaCode")(e.target.value)} className={inputClass}>
            {areas.map((area) => (
              <option key={area.code} value={area.code}>
                {locale === "ko" ? area.labelKo : area.labelEn}
              </option>
            ))}
          </select>,
        )}
        <div className="md:col-span-2">
          {field(
            t("form.address"),
            <input name="address" required maxLength={VENUE_ADDRESS_MAX} value={values.address} onChange={(e) => set("address")(e.target.value)} className={inputClass} />,
          )}
        </div>
        {field(
          t("form.latitude"),
          <input name="latitude" inputMode="decimal" required value={values.latitude} onChange={(e) => set("latitude")(e.target.value)} className={inputClass} />,
          t("form.coordsHint"),
        )}
        {field(
          t("form.longitude"),
          <input name="longitude" inputMode="decimal" required value={values.longitude} onChange={(e) => set("longitude")(e.target.value)} className={inputClass} />,
        )}
        {field(
          t("form.officialUrl"),
          <input
            name="officialUrl"
            type="url"
            maxLength={VENUE_URL_MAX}
            value={values.officialUrl}
            onChange={(e) => set("officialUrl")(e.target.value)}
            className={inputClass}
          />,
          t("form.officialUrlHint"),
        )}
        {field(
          t("form.maxConcurrent"),
          <input
            name="maxConcurrentSlots"
            type="number"
            min={MAX_CONCURRENT_MIN}
            max={MAX_CONCURRENT_MAX}
            required
            value={values.maxConcurrentSlots}
            onChange={(e) => set("maxConcurrentSlots")(e.target.value)}
            className={inputClass}
          />,
          t("form.maxConcurrentHint", { min: MAX_CONCURRENT_MIN, max: MAX_CONCURRENT_MAX }),
        )}
      </div>
      <label className="flex min-h-11 items-start gap-3">
        <input
          type="checkbox"
          name="active"
          checked={values.active}
          onChange={(e) => set("active")(e.target.checked)}
          className="mt-0.5 size-5 shrink-0 accent-primary"
        />
        <span className="flex flex-col">
          <span className="text-body text-ink">{t("form.active")}</span>
          <span className="text-caption text-muted-foreground">{t("form.activeHint")}</span>
        </span>
      </label>
      {error ? (
        <p id={errorId} className="text-body-sm text-danger-600" role="alert">
          {error}
        </p>
      ) : null}
      <Button type="submit" pending={pending} className="self-start">
        {venueId ? t("form.submitUpdate") : t("form.submitCreate")}
      </Button>
    </form>
  );
}
