"use client";

import { MapPin } from "lucide-react";
import { useTranslations } from "next-intl";
import * as React from "react";

import { VenueBadge } from "@/components/slot/venue-badge";
import { Button } from "@/components/ui/button";
import { ICON_PROPS } from "@/components/ui/icon";
import { Link } from "@/lib/i18n/navigation";
import { clearIntent, readIntent } from "@/lib/intent";
import {
  venueTabs,
  venuesForTab,
  type CreateApproval,
  type CreateCategory,
  type CreateVenue,
  type VenueTab,
} from "@/lib/slot/create-venues";
import { cn } from "@/lib/utils";

/**
 * 모임 개설 단계(04 S4, "Step N of 5"). JT-302는 1단계(카테고리)와 2단계(장소)를 채운다.
 * 3단계 이후(시간, 인원, 확인)는 JT-303~305. 단계 이동은 화면 상태일 뿐이고 개설은 create_slot이 판단한다.
 */
const TOTAL_STEPS = 5;

export type CreateWizardProps = {
  categories: CreateCategory[];
  venues: CreateVenue[];
  approvals: CreateApproval[];
};

export function CreateWizard({ categories, venues, approvals }: CreateWizardProps) {
  const t = useTranslations("createSlot");
  const [step, setStep] = React.useState<1 | 2 | 3>(1);
  const [categoryCode, setCategoryCode] = React.useState<string | null>(null);
  const [tab, setTab] = React.useState<VenueTab>("partner");
  const [venueId, setVenueId] = React.useState<string | null>(null);
  const headingRef = React.useRef<HTMLHeadingElement>(null);

  // 게이트를 거쳐 보존한 개설 의도는 여기까지 왔으면 이룬 것이므로 지운다(JT-301)
  React.useEffect(() => {
    if (readIntent()?.kind === "create") clearIntent();
  }, []);

  const category = categories.find((c) => c.code === categoryCode) ?? null;

  const go = (next: 1 | 2 | 3) => {
    setStep(next);
    // 단계가 바뀌면 제목으로 포커스를 옮겨 화면 낭독기가 새 단계를 읽게 한다
    requestAnimationFrame(() => headingRef.current?.focus());
  };

  const chooseCategory = (code: string) => {
    if (code === categoryCode) return;
    setCategoryCode(code);
    setTab("partner");
    setVenueId(null);
  };

  const title = step === 1 ? t("step1Title") : step === 2 ? t("step2Title") : t("step3Title");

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
          onChange={setVenueId}
        />
      ) : null}

      <div className="flex gap-2">
        {step > 1 ? (
          <Button variant="secondary" offlineSafe className="flex-1" onClick={() => go(step === 3 ? 2 : 1)}>
            {t("back")}
          </Button>
        ) : null}
        {step < 3 ? (
          <Button
            offlineSafe
            className="flex-1"
            aria-disabled={(step === 1 ? !category : !venueId) || undefined}
            onClick={() => {
              if (step === 1 && category) go(2);
              else if (step === 2 && venueId) go(3);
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
