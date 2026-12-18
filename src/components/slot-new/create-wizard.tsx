"use client";

import { MapPin, Minus, Plus } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import * as React from "react";

import { VenueBadge } from "@/components/slot/venue-badge";
import { Button } from "@/components/ui/button";
import { ICON_PROPS } from "@/components/ui/icon";
import { Link } from "@/lib/i18n/navigation";
import { clearIntent, readIntent } from "@/lib/intent";
import type { CreateHost } from "@/lib/slot/create-options";
import {
  NOTE_MAX,
  SEATS_MAX,
  SEATS_MIN,
  TITLE_MAX,
  defaultWho,
  seatCap,
  whoErrors,
  type WhoField,
  type WhoInput,
} from "@/lib/slot/create-form";
import { LANGUAGES } from "@/lib/onboarding/schema";
import { startBounds, startDays, startWindow, type StartDay, type StartWindow } from "@/lib/slot/create-time";
import {
  venueTabs,
  venuesForTab,
  type CreateApproval,
  type CreateCategory,
  type CreateVenue,
  type VenueTab,
} from "@/lib/slot/create-venues";
import { dayLabel, timeLabel } from "@/lib/slot/when";
import { cn } from "@/lib/utils";

/**
 * 모임 개설 단계(04 S4, "Step N of 5"). 1단계(카테고리)와 2단계(장소)는 JT-302, 3단계(시간)는 JT-303.
 * 4단계(인원·옵션)는 JT-304, 5단계(확인)는 JT-305. 단계 이동은 화면 상태일 뿐이고 개설은 create_slot이 판단한다.
 */
const TOTAL_STEPS = 5;
type Step = 1 | 2 | 3 | 4 | 5;

export type CreateWizardProps = {
  categories: CreateCategory[];
  venues: CreateVenue[];
  approvals: CreateApproval[];
  host: CreateHost;
};

export function CreateWizard({ categories, venues, approvals, host }: CreateWizardProps) {
  const t = useTranslations("createSlot");
  const [step, setStep] = React.useState<Step>(1);
  const [categoryCode, setCategoryCode] = React.useState<string | null>(null);
  const [tab, setTab] = React.useState<VenueTab>("partner");
  const [venueId, setVenueId] = React.useState<string | null>(null);
  // 3단계: 선택 범위는 단계에 들어올 때의 현재 시각으로 계산한다(서버가 다시 검사한다)
  const [timeRange, setTimeRange] = React.useState<StartWindow | null>(null);
  const [days, setDays] = React.useState<StartDay[]>([]);
  const [dayKey, setDayKey] = React.useState<string | null>(null);
  const [start, setStart] = React.useState<string | null>(null);
  // 4단계: 카테고리·장소를 바꾸면 처음 값으로 돌아간다. 오류는 "Next"를 누른 뒤부터 보인다
  const [who, setWho] = React.useState<WhoInput | null>(null);
  const [whoChecked, setWhoChecked] = React.useState(false);
  const headingRef = React.useRef<HTMLHeadingElement>(null);

  // 게이트를 거쳐 보존한 개설 의도는 여기까지 왔으면 이룬 것이므로 지운다(JT-301)
  React.useEffect(() => {
    if (readIntent()?.kind === "create") clearIntent();
  }, []);

  const category = categories.find((c) => c.code === categoryCode) ?? null;
  const venue = venues.find((v) => v.id === venueId) ?? null;

  const openTime = () => {
    if (!category || !venue) return;
    const range = startWindow(category, venue, approvals, new Date());
    const next = startDays(range);
    setTimeRange(range);
    setDays(next);
    const keep = start ? next.find((d) => d.times.some((x) => x.allowed && x.start.toISOString() === start)) : undefined;
    if (!keep) setStart(null);
    setDayKey(keep?.key ?? next[0]?.key ?? null);
  };

  // 3단계에서 승인 시간대로 제한한 경우의 그 요청들(인원 상한의 근거)
  const venueApprovals = timeRange?.approvals
    ? approvals.filter((a) => a.categoryCode === category?.code && a.venueId === venueId)
    : [];
  const cap = category && venue ? seatCap(category, venue, venueApprovals) : SEATS_MAX;
  const whoCtx = {
    categoryCode: category?.code ?? "",
    seatCap: cap,
    canWomenOnly: host.gender === "female",
    canShareSocial: host.hasSocialLink,
  };
  const errors = who && whoChecked ? whoErrors(who, whoCtx) : {};

  const go = (next: Step) => {
    if (next === 3) openTime();
    if (next === 4 && !who && category) setWho(defaultWho(category, cap, host.languages));
    setStep(next);
    // 단계가 바뀌면 제목으로 포커스를 옮겨 화면 낭독기가 새 단계를 읽게 한다
    requestAnimationFrame(() => headingRef.current?.focus());
  };

  const chooseCategory = (code: string) => {
    if (code === categoryCode) return;
    setCategoryCode(code);
    setTab("partner");
    setVenueId(null);
    setStart(null);
    setWho(null);
    setWhoChecked(false);
  };

  const chooseVenue = (id: string) => {
    if (id === venueId) return;
    setVenueId(id);
    setStart(null);
    setWho(null);
    setWhoChecked(false);
  };

  const nextFromWho = () => {
    if (!who) return;
    setWhoChecked(true);
    const found = whoErrors(who, whoCtx);
    const first = WHO_ORDER.find((field) => found[field]);
    if (!first) return go(5);
    // 첫 오류 입력으로 포커스를 옮긴다(오류 문구는 aria-describedby로 읽힌다)
    requestAnimationFrame(() => document.getElementById(`who-${first}`)?.focus());
  };

  const title = {
    1: t("step1Title"),
    2: t("step2Title"),
    3: t("step3Title"),
    4: t("step4Title"),
    5: t("step5Title"),
  }[step];
  // 4단계는 누르면 Zod로 검사하므로 항상 누를 수 있다
  const canNext = step === 1 ? !!category : step === 2 ? !!venueId : step === 3 ? !!start : step === 4;

  return (
    <section aria-labelledby="create-step-title" className="flex flex-col gap-4 pb-6" data-testid={`create-step-${step}`}>
      <div className="flex flex-col gap-1">
        <p className="text-label text-muted-foreground">{t("step", { n: step, total: TOTAL_STEPS })}</p>
        <h1 id="create-step-title" ref={headingRef} tabIndex={-1} className="text-title text-ink outline-none">
          {title}
        </h1>
      </div>

      {step === 1 ? (
        <StepCategory categories={categories} value={categoryCode} onChange={chooseCategory} />
      ) : step === 2 && category ? (
        <StepVenue
          category={category}
          tab={tab}
          onTab={setTab}
          venues={venuesForTab(category, tab, venues, approvals)}
          approvedIds={new Set(approvals.filter((a) => a.categoryCode === category.code).map((a) => a.venueId))}
          value={venueId}
          onChange={chooseVenue}
        />
      ) : step === 3 ? (
        <StepTime
          days={days}
          dayKey={dayKey}
          onDay={setDayKey}
          value={start}
          onChange={setStart}
          latestEndLocal={timeRange?.latestEndLocal ?? null}
          approvals={venueApprovals}
        />
      ) : step === 4 && who && category ? (
        <StepWho
          value={who}
          onChange={setWho}
          errors={errors}
          group={category.group}
          cap={cap}
          canWomenOnly={whoCtx.canWomenOnly}
          canShareSocial={whoCtx.canShareSocial}
        />
      ) : null}

      <div className="flex gap-2">
        {step > 1 ? (
          <Button variant="secondary" offlineSafe className="flex-1" onClick={() => go((step - 1) as Step)}>
            {t("back")}
          </Button>
        ) : null}
        {step < 5 ? (
          <Button
            offlineSafe
            className="flex-1"
            aria-disabled={!canNext || undefined}
            onClick={() => {
              if (step === 4) nextFromWho();
              else if (canNext) go((step + 1) as Step);
            }}
          >
            {t("next")}
          </Button>
        ) : null}
      </div>
    </section>
  );
}

const WHO_ORDER: WhoField[] = ["min", "max", "womenOnly", "similarAge", "shareSocial", "language", "title", "note", "details"];

function StepWho({
  value,
  onChange,
  errors,
  group,
  cap,
  canWomenOnly,
  canShareSocial,
}: {
  value: WhoInput;
  onChange: (next: WhoInput) => void;
  errors: Partial<Record<WhoField, string>>;
  group: string;
  cap: number;
  canWomenOnly: boolean;
  canShareSocial: boolean;
}) {
  const t = useTranslations("createSlot.who");
  const tLang = useTranslations("onboarding.languageNames");
  const set = <K extends WhoField>(field: K, next: WhoInput[K]) => onChange({ ...value, [field]: next });
  const error = (field: WhoField) => {
    const key = errors[field];
    if (!key) return null;
    return t(`errors.${key}` as "errors.seatsRange", {
      min: SEATS_MIN,
      max: SEATS_MAX,
      n: cap,
      limit: field === "note" ? NOTE_MAX : TITLE_MAX,
    });
  };

  return (
    <div className="flex flex-col gap-5">
      <Stepper
        field="min"
        label={t("seatsMin")}
        hint={t("seatsMinHint", { group })}
        value={value.min}
        bounds={[SEATS_MIN, SEATS_MAX]}
        onChange={(n) => set("min", n)}
        error={error("min")}
      />
      <Stepper
        field="max"
        label={t("seatsMax")}
        hint={cap < SEATS_MAX ? t("seatCapHint", { n: cap }) : null}
        value={value.max}
        bounds={[SEATS_MIN, cap]}
        onChange={(n) => set("max", n)}
        error={error("max")}
      />

      <Toggle
        field="womenOnly"
        label={t("womenOnly")}
        hint={canWomenOnly ? t("womenOnlyHint", { group }) : t("womenOnlyReason", { group })}
        checked={value.womenOnly}
        disabled={!canWomenOnly}
        onChange={(v) => set("womenOnly", v)}
        error={error("womenOnly")}
      />
      <Toggle
        field="similarAge"
        label={t("similarAge")}
        hint={t("similarAgeHint")}
        checked={value.similarAge}
        onChange={(v) => set("similarAge", v)}
        error={error("similarAge")}
      />
      <Toggle
        field="shareSocial"
        label={t("shareSocial", { group })}
        hint={canShareSocial ? t("shareSocialHint") : t("shareSocialReason")}
        checked={value.shareSocial}
        disabled={!canShareSocial}
        onChange={(v) => set("shareSocial", v)}
        error={error("shareSocial")}
      />

      <Field field="language" label={t("language")} error={error("language")}>
        {(props) => (
          <select
            {...props}
            value={value.language}
            onChange={(e) => set("language", e.target.value)}
            className={INPUT_CLASS}
          >
            {LANGUAGES.map((code) => (
              <option key={code} value={code}>
                {`${tLang(code)} (${code})`}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field field="title" label={t("title")} hint={t("titleHint", { group })} error={error("title")}>
        {(props) => (
          <input
            {...props}
            type="text"
            value={value.title}
            onChange={(e) => set("title", e.target.value)}
            className={INPUT_CLASS}
          />
        )}
      </Field>
      <Field field="note" label={t("note")} error={error("note")}>
        {(props) => (
          <textarea
            {...props}
            rows={3}
            value={value.note}
            onChange={(e) => set("note", e.target.value)}
            className={cn(INPUT_CLASS, "py-2")}
          />
        )}
      </Field>
      {error("details") ? (
        <p id="who-details" tabIndex={-1} className="text-body-sm text-destructive" role="alert">
          {error("details")}
        </p>
      ) : null}
    </div>
  );
}

const INPUT_CLASS = "min-h-11 w-full rounded-input border border-border bg-surface px-3 text-body text-ink aria-invalid:border-destructive";

type FieldProps = { id: string; "aria-invalid"?: true; "aria-describedby"?: string };

function Field({
  field,
  label,
  hint,
  error,
  children,
}: {
  field: WhoField;
  label: string;
  hint?: string | null;
  error: string | null;
  children: (props: FieldProps) => React.ReactNode;
}) {
  const id = `who-${field}`;
  const described = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(" ");
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-label text-ink">
        {label}
      </label>
      {children({ id, "aria-invalid": error ? true : undefined, "aria-describedby": described || undefined })}
      {hint ? (
        <p id={`${id}-hint`} className="text-body-sm text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="text-body-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function Stepper({
  field,
  label,
  hint,
  value,
  bounds: [low, high],
  onChange,
  error,
}: {
  field: WhoField;
  label: string;
  hint?: string | null;
  value: number;
  bounds: [number, number];
  onChange: (n: number) => void;
  error: string | null;
}) {
  const t = useTranslations("createSlot.who");
  const safe = Number.isFinite(value) ? value : low;
  return (
    <Field field={field} label={label} hint={hint} error={error}>
      {(props) => (
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="icon"
            offlineSafe
            aria-label={t("decrease", { label })}
            disabled={safe <= low}
            onClick={() => onChange(Math.max(low, safe - 1))}
          >
            <Minus {...ICON_PROPS} />
          </Button>
          <input
            {...props}
            type="number"
            inputMode="numeric"
            min={low}
            max={high}
            value={Number.isFinite(value) ? value : ""}
            onChange={(e) => onChange(e.target.value === "" ? Number.NaN : Number(e.target.value))}
            className={cn(INPUT_CLASS, "w-20 text-center")}
          />
          <Button
            type="button"
            variant="secondary"
            size="icon"
            offlineSafe
            aria-label={t("increase", { label })}
            disabled={safe >= high}
            onClick={() => onChange(Math.min(high, safe + 1))}
          >
            <Plus {...ICON_PROPS} />
          </Button>
        </div>
      )}
    </Field>
  );
}

function Toggle({
  field,
  label,
  hint,
  checked,
  disabled = false,
  onChange,
  error,
}: {
  field: WhoField;
  label: string;
  hint: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (v: boolean) => void;
  error: string | null;
}) {
  const id = `who-${field}`;
  const described = [`${id}-hint`, error ? `${id}-error` : null].filter(Boolean).join(" ");
  return (
    <div className="flex flex-col gap-1">
      <label
        className={cn(
          "flex min-h-11 items-center justify-between gap-3",
          disabled ? "cursor-not-allowed text-muted-foreground" : "cursor-pointer text-ink",
        )}
      >
        <span className="text-body">{label}</span>
        <input
          id={id}
          type="checkbox"
          role="switch"
          checked={checked}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={described}
          onChange={(e) => onChange(e.target.checked)}
          className="size-5 shrink-0 accent-(--jt-soju-700)"
        />
      </label>
      <p id={`${id}-hint`} className="text-body-sm text-muted-foreground">
        {hint}
      </p>
      {error ? (
        <p id={`${id}-error`} className="text-body-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function StepCategory({
  categories,
  value,
  onChange,
}: {
  categories: CreateCategory[];
  value: string | null;
  onChange: (code: string) => void;
}) {
  const t = useTranslations("createSlot");
  if (!categories.length) return <p className="text-body text-muted-foreground">{t("noCategories")}</p>;
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="sr-only">{t("step1Title")}</legend>
      {categories.map((c) => (
        <ChoiceCard key={c.code} name="category" value={c.code} checked={value === c.code} onChange={onChange}>
          <span className="text-body text-ink">{c.label}</span>
        </ChoiceCard>
      ))}
    </fieldset>
  );
}

function StepVenue({
  category,
  tab,
  onTab,
  venues,
  approvedIds,
  value,
  onChange,
}: {
  category: CreateCategory;
  tab: VenueTab;
  onTab: (tab: VenueTab) => void;
  venues: CreateVenue[];
  approvedIds: Set<string>;
  value: string | null;
  onChange: (id: string) => void;
}) {
  const t = useTranslations("createSlot");
  const tDetail = useTranslations("slotDetail");
  const tabs = venueTabs(category);
  const id = React.useId();

  return (
    <div className="flex flex-col gap-3">
      <div role="tablist" aria-label={t("step2Title")} className="flex gap-2 overflow-x-auto" data-testid="venue-tabs">
        {tabs.map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            id={`${id}-tab-${value}`}
            aria-selected={tab === value}
            aria-controls={`${id}-panel`}
            onClick={() => onTab(value)}
            className={cn(
              "min-h-11 shrink-0 rounded-chip border px-4 text-label whitespace-nowrap",
              tab === value ? "border-primary bg-secondary text-soju-700" : "border-border bg-surface text-ink",
            )}
          >
            {t(`tabs.${value}`)}
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-tab-${tab}`} data-testid="venue-panel">
        {tab === "request" ? (
          <div className="flex flex-col gap-3 rounded-card bg-surface-sunken p-4">
            <p className="text-body text-ink">{t("request.body")}</p>
            <p className="text-body-sm text-muted-foreground">{t("request.hint")}</p>
            <Button asChild variant="secondary" className="w-full">
              <Link href="/slots/request">{t("request.cta")}</Link>
            </Button>
          </div>
        ) : venues.length ? (
          <fieldset className="flex flex-col gap-2">
            <legend className="sr-only">{t(`tabs.${tab}`)}</legend>
            {venues.map((venue) => (
              <ChoiceCard key={venue.id} name="venue" value={venue.id} checked={value === venue.id} onChange={onChange}>
                <span className="flex flex-col gap-1">
                  <span className="text-body text-ink">{venue.name}</span>
                  <span className="flex flex-wrap items-center gap-2">
                    <VenueBadge source={venue.source} />
                    {approvedIds.has(venue.id) ? (
                      <span className="text-caption text-indigo-600">{t("approvedRequest")}</span>
                    ) : null}
                  </span>
                  <span className="flex items-center gap-1 text-body-sm text-muted-foreground">
                    <MapPin {...ICON_PROPS} className="size-4 shrink-0" />
                    {venue.walkMinutes !== null ? tDetail("walk", { minutes: venue.walkMinutes }) : venue.areaLabel}
                  </span>
                </span>
              </ChoiceCard>
            ))}
          </fieldset>
        ) : (
          <p className="text-body text-muted-foreground" data-testid="no-venues">
            {t("noVenues")}
          </p>
        )}
      </div>
    </div>
  );
}

function StepTime({
  days,
  dayKey,
  onDay,
  value,
  onChange,
  latestEndLocal,
  approvals,
}: {
  days: StartDay[];
  dayKey: string | null;
  onDay: (key: string) => void;
  value: string | null;
  onChange: (iso: string | null) => void;
  latestEndLocal: string | null;
  /** 승인 요청 장소면 그 요청들(승인 시간대와 최대 인원 안내) */
  approvals: CreateApproval[];
}) {
  const t = useTranslations("createSlot.time");
  const tCommon = useTranslations("common");
  const tCard = useTranslations("slotCard");
  const locale = useLocale();
  const id = React.useId();
  // 날짜 라벨의 기준 시각. 단계가 열릴 때 한 번 정한다
  const [now] = React.useState(() => new Date());

  const day = days.find((d) => d.key === dayKey) ?? null;
  const bounds = startBounds(days);
  const dayText = (date: Date) => {
    const label = dayLabel(date, now, locale);
    return label.kind === "date" ? label.text : tCard(label.kind);
  };
  const when = (date: Date) => `${dayText(date)} ${timeLabel(date, locale)}`;

  if (!day || !bounds) {
    return (
      <p className="text-body text-muted-foreground" data-testid="no-times">
        {t("none")}
      </p>
    );
  }

  const chooseDay = (key: string) => {
    onDay(key);
    const next = days.find((d) => d.key === key);
    if (value && !next?.times.some((x) => x.allowed && x.start.toISOString() === value)) onChange(null);
  };

  return (
    <div className="flex flex-col gap-4">
      {/* 시간은 모두 Asia/Seoul 기준이다(04 2절). 보조 문구는 이 단계에서 한 번만 보인다 */}
      <p className="text-caption text-muted-foreground" data-testid="seoul-time">
        {tCommon("seoulTime")}
      </p>

      {approvals.map((a) => (
        <p key={a.requestId} className="rounded-card bg-surface-sunken p-3 text-body-sm text-ink" data-testid="approved-window">
          {t("approved", {
            from: when(new Date(a.start)),
            to: timeLabel(new Date(a.end), locale),
            people: a.partyMax,
          })}
        </p>
      ))}

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-label text-ink">{t("date")}</legend>
        <div className="flex gap-2 overflow-x-auto" data-testid="start-days">
          {days.map((d) => (
            <label
              key={d.key}
              className={cn(
                "flex min-h-11 shrink-0 cursor-pointer items-center rounded-chip border px-4 text-label whitespace-nowrap has-focus-visible:ring-2 has-focus-visible:ring-ring",
                d.key === dayKey ? "border-primary bg-secondary text-soju-700" : "border-border bg-surface text-ink",
              )}
            >
              <input
                type="radio"
                name={`${id}-day`}
                value={d.key}
                checked={d.key === dayKey}
                onChange={() => chooseDay(d.key)}
                className="sr-only"
              />
              {dayText(d.midnight)}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="flex flex-col gap-2">
        <label htmlFor={`${id}-time`} className="text-label text-ink">
          {t("time")}
        </label>
        <select
          id={`${id}-time`}
          value={value ?? ""}
          onChange={(e) => onChange(e.target.value || null)}
          aria-describedby={`${id}-range`}
          className="min-h-11 rounded-input border border-border bg-surface px-3 text-body text-ink"
          data-testid="start-time"
        >
          <option value="" disabled>
            {t("choose")}
          </option>
          {day.times.map((x) => (
            <option key={x.start.toISOString()} value={x.start.toISOString()} disabled={!x.allowed}>
              {timeLabel(x.start, locale)}
            </option>
          ))}
        </select>
        <p id={`${id}-range`} className="text-body-sm text-muted-foreground" data-testid="start-range">
          {t("range", { earliest: when(bounds.first), latest: when(bounds.last) })}
        </p>
        {latestEndLocal ? (
          <p className="text-body-sm text-muted-foreground" data-testid="end-limit">
            {t("endBy", { time: latestEndLocal })}
          </p>
        ) : null}
      </div>
    </div>
  );
}

function ChoiceCard({
  name,
  value,
  checked,
  onChange,
  children,
}: {
  name: string;
  value: string;
  checked: boolean;
  onChange: (value: string) => void;
  children: React.ReactNode;
}) {
  return (
    <label
      className={cn(
        "flex min-h-11 cursor-pointer items-start gap-3 rounded-card border p-3",
        checked ? "border-primary bg-secondary" : "border-border bg-surface",
      )}
    >
      <input
        type="radio"
        name={name}
        value={value}
        checked={checked}
        onChange={() => onChange(value)}
        className="mt-1 size-5 shrink-0 accent-(--jt-soju-700)"
      />
      {children}
    </label>
  );
}
