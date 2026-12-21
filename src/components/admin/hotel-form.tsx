"use client";

import { useLocale, useTranslations } from "next-intl";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { saveHotelAction } from "@/lib/admin/actions";
import { HOTEL_ADDRESS_MAX, HOTEL_NAME_MAX, hotelInput } from "@/lib/admin/hotel-fields";
import type { AreaOption } from "@/lib/admin/venues";
import { useRouter } from "@/lib/i18n/navigation";
import { useActionError } from "./use-action-error";
import { useHydrated } from "./use-hydrated";

export type HotelFormValues = {
  name: string;
  areaCode: string;
  address: string;
  latitude: string;
  longitude: string;
  active: boolean;
};

const RPC_CODES = ["NOT_OPERATOR", "HOTEL_NOT_FOUND"] as const;

const inputClass = "min-h-11 rounded-input border border-border-strong bg-surface px-3 py-2 text-body text-ink";

const toNumber = (value: string) => (value.trim() === "" ? Number.NaN : Number(value));

/**
 * 숙소 만들기·고치기 폼(JT-809). hotelId가 없으면 새로 만들고 상세 화면(로비 QR)으로 간다.
 * 최종 검증은 DB(admin_save_hotel)가 한다.
 */
export function HotelForm({ hotelId, initial, areas }: { hotelId?: string; initial: HotelFormValues; areas: AreaOption[] }) {
  const t = useTranslations("admin.hotels");
  const locale = useLocale();
  const router = useRouter();
  const hydrated = useHydrated();
  const toast = useToast();
  const [values, setValues] = React.useState(initial);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const errorId = React.useId();
  const message = useActionError(RPC_CODES, t("form.invalid"));
  const set = <K extends keyof HotelFormValues>(key: K) => (value: HotelFormValues[K]) => setValues((prev) => ({ ...prev, [key]: value }));

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const input = {
      hotelId,
      name: values.name,
      areaCode: values.areaCode,
      address: values.address,
      latitude: toNumber(values.latitude),
      longitude: toNumber(values.longitude),
      active: values.active,
    };
    // 화면에서 먼저 걸러 바로 알린다(서버도 같은 규칙으로 다시 본다)
    if (!hotelInput.safeParse(input).success) {
      setError(t("form.invalid"));
      return;
    }
    setPending(true);
    setError(null);
    const result = await saveHotelAction(input);
    setPending(false);
    if (!result.ok) {
      setError(message(result.code));
      return;
    }
    if (result.data.created) {
      toast.show({ message: t("form.created") });
      router.push(`/admin/hotels/${result.data.hotelId}`);
      return;
    }
    const hidden = !values.active && result.data.guests > 0;
    toast.show({ message: hidden ? `${t("form.saved")} ${t("form.hiddenWithGuests", { count: result.data.guests })}` : t("form.saved") });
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
      data-testid="hotel-form"
      data-hydrated={hydrated || undefined}
      aria-labelledby="hotel-form-title"
      aria-describedby={error ? errorId : undefined}
    >
      <h2 id="hotel-form-title" className="text-title text-ink">
        {t("form.title")}
      </h2>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2">
        {field(
          t("form.name"),
          <input name="name" required maxLength={HOTEL_NAME_MAX} value={values.name} onChange={(e) => set("name")(e.target.value)} className={inputClass} />,
          t("form.nameHint"),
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
            <input name="address" required maxLength={HOTEL_ADDRESS_MAX} value={values.address} onChange={(e) => set("address")(e.target.value)} className={inputClass} />,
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
        {hotelId ? t("form.submitUpdate") : t("form.submitCreate")}
      </Button>
    </form>
  );
}
