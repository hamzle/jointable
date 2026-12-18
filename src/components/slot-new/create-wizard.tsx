"use client";

import { MapPin } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import * as React from "react";

import { VenueBadge } from "@/components/slot/venue-badge";
import { Button } from "@/components/ui/button";
import { ICON_PROPS } from "@/components/ui/icon";
import { Link } from "@/lib/i18n/navigation";
import { clearIntent, readIntent } from "@/lib/intent";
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
 * 4단계 이후(인원, 확인)는 JT-304~305. 단계 이동은 화면 상태일 뿐이고 개설은 create_slot이 판단한다.
 */
const TOTAL_STEPS = 5;
type Step = 1 | 2 | 3 | 4;

export type CreateWizardProps = {
  categories: CreateCategory[];
  venues: CreateVenue[];
  approvals: CreateApproval[];
};

export function CreateWizard({ categories, venues, approvals }: CreateWizardProps) {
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

  const go = (next: Step) => {
    if (next === 3) openTime();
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
  };

  const chooseVenue = (id: string) => {
    if (id === venueId) return;
    setVenueId(id);
    setStart(null);
  };

  const title = { 1: t("step1Title"), 2: t("step2Title"), 3: t("step3Title"), 4: t("step4Title") }[step];
  const canNext = step === 1 ? !!category : step === 2 ? !!venueId : step === 3 ? !!start : false;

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
          approvals={
            timeRange?.approvals
              ? approvals.filter((a) => a.categoryCode === category?.code && a.venueId === venueId)
              : []
          }
        />
      ) : null}

      <div className="flex gap-2">
        {step > 1 ? (
          <Button variant="secondary" offlineSafe className="flex-1" onClick={() => go((step - 1) as Step)}>
            {t("back")}
          </Button>
        ) : null}
        {step < 4 ? (
          <Button
            offlineSafe
            className="flex-1"
            aria-disabled={!canNext || undefined}
            onClick={() => {
              if (canNext) go((step + 1) as Step);
            }}
          >
            {t("next")}
          </Button>
        ) : null}
      </div>
    </section>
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
