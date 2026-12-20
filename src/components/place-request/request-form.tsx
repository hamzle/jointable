"use client";

import { Info, MapPin, Minus, Plus } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { ICON_PROPS } from "@/components/ui/icon";
import { Link } from "@/lib/i18n/navigation";
import { startDays, type StartDay } from "@/lib/slot/create-time";
import { dayLabel, timeLabel } from "@/lib/slot/when";
import { cn } from "@/lib/utils";
import { requestPlaceAction } from "@/lib/venue-request/actions";
import type { RequestFlowResult, RequestMessage } from "@/lib/venue-request/flow";
import type { PartnerAlternative, RequestCategory } from "@/lib/venue-request/options";
import {
  PARTY_MAX,
  PARTY_MIN,
  PLACE_ADDRESS_MAX,
  PLACE_LINK_MAX,
  PLACE_NAME_MAX,
  REQUEST_NOTE_MAX,
  isPlaceLink,
  requestErrors,
  type RequestErrorKey,
  type RequestField,
} from "@/lib/venue-request/schema";
import { HostGate } from "@/components/slot-new/host-gate";
import { NewSlotSignedOut } from "@/components/slot-new/new-slot-states";
import { RequestNotAllowed } from "./request-states";

const HOUR_MS = 3_600_000;
const INPUT_CLASS =
  "min-h-12 w-full rounded-input border border-border-strong bg-surface px-4 text-body text-ink aria-invalid:border-destructive";

/** 시작 가능 날짜·시각. 요청 마감(request_lead_hours)과 최대 여유, 종료 상한을 따른다. 최종 판단은 RPC */
function requestDays(category: RequestCategory, now: Date): StartDay[] {
  const { requestLeadHours, maxLeadHours, durationMin, latestEndLocal } = category.time;
  return startDays({
    earliest: new Date(now.getTime() + (requestLeadHours ?? 0) * HOUR_MS),
    latest: maxLeadHours === null ? null : new Date(now.getTime() + maxLeadHours * HOUR_MS),
    durationMin,
    latestEndLocal,
    approvals: null,
  });
}

/**
 * 비제휴 장소 요청 폼(04 S4b, JT-701). 입력은 Zod로 먼저 막고 request_venue_slot(Server Action)이 최종 판단한다.
 * 시간 관련 거절(REQUEST_TOO_SOON 등)은 시간 입력 옆, 처리 중 요청 2건(TOO_MANY_REQUESTS)은 요청 목록 링크와 함께 보인다.
 * 보내면 같은 화면이 완료 상태로 바뀐다.
 */
export function RequestForm({
  category,
  alternatives,
}: {
  category: RequestCategory;
  alternatives: PartnerAlternative[];
}) {
  const t = useTranslations("requestPlace");
  const tErrors = useTranslations("errors");
  const tCommon = useTranslations("common");
  const tCard = useTranslations("slotCard");
  const locale = useLocale();
  const id = React.useId();
  // 날짜 목록과 라벨의 기준 시각. 서버 렌더와 브라우저 시계가 달라 하이드레이션이 어긋나지 않도록
  // 마운트한 뒤 브라우저에서 한 번 정한다(그 전에는 시간 칸이 비어 있다)
  const [clock, setClock] = React.useState<{ now: Date; days: StartDay[] } | null>(null);
  const [dayKey, setDayKey] = React.useState<string | null>(null);
  React.useEffect(() => {
    const now = new Date();
    const days = requestDays(category, now);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 브라우저 시계(외부 값)와 맞춘다
    setClock({ now, days });
    setDayKey((key) => key ?? days[0]?.key ?? null);
  }, [category]);
  const now = clock?.now ?? null;
  const days = clock?.days ?? [];

  const [placeName, setPlaceName] = React.useState("");
  const [place, setPlace] = React.useState("");
  const [start, setStart] = React.useState<string | null>(null);
  const [partySize, setPartySize] = React.useState(Math.min(Math.max(category.defaultMin, PARTY_MIN), PARTY_MAX));
  const [note, setNote] = React.useState("");
  const [errors, setErrors] = React.useState<Partial<Record<RequestField, RequestErrorKey>>>({});
  const [serverError, setServerError] = React.useState<
    { field: "start" | "form" | "tooMany"; message: RequestMessage } | null
  >(null);
  const [done, setDone] = React.useState<Exclude<RequestFlowResult, { kind: "invalid" } | { kind: "failed" }> | null>(
    null,
  );

  const day = days.find((d) => d.key === dayKey) ?? null;
  const dayText = (date: Date) => {
    const label = dayLabel(date, now ?? date, locale);
    return label.kind === "date" ? label.text : tCard(label.kind);
  };
  const when = (date: Date) => `${dayText(date)} ${timeLabel(date, locale)}`;
  const requestBy =
    start && category.time.requestLeadHours !== null
      ? when(new Date(Date.parse(start) - category.time.requestLeadHours * HOUR_MS))
      : null;

  const errorText = (field: RequestField): string | null => {
    const key = errors[field];
    if (!key) return null;
    if (field === "partySize") return t("errors.partyRange", { min: PARTY_MIN, max: PARTY_MAX });
    const max =
      field === "placeName"
        ? PLACE_NAME_MAX
        : field === "place"
          ? isPlaceLink(place)
            ? PLACE_LINK_MAX
            : PLACE_ADDRESS_MAX
          : REQUEST_NOTE_MAX;
    return t(`errors.${key}`, { max, min: PARTY_MIN });
  };
  const rpcText = (message: RequestMessage) => tErrors(`rpc.${message.key}`, message.values);
  const clear = (field: RequestField) => {
    setErrors((e) => ({ ...e, [field]: undefined }));
    if (field === "start") setServerError((s) => (s?.field === "start" ? null : s));
  };

  async function submit() {
    setServerError(null);
    const input = { category: category.code, placeName, place, start: start ?? "", partySize, note };
    const found = requestErrors(input);
    if (Object.keys(found).length) {
      setErrors(found);
      const first = (["placeName", "place", "start", "partySize", "note"] as const).find((f) => found[f]);
      if (first) document.getElementById(`${id}-${first}`)?.focus();
      return;
    }
    try {
      const result = await requestPlaceAction(input);
      if (result.kind === "invalid") setErrors(result.errors);
      else if (result.kind === "failed") setServerError({ field: result.field, message: result.message });
      else setDone(result);
    } catch {
      setServerError({ field: "form", message: { key: "DEFAULT", values: {} } });
    }
  }

  if (done?.kind === "sent") return <RequestSent />;
  if (done?.kind === "hostGate") return <HostGate />;
  if (done?.kind === "notAllowed") return <RequestNotAllowed message={rpcText(done.message)} />;
  if (done?.kind === "signedOut") return <NewSlotSignedOut />;

  const startError =
    errorText("start") ?? (serverError?.field === "start" ? rpcText(serverError.message) : null);
  const describe = (...ids: (string | false | null | undefined)[]) => ids.filter(Boolean).join(" ") || undefined;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-title-lg text-ink">{t("title")}</h1>
        <p className="text-body text-muted-foreground">{t("intro")}</p>
      </header>

      <form noValidate onSubmit={(event) => event.preventDefault()} className="flex flex-col gap-5">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}-placeName`} className="text-label text-ink">
            {t("placeName")} <span className="text-caption text-muted-foreground">({t("required")})</span>
          </label>
          <input
            id={`${id}-placeName`}
            type="text"
            autoComplete="off"
            required
            value={placeName}
            onChange={(e) => {
              setPlaceName(e.target.value);
              clear("placeName");
            }}
            aria-invalid={errors.placeName ? true : undefined}
            aria-describedby={describe(errors.placeName && `${id}-placeName-error`)}
            className={INPUT_CLASS}
          />
          <FieldError id={`${id}-placeName-error`} text={errorText("placeName")} />
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}-place`} className="text-label text-ink">
            {t("place")}
          </label>
          <input
            id={`${id}-place`}
            type="text"
            autoComplete="off"
            value={place}
            onChange={(e) => {
              setPlace(e.target.value);
              clear("place");
            }}
            aria-invalid={errors.place ? true : undefined}
            aria-describedby={describe(`${id}-place-hint`, errors.place && `${id}-place-error`)}
            className={INPUT_CLASS}
          />
          <p id={`${id}-place-hint`} className="text-caption text-muted-foreground">
            {t("placeHint")}
          </p>
          <FieldError id={`${id}-place-error`} text={errorText("place")} />
        </div>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-label text-ink">{t("when")}</legend>
          <p className="text-caption text-muted-foreground">{tCommon("seoulTime")}</p>
          {!clock ? (
            <div aria-hidden className="h-24 w-full rounded-card bg-surface-sunken" />
          ) : day ? (
            <>
              <div role="radiogroup" aria-label={t("date")} className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1" data-testid="request-days">
                {days.map((d) => (
                  <label
                    key={d.key}
                    className={cn(
                      "relative flex min-h-11 shrink-0 cursor-pointer items-center rounded-chip border px-4 text-label whitespace-nowrap has-focus-visible:ring-2 has-focus-visible:ring-ring",
                      d.key === dayKey ? "border-primary bg-secondary text-soju-700" : "border-border bg-surface text-ink",
                    )}
                  >
                    <input
                      type="radio"
                      name={`${id}-day`}
                      value={d.key}
                      checked={d.key === dayKey}
                      onChange={() => {
                        setDayKey(d.key);
                        if (start && !d.times.some((x) => x.allowed && x.start.toISOString() === start)) setStart(null);
                      }}
                      className="sr-only"
                    />
                    {dayText(d.midnight)}
                  </label>
                ))}
              </div>
              <label htmlFor={`${id}-start`} className="text-label text-ink">
                {t("time")}
              </label>
              <select
                id={`${id}-start`}
                value={start ?? ""}
                onChange={(e) => {
                  setStart(e.target.value || null);
                  clear("start");
                }}
                aria-invalid={startError ? true : undefined}
                aria-describedby={describe(requestBy && `${id}-request-by`, startError && `${id}-start-error`)}
                className="min-h-11 rounded-input border border-border-strong bg-surface px-3 text-body text-ink aria-invalid:border-destructive"
                data-testid="request-time"
              >
                <option value="" disabled>
                  {t("chooseTime")}
                </option>
                {day.times.map((x) => (
                  <option key={x.start.toISOString()} value={x.start.toISOString()} disabled={!x.allowed}>
                    {timeLabel(x.start, locale)}
                  </option>
                ))}
              </select>
              {requestBy ? (
                <p id={`${id}-request-by`} className="text-body-sm text-muted-foreground" data-testid="request-by">
                  {t("requestBy", { when: requestBy })}
                </p>
              ) : null}
            </>
          ) : (
            <p className="text-body text-muted-foreground" data-testid="no-times">
              {t("noTimes")}
            </p>
          )}
          <FieldError id={`${id}-start-error`} text={startError} testId="request-start-error" />
        </fieldset>

        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}-partySize`} className="text-label text-ink">
            {t("partySize")}
          </label>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="icon"
              offlineSafe
              aria-label={t("decrease")}
              disabled={partySize <= PARTY_MIN}
              onClick={() => setPartySize((n) => Math.max(PARTY_MIN, n - 1))}
            >
              <Minus {...ICON_PROPS} />
            </Button>
            <output id={`${id}-partySize`} aria-live="polite" className="w-12 text-center text-title text-ink">
              {partySize}
            </output>
            <Button
              type="button"
              variant="secondary"
              size="icon"
              offlineSafe
              aria-label={t("increase")}
              disabled={partySize >= PARTY_MAX}
              onClick={() => setPartySize((n) => Math.min(PARTY_MAX, n + 1))}
            >
              <Plus {...ICON_PROPS} />
            </Button>
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}-note`} className="text-label text-ink">
            {t("note")}
          </label>
          <textarea
            id={`${id}-note`}
            rows={3}
            value={note}
            onChange={(e) => {
              setNote(e.target.value);
              clear("note");
            }}
            aria-invalid={errors.note ? true : undefined}
            aria-describedby={describe(`${id}-note-hint`, errors.note && `${id}-note-error`)}
            className={cn(INPUT_CLASS, "py-3")}
          />
          <p id={`${id}-note-hint`} className="text-caption text-muted-foreground">
            {t("noteHint")}
          </p>
          <FieldError id={`${id}-note-error`} text={errorText("note")} />
        </div>

        <p className="flex gap-2 rounded-card bg-surface-sunken p-3 text-body-sm text-ink" data-testid="share-notice">
          <Info {...ICON_PROPS} className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          {t("shareNotice")}
        </p>

        {serverError && serverError.field !== "start" ? (
          <div role="alert" className="flex flex-col gap-2 text-body-sm text-destructive" data-testid="request-error">
            <p>{rpcText(serverError.message)}</p>
            {serverError.field === "tooMany" ? (
              <Link href="/my" className="inline-flex min-h-11 items-center text-label text-indigo-600 underline underline-offset-4">
                {t("seeRequests")}
              </Link>
            ) : null}
          </div>
        ) : null}

        <Button type="submit" className="w-full" aria-disabled={(clock && !day) || undefined} onClick={submit}>
          {t("send")}
        </Button>
      </form>

      {alternatives.length ? (
        <section aria-labelledby={`${id}-alt`} className="flex flex-col gap-3 border-t border-border pt-5" data-testid="alternatives">
          <div className="flex flex-col gap-1">
            <h2 id={`${id}-alt`} className="text-title text-ink">
              {t("alternativesTitle")}
            </h2>
            <p className="text-body-sm text-muted-foreground">{t("alternativesBody")}</p>
          </div>
          <ul className="flex flex-col gap-2">
            {alternatives.map((venue) => (
              <li key={venue.id} className="flex flex-col gap-0.5 rounded-card border border-border bg-surface p-3">
                <span className="text-body text-ink">{venue.name}</span>
                {venue.walkMinutes !== null || venue.areaLabel ? (
                  <span className="flex items-center gap-1 text-body-sm text-muted-foreground">
                    <MapPin {...ICON_PROPS} className="size-4 shrink-0" />
                    {venue.walkMinutes !== null ? t("walk", { minutes: venue.walkMinutes }) : venue.areaLabel}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
          <Button asChild variant="secondary" className="w-full">
            <Link href="/slots/new">{t("hostAtPartner")}</Link>
          </Button>
        </section>
      ) : null}
    </div>
  );
}

function FieldError({ id, text, testId }: { id: string; text: string | null; testId?: string }) {
  if (!text) return null;
  return (
    <p id={id} role="alert" className="text-caption text-destructive" data-testid={testId}>
      {text}
    </p>
  );
}

/** 보낸 뒤: 결과는 알림으로 온다. 요청 목록(/my)과 테이블 목록 */
function RequestSent() {
  const t = useTranslations("requestPlace");
  const ref = React.useRef<HTMLHeadingElement>(null);
  React.useEffect(() => ref.current?.focus(), []);
  return (
    <section aria-labelledby="request-sent-title" className="flex flex-col gap-4" data-testid="request-sent">
      <h1 id="request-sent-title" ref={ref} tabIndex={-1} className="text-title-lg text-ink">
        {t("sentTitle")}
      </h1>
      <p className="text-body text-ink">{t("sentBody")}</p>
      <div className="flex flex-col gap-2">
        <Button asChild className="w-full">
          <Link href="/my">{t("seeRequests")}</Link>
        </Button>
        <Button asChild variant="quiet" className="w-full">
          <Link href="/">{t("backToTables")}</Link>
        </Button>
      </div>
    </section>
  );
}
