"use client";

import { useLocale, useTranslations } from "next-intl";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { approveRequestAction, rejectRequestAction, saveCuratedVenueAction, startContactingAction } from "@/lib/admin/actions";
import {
  approveRequestInput,
  curatedVenueInput,
  PARTY_MAX_MAX,
  PARTY_MAX_MIN,
  REJECT_REASONS,
  type RejectReason,
} from "@/lib/admin/request-fields";
import { VENUE_ADDRESS_MAX, VENUE_NAME_MAX, VENUE_URL_MAX, type VenueType } from "@/lib/admin/venue-fields";
import type { AreaOption } from "@/lib/admin/venues";
import type { CuratedVenueOption } from "@/lib/admin/venue-requests";
import { useRouter } from "@/lib/i18n/navigation";
import { useActionError } from "./use-action-error";
import { useHydrated } from "./use-hydrated";

// 장소 요청 처리 폼(JT-805). 화면은 보조 수단이고 최종 판단은 DB 함수(resolve_venue_request 등)가 한다.
// 다른 운영자가 먼저 처리했으면 REQUEST_NOT_OPEN 문구가 보이고, 새로 읽으면 바뀐 상태가 보인다.

const inputClass = "min-h-11 rounded-input border border-border-strong bg-surface px-3 py-2 text-body text-ink";
const cardClass = "flex flex-col gap-4 rounded-card border border-border bg-surface p-4";

function ErrorText({ id, error }: { id: string; error: string | null }) {
  return error ? (
    <p id={id} className="text-body-sm text-danger-600" role="alert">
      {error}
    </p>
  ) : null;
}

/** new → contacting: 이 요청을 맡았다고 표시한다 */
export function ContactingForm({ requestId }: { requestId: string }) {
  const t = useTranslations("admin.requests.contacting");
  const router = useRouter();
  const toast = useToast();
  const hydrated = useHydrated();
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const errorId = React.useId();
  const message = useActionError(["NOT_OPERATOR", "REQUEST_NOT_OPEN"], t("body"));

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setPending(true);
    setError(null);
    const result = await startContactingAction({ requestId });
    setPending(false);
    if (!result.ok) {
      setError(message(result.code));
      return;
    }
    toast.show({ message: t("done") });
    router.refresh();
  };

  return (
    <form
      onSubmit={(event) => void submit(event)}
      className={cardClass}
      data-testid="request-contacting-form"
      data-hydrated={hydrated || undefined}
      aria-labelledby="request-contacting-title"
      aria-describedby={error ? errorId : undefined}
    >
      <h2 id="request-contacting-title" className="text-title text-ink">
        {t("title")}
      </h2>
      <p className="text-body-sm text-muted-foreground">{t("body")}</p>
      <ErrorText id={errorId} error={error} />
      <Button type="submit" variant="secondary" pending={pending} className="self-start">
        {t("submit")}
      </Button>
    </form>
  );
}

/** 승인: 확인된 장소, 시간대(서울 시각), 최대 인원 */
export function ApproveForm({
  requestId,
  venues,
  initial,
}: {
  requestId: string;
  venues: CuratedVenueOption[];
  initial: { venueId: string; start: string; end: string; partyMax: number };
}) {
  const t = useTranslations("admin.requests.approve");
  const locale = useLocale();
  const router = useRouter();
  const toast = useToast();
  const hydrated = useHydrated();
  const [values, setValues] = React.useState({ ...initial, partyMax: String(initial.partyMax) });
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const errorId = React.useId();
  const message = useActionError(["NOT_OPERATOR", "REQUEST_NOT_OPEN", "REQUEST_NOT_FOUND", "VENUE_INVALID", "INVALID_WINDOW"], t("invalid"));
  const set = (key: keyof typeof values) => (value: string) => setValues((prev) => ({ ...prev, [key]: value }));

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const input = { requestId, venueId: values.venueId, start: values.start, end: values.end, partyMax: Number(values.partyMax) };
    if (!approveRequestInput.safeParse(input).success) {
      setError(t("invalid"));
      return;
    }
    setPending(true);
    setError(null);
    const result = await approveRequestAction(input);
    setPending(false);
    if (!result.ok) {
      setError(message(result.code));
      return;
    }
    toast.show({ message: t("done") });
    router.refresh();
  };

  const venueLabel = (venue: CuratedVenueOption) => {
    const name = locale === "ko" || !venue.nameEn ? venue.nameKo : `${venue.nameEn} (${venue.nameKo})`;
    return venue.standingApproval && venue.maxPartySize ? `${name}, ${t("standing", { count: venue.maxPartySize })}` : name;
  };

  return (
    <form
      onSubmit={(event) => void submit(event)}
      noValidate
      className={cardClass}
      data-testid="request-approve-form"
      data-hydrated={hydrated || undefined}
      aria-labelledby="request-approve-title"
      aria-describedby={error ? errorId : undefined}
    >
      <h2 id="request-approve-title" className="text-title text-ink">
        {t("title")}
      </h2>
      <label className="flex flex-col gap-1">
        <span className="text-label text-ink">{t("venue")}</span>
        <select name="venueId" value={values.venueId} onChange={(e) => set("venueId")(e.target.value)} className={inputClass} disabled={venues.length === 0}>
          {venues.length === 0 ? <option value="">{t("noVenues")}</option> : null}
          {venues.map((venue) => (
            <option key={venue.id} value={venue.id}>
              {venueLabel(venue)}
            </option>
          ))}
        </select>
        <span className="text-caption text-muted-foreground">{t("venueHint")}</span>
      </label>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2">
        <label className="flex flex-col gap-1">
          <span className="text-label text-ink">{t("start")}</span>
          <input name="start" type="datetime-local" required value={values.start} onChange={(e) => set("start")(e.target.value)} className={inputClass} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-label text-ink">{t("end")}</span>
          <input name="end" type="datetime-local" required value={values.end} onChange={(e) => set("end")(e.target.value)} className={inputClass} />
        </label>
      </div>
      <p className="-mt-2 text-caption text-muted-foreground">{t("windowHint")}</p>
      <label className="flex flex-col gap-1">
        <span className="text-label text-ink">{t("partyMax")}</span>
        <input
          name="partyMax"
          type="number"
          min={PARTY_MAX_MIN}
          max={PARTY_MAX_MAX}
          required
          value={values.partyMax}
          onChange={(e) => set("partyMax")(e.target.value)}
          className={inputClass}
        />
      </label>
      <ErrorText id={errorId} error={error} />
      <Button type="submit" pending={pending} disabled={venues.length === 0} className="self-start">
        {t("submit")}
      </Button>
    </form>
  );
}

/** 거절: 사유 코드 하나 */
export function RejectForm({ requestId }: { requestId: string }) {
  const t = useTranslations("admin.requests");
  const router = useRouter();
  const toast = useToast();
  const hydrated = useHydrated();
  const [reason, setReason] = React.useState<RejectReason | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const errorId = React.useId();
  const message = useActionError(["NOT_OPERATOR", "REQUEST_NOT_OPEN", "REQUEST_NOT_FOUND", "INVALID_REASON"], t("reject.invalid"));

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!reason) {
      setError(t("reject.invalid"));
      return;
    }
    setPending(true);
    setError(null);
    const result = await rejectRequestAction({ requestId, reason });
    setPending(false);
    if (!result.ok) {
      setError(message(result.code));
      return;
    }
    toast.show({ message: t("reject.done") });
    router.refresh();
  };

  return (
    <form
      onSubmit={(event) => void submit(event)}
      noValidate
      className={cardClass}
      data-testid="request-reject-form"
      data-hydrated={hydrated || undefined}
      aria-labelledby="request-reject-title"
      aria-describedby={error ? errorId : undefined}
    >
      <h2 id="request-reject-title" className="text-title text-ink">
        {t("reject.title")}
      </h2>
      <fieldset className="flex flex-col gap-1">
        <legend className="mb-1 text-label text-ink">{t("reject.reason")}</legend>
        {REJECT_REASONS.map((option) => (
          <label key={option} className="flex min-h-11 items-center gap-3 text-body text-ink">
            <input type="radio" name="reason" value={option} checked={reason === option} onChange={() => setReason(option)} className="size-5 accent-primary" />
            {t(`reasons.${option}`)}
          </label>
        ))}
      </fieldset>
      <p className="text-caption text-muted-foreground">{t("reasonHint")}</p>
      <ErrorText id={errorId} error={error} />
      <Button type="submit" variant="secondary" pending={pending} className="self-start">
        {t("reject.submit")}
      </Button>
    </form>
  );
}

/** 확인된(비제휴) 장소 추가. 만들면 승인 폼에서 바로 고를 수 있게 그 장소를 골라 둔 채로 다시 연다 */
export function CuratedVenueForm({ requestId, areas, venueTypes }: { requestId: string; areas: AreaOption[]; venueTypes: VenueType[] }) {
  const t = useTranslations("admin.requests.venueForm");
  const tVenue = useTranslations("admin.venues");
  const locale = useLocale();
  const router = useRouter();
  const toast = useToast();
  const hydrated = useHydrated();
  const [values, setValues] = React.useState({
    nameKo: "",
    nameEn: "",
    venueType: venueTypes[0] ?? "restaurant",
    areaCode: areas[0]?.code ?? "",
    address: "",
    latitude: "",
    longitude: "",
    officialUrl: "",
    standingApproval: false,
    maxPartySize: "",
  });
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const errorId = React.useId();
  const message = useActionError(["NOT_OPERATOR", "VENUE_NOT_FOUND"], t("invalid"));
  const set = <K extends keyof typeof values>(key: K) => (value: (typeof values)[K]) => setValues((prev) => ({ ...prev, [key]: value }));
  const number = (value: string) => Number(value.trim() === "" ? Number.NaN : value);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const input = {
      requestId,
      nameKo: values.nameKo,
      nameEn: values.nameEn,
      venueType: values.venueType,
      areaCode: values.areaCode,
      address: values.address,
      latitude: number(values.latitude),
      longitude: number(values.longitude),
      officialUrl: values.officialUrl,
      standingApproval: values.standingApproval,
      maxPartySize: values.standingApproval ? number(values.maxPartySize) : null,
      active: true,
    };
    if (!curatedVenueInput.safeParse(input).success) {
      setError(t("invalid"));
      return;
    }
    setPending(true);
    setError(null);
    const result = await saveCuratedVenueAction(input);
    setPending(false);
    if (!result.ok) {
      setError(message(result.code));
      return;
    }
    toast.show({ message: t("created") });
    router.replace({ pathname: `/admin/requests/${requestId}`, query: { venue: result.data.venueId } });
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
    <details className="rounded-card border border-border bg-surface" data-testid="curated-venue">
      <summary className="flex min-h-11 cursor-pointer items-center px-4 text-label text-primary">{t("toggle")}</summary>
      <form
        onSubmit={(event) => void submit(event)}
        noValidate
        className="flex flex-col gap-4 border-t border-border p-4"
        data-testid="curated-venue-form"
        data-hydrated={hydrated || undefined}
        aria-labelledby="curated-venue-title"
        aria-describedby={error ? errorId : undefined}
      >
        <h2 id="curated-venue-title" className="text-title text-ink">
          {t("title")}
        </h2>
        <p className="text-body-sm text-muted-foreground">{t("body")}</p>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2">
          {field(
            tVenue("form.nameKo"),
            <input name="nameKo" lang="ko" required maxLength={VENUE_NAME_MAX} value={values.nameKo} onChange={(e) => set("nameKo")(e.target.value)} className={inputClass} />,
          )}
          {field(
            tVenue("form.nameEn"),
            <input name="nameEn" lang="en" maxLength={VENUE_NAME_MAX} value={values.nameEn} onChange={(e) => set("nameEn")(e.target.value)} className={inputClass} />,
            tVenue("form.optional"),
          )}
          {field(
            tVenue("form.type"),
            <select name="venueType" value={values.venueType} onChange={(e) => set("venueType")(e.target.value as VenueType)} className={inputClass}>
              {venueTypes.map((type) => (
                <option key={type} value={type}>
                  {tVenue(`types.${type}`)}
                </option>
              ))}
            </select>,
          )}
          {field(
            tVenue("form.area"),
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
              tVenue("form.address"),
              <input name="address" required maxLength={VENUE_ADDRESS_MAX} value={values.address} onChange={(e) => set("address")(e.target.value)} className={inputClass} />,
            )}
          </div>
          {field(
            tVenue("form.latitude"),
            <input name="latitude" inputMode="decimal" required value={values.latitude} onChange={(e) => set("latitude")(e.target.value)} className={inputClass} />,
            tVenue("form.coordsHint"),
          )}
          {field(
            tVenue("form.longitude"),
            <input name="longitude" inputMode="decimal" required value={values.longitude} onChange={(e) => set("longitude")(e.target.value)} className={inputClass} />,
          )}
          <div className="md:col-span-2">
            {field(
              tVenue("form.officialUrl"),
              <input name="officialUrl" type="url" maxLength={VENUE_URL_MAX} value={values.officialUrl} onChange={(e) => set("officialUrl")(e.target.value)} className={inputClass} />,
              tVenue("form.officialUrlHint"),
            )}
          </div>
        </div>
        <label className="flex min-h-11 items-start gap-3">
          <input
            type="checkbox"
            name="standingApproval"
            checked={values.standingApproval}
            onChange={(e) => set("standingApproval")(e.target.checked)}
            className="mt-0.5 size-5 shrink-0 accent-primary"
          />
          <span className="flex flex-col">
            <span className="text-body text-ink">{t("standing")}</span>
            <span className="text-caption text-muted-foreground">{t("standingHint")}</span>
          </span>
        </label>
        {values.standingApproval
          ? field(
              t("maxParty"),
              <input
                name="maxPartySize"
                type="number"
                min={PARTY_MAX_MIN}
                max={PARTY_MAX_MAX}
                required
                value={values.maxPartySize}
                onChange={(e) => set("maxPartySize")(e.target.value)}
                className={inputClass}
              />,
            )
          : null}
        <ErrorText id={errorId} error={error} />
        <Button type="submit" pending={pending} className="self-start">
          {t("submit")}
        </Button>
      </form>
    </details>
  );
}
