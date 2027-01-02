"use client";

import { MapPin, Minus, Plus } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import * as React from "react";

import { useSignInPrompt } from "@/components/shell/sign-in-prompt";
import { VenueBadge } from "@/components/slot/venue-badge";
import { Button } from "@/components/ui/button";
import { ICON_PROPS } from "@/components/ui/icon";
import { useToast } from "@/components/ui/toast";
import { Link, useRouter } from "@/lib/i18n/navigation";
import { clearIntent, readIntent } from "@/lib/intent";
import { createSlotAction } from "@/lib/slot/actions";
import type { CreateErrorField, CreateErrorMessage, CreateStep } from "@/lib/slot/create";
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
import { confirmHoursBefore, startBounds, startDays, startWindow, type StartDay, type StartWindow } from "@/lib/slot/create-time";
import {
  venueTabs,
  venuesForTab,
  type CreateApproval,
  type CreateCategory,
  type CreateVenue,
  type VenueTab,
} from "@/lib/slot/create-venues";
import {
  EMPTY_PLACE,
  FREE_VENUE_ID,
  PLACE_ADDRESS_MAX,
  PLACE_NAME_MAX,
  freeVenue,
  placeErrors,
  type AreaOption,
  type PlaceField,
  type PlaceInput,
} from "@/lib/slot/free-place";
import { dayLabel, timeLabel } from "@/lib/slot/when";
import { cn } from "@/lib/utils";
import { HostGate } from "./host-gate";

/**
 * 모임 개설 단계(04 S4, "Step N of 5"). 1단계(카테고리)와 2단계(장소)는 JT-302, 3단계(시간)는 JT-303.
 * 4단계(인원·옵션)는 JT-304, 5단계(확인과 생성)는 JT-305. 단계 이동은 화면 상태일 뿐이고 개설은 create_slot이 판단한다.
 */
const TOTAL_STEPS = 5;
type Step = CreateStep;
/** 무료 취소 마감은 시작 2시간 전으로 개설 시 고정된다(create_slot: cancel_deadline = start − 2h, 01 3절) */
const FREE_CANCEL_HOURS = 2;
type ServerError = { step: CreateStep; field: CreateErrorField; message: CreateErrorMessage };

export type CreateWizardProps = {
  categories: CreateCategory[];
  venues: CreateVenue[];
  approvals: CreateApproval[];
  host: CreateHost;
  /** 장소 직접 입력의 지역 선택지(JT-313) */
  areas: AreaOption[];
  /** My 요청 카드의 "Host a table here"(?request=<id>, JT-703). 쓸 수 있는 승인 요청이면 그 장소를 고른 채 2단계에서 시작 */
  requestId?: string | null;
};

/** 승인 요청으로 시작할 값. 미사용·미만료 승인이고 카테고리와 장소가 보일 때만 */
function approvalPreset(
  requestId: string | null | undefined,
  { categories, venues, approvals }: Pick<CreateWizardProps, "categories" | "venues" | "approvals">,
): CreateApproval | null {
  if (!requestId) return null;
  const approval = approvals.find((a) => a.requestId === requestId);
  if (!approval) return null;
  const category = categories.find((c) => c.code === approval.categoryCode);
  const venue = venues.find((v) => v.id === approval.venueId);
  if (!category || !venue) return null;
  return venuesForTab(category, "confirmed", [venue], approvals).length ? approval : null;
}

export function CreateWizard({ categories, venues, approvals, host, areas, requestId = null }: CreateWizardProps) {
  const t = useTranslations("createSlot");
  const tErrors = useTranslations("errors");
  const router = useRouter();
  const toast = useToast();
  const signIn = useSignInPrompt();
  // 승인 요청으로 들어오면 2단계 Confirmed places에서 그 장소를 고른 채 시작한다. 쓸 수 없는 요청이면 1단계에서 안내
  const [preset] = React.useState(() => approvalPreset(requestId, { categories, venues, approvals }));
  const [presetMissing, setPresetMissing] = React.useState(() => !!requestId && !preset);
  const [step, setStep] = React.useState<Step>(preset ? 2 : 1);
  const [categoryCode, setCategoryCode] = React.useState<string | null>(preset?.categoryCode ?? null);
  const [tab, setTab] = React.useState<VenueTab>(preset ? "confirmed" : "partner");
  const [venueId, setVenueId] = React.useState<string | null>(preset?.venueId ?? null);
  // 2단계 "Your own place"(JT-313): 장소 이름·지역·주소. 오류는 "Next"를 누른 뒤부터 보인다
  const [place, setPlace] = React.useState<PlaceInput>(EMPTY_PLACE);
  const [placeChecked, setPlaceChecked] = React.useState(false);
  // 3단계: 선택 범위는 단계에 들어올 때의 현재 시각으로 계산한다(서버가 다시 검사한다)
  const [timeRange, setTimeRange] = React.useState<StartWindow | null>(null);
  const [days, setDays] = React.useState<StartDay[]>([]);
  const [dayKey, setDayKey] = React.useState<string | null>(null);
  const [start, setStart] = React.useState<string | null>(null);
  // 4단계: 카테고리·장소를 바꾸면 처음 값으로 돌아간다. 오류는 "Next"를 누른 뒤부터 보인다
  const [who, setWho] = React.useState<WhoInput | null>(null);
  const [whoChecked, setWhoChecked] = React.useState(false);
  // 5단계: create_slot이 거절하면 고칠 단계로 돌아가 입력 옆에 문구를 보인다. 그 값을 바꾸면 지운다
  const [serverError, setServerError] = React.useState<ServerError | null>(null);
  const [gate, setGate] = React.useState(false);
  const submitting = React.useRef(false);
  const headingRef = React.useRef<HTMLHeadingElement>(null);

  // 게이트를 거쳐 보존한 개설 의도는 여기까지 왔으면 이룬 것이므로 지운다(JT-301)
  React.useEffect(() => {
    if (readIntent()?.kind === "create") clearIntent();
  }, []);

  const category = categories.find((c) => c.code === categoryCode) ?? null;
  const venue =
    venueId === FREE_VENUE_ID
      ? category
        ? freeVenue(category, place, areas)
        : null
      : (venues.find((v) => v.id === venueId) ?? null);
  const placeErrs = placeChecked ? placeErrors(place) : {};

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
    setPresetMissing(false);
    if (code === categoryCode) return;
    setCategoryCode(code);
    setTab("partner");
    setVenueId(null);
    setStart(null);
    setWho(null);
    setWhoChecked(false);
    setServerError(null);
  };

  const chooseVenue = (id: string) => {
    if (id === venueId) return;
    setVenueId(id);
    setStart(null);
    setWho(null);
    setWhoChecked(false);
    setServerError(null);
  };

  // 직접 입력 탭을 고르면 그 장소를 고른 것이고, 다른 탭으로 나가면 고름을 푼다(목록에서 다시 고른다)
  const changeTab = (next: VenueTab) => {
    setTab(next);
    if (next === "free") chooseVenue(FREE_VENUE_ID);
    else if (venueId === FREE_VENUE_ID) {
      setVenueId(null);
      setServerError(null);
    }
  };

  const changePlace = (next: PlaceInput) => {
    setPlace(next);
    if (serverError?.step === 2) setServerError(null);
  };

  const nextFromPlace = () => {
    setPlaceChecked(true);
    const found = placeErrors(place);
    const first = PLACE_ORDER.find((field) => found[field]);
    if (!first) return go(3);
    requestAnimationFrame(() => document.getElementById(`place-${first}`)?.focus());
  };

  const chooseStart = (iso: string | null) => {
    setStart(iso);
    if (serverError?.step === 3) setServerError(null);
  };

  const changeWho = (next: WhoInput) => {
    setWho(next);
    if (serverError?.step === 4) setServerError(null);
  };

  const errorText = (message: CreateErrorMessage) =>
    message.kind === "create"
      ? t(`review.errors.${message.key}`)
      : message.kind === "message"
        ? tErrors(`rpc.${message.key}`, message.values)
        : tErrors("rpc.DEFAULT");
  const errorFor = (at: CreateStep) => (serverError?.step === at ? errorText(serverError.message) : null);

  const submit = async () => {
    // 버튼은 처리 중 비활성이지만(Button), 연속 탭이 같은 틱에 들어와도 한 번만 부른다
    if (submitting.current || !category || !venue || !start || !who) return;
    submitting.current = true;
    try {
      const free = venue.source === "user_added";
      const result = await createSlotAction({
        category: category.code,
        venueId: free ? null : venue.id,
        place: free ? { name: place.name.trim(), address: place.address.trim(), areaCode: place.areaCode } : null,
        start,
        min: who.min,
        max: who.max,
        womenOnly: who.womenOnly,
        similarAge: who.similarAge,
        language: who.language,
        title: who.title,
        note: who.note,
        details: who.details,
      });
      switch (result.kind) {
        case "created":
          toast.show({ message: t("review.created", { group: category.group }) });
          router.replace(`/slots/${result.slotId}`);
          return; // 이동하는 동안 다시 누르지 못하게 잠금을 풀지 않는다
        case "signedOut":
          signIn.open();
          break;
        case "hostGate":
          setGate(true);
          break;
        case "requestPlace":
          setTab("request");
          setServerError({ step: 2, field: "venue", message: { kind: "create", key: "approvalRequired" } });
          go(2);
          break;
        case "consent":
          // 바뀐 약관에 동의한 뒤 같은 화면에서 다시 개설한다(입력은 그대로)
          signIn.openConsent();
          break;
        case "failed":
          setServerError(result);
          if (result.step === 4) setWhoChecked(true);
          if (result.step !== 5) go(result.step);
          break;
      }
    } catch {
      // 네트워크 오류 등: 서버 결과를 받지 못했다
      setServerError({ step: 5, field: "form", message: { kind: "message", key: "DEFAULT", values: {} } });
    }
    submitting.current = false;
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

  if (gate) return <HostGate />;

  return (
    <section aria-labelledby="create-step-title" className="flex flex-col gap-4 pb-6" data-testid={`create-step-${step}`}>
      <div className="flex flex-col gap-1">
        <p className="text-label text-muted-foreground">{t("step", { n: step, total: TOTAL_STEPS })}</p>
        <h1 id="create-step-title" ref={headingRef} tabIndex={-1} className="text-title text-ink outline-none">
          {title}
        </h1>
      </div>

      {step === 1 ? (
        <>
          <ErrorNote text={errorFor(1)} />
          {presetMissing ? (
            <p role="status" className="rounded-card bg-surface-sunken p-3 text-body-sm text-ink" data-testid="request-unavailable">
              {t("requestUnavailable")}
            </p>
          ) : null}
          <StepCategory categories={categories} value={categoryCode} onChange={chooseCategory} />
        </>
      ) : step === 2 && category ? (
        <StepVenue
          category={category}
          tab={tab}
          onTab={changeTab}
          venues={venuesForTab(category, tab, venues, approvals)}
          allVenues={venues}
          approvedIds={new Set(approvals.filter((a) => a.categoryCode === category.code).map((a) => a.venueId))}
          value={venueId}
          onChange={chooseVenue}
          error={errorFor(2)}
          areas={areas}
          place={place}
          onPlace={changePlace}
          placeErrors={placeErrs}
        />
      ) : step === 3 ? (
        <StepTime
          days={days}
          dayKey={dayKey}
          onDay={setDayKey}
          value={start}
          onChange={chooseStart}
          error={errorFor(3)}
          latestEndLocal={timeRange?.latestEndLocal ?? null}
          approvals={venueApprovals}
        />
      ) : step === 4 && who && category ? (
        <StepWho
          value={who}
          onChange={changeWho}
          errors={errors}
          serverErrors={
            serverError?.step === 4 && (serverError.field === "max" || serverError.field === "womenOnly")
              ? { [serverError.field]: errorText(serverError.message) }
              : {}
          }
          group={category.group}
          cap={cap}
          canWomenOnly={whoCtx.canWomenOnly}
        />
      ) : step === 5 && category && venue && start && who ? (
        <StepReview
          category={category}
          venue={venue}
          start={start}
          who={who}
          confirmHours={confirmHoursBefore(category, venue)}
          address={venue.source === "user_added" ? place.address.trim() : null}
          usesApproval={venueApprovals.length > 0}
          error={errorFor(5)}
        />
      ) : null}

      {/* 200% 글꼴 확대에서 버튼이 넓어지면 두 줄로 내려간다(기본 너비 8rem, 평소에는 한 줄에 같은 너비) */}
      <div className="flex flex-wrap gap-2">
        {step > 1 ? (
          <Button variant="secondary" offlineSafe className="grow basis-32" onClick={() => go((step - 1) as Step)}>
            {t("back")}
          </Button>
        ) : null}
        {step === 5 ? (
          <Button className="grow basis-32" onClick={submit} data-testid="create-submit">
            {t("review.submit", { group: category?.group ?? "dining" })}
          </Button>
        ) : (
          <Button
            offlineSafe
            className="grow basis-32"
            aria-disabled={!canNext || undefined}
            onClick={() => {
              if (step === 4) nextFromWho();
              else if (step === 2 && venueId === FREE_VENUE_ID) nextFromPlace();
              else if (canNext) go((step + 1) as Step);
            }}
          >
            {t("next")}
          </Button>
        )}
      </div>
    </section>
  );
}

const PLACE_ORDER: PlaceField[] = ["name", "areaCode", "address"];

const WHO_ORDER: WhoField[] = ["min", "max", "womenOnly", "similarAge", "language", "title", "note", "details"];

function StepWho({
  value,
  onChange,
  errors,
  serverErrors,
  group,
  cap,
  canWomenOnly,
}: {
  value: WhoInput;
  onChange: (next: WhoInput) => void;
  errors: Partial<Record<WhoField, string>>;
  /** create_slot이 거절한 필드의 문구(이미 번역됨). 입력 검사 오류보다 먼저 보인다 */
  serverErrors: Partial<Record<WhoField, string>>;
  group: string;
  cap: number;
  canWomenOnly: boolean;
}) {
  const t = useTranslations("createSlot.who");
  const tLang = useTranslations("onboarding.languageNames");
  const set = <K extends WhoField>(field: K, next: WhoInput[K]) => onChange({ ...value, [field]: next });
  const error = (field: WhoField) => {
    if (serverErrors[field]) return serverErrors[field];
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
      <p className="text-body-sm text-muted-foreground" data-testid="host-link-note">
        {t("hostLinkNote", { group })}
      </p>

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

const INPUT_CLASS = "min-h-11 w-full rounded-input border border-border-strong bg-surface px-3 text-body text-ink aria-invalid:border-destructive";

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
  allVenues,
  approvedIds,
  value,
  onChange,
  error,
  areas,
  place,
  onPlace,
  placeErrors: placeErrs,
}: {
  category: CreateCategory;
  tab: VenueTab;
  onTab: (tab: VenueTab) => void;
  venues: CreateVenue[];
  /** 탭을 정할 때 쓰는 전체 장소(내 점포가 있으면 "Your store" 탭) */
  allVenues: CreateVenue[];
  approvedIds: Set<string>;
  value: string | null;
  onChange: (id: string) => void;
  error: string | null;
  areas: AreaOption[];
  place: PlaceInput;
  onPlace: (place: PlaceInput) => void;
  placeErrors: Partial<Record<PlaceField, string>>;
}) {
  const t = useTranslations("createSlot");
  const tDetail = useTranslations("slotDetail");
  const tabs = venueTabs(category, allVenues);
  const id = React.useId();

  return (
    <div className="flex flex-col gap-3">
      <ErrorNote text={error} />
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
        {tab === "free" ? (
          <FreePlaceForm areas={areas} value={place} onChange={onPlace} errors={placeErrs} />
        ) : tab === "request" ? (
          <div className="flex flex-col gap-3 rounded-card bg-surface-sunken p-4">
            <p className="text-body text-ink">{t("request.body")}</p>
            <p className="text-body-sm text-muted-foreground">{t("request.hint")}</p>
            <Button asChild variant="secondary" className="w-full">
              <Link href={{ pathname: "/slots/request", query: { category: category.code } }}>{t("request.cta")}</Link>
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
  error,
}: {
  days: StartDay[];
  dayKey: string | null;
  onDay: (key: string) => void;
  value: string | null;
  onChange: (iso: string | null) => void;
  latestEndLocal: string | null;
  /** 승인 요청 장소면 그 요청들(승인 시간대와 최대 인원 안내) */
  approvals: CreateApproval[];
  /** create_slot이 거절한 이유(시간 관련). 시간 선택 아래에 보인다 */
  error: string | null;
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
      <div className="flex flex-col gap-3">
        <ErrorNote text={error} />
        <p className="text-body text-muted-foreground" data-testid="no-times">
          {t("none")}
        </p>
      </div>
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
                // relative: sr-only 라디오가 가로 스크롤 줄 밖으로 나가 화면을 넓히지 않게 한다
                "relative flex min-h-11 shrink-0 cursor-pointer items-center rounded-chip border px-4 text-label whitespace-nowrap has-focus-visible:ring-2 has-focus-visible:ring-ring",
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
          aria-describedby={error ? `${id}-range ${id}-error` : `${id}-range`}
          aria-invalid={error ? true : undefined}
          className="min-h-11 rounded-input border border-border-strong bg-surface px-3 text-body text-ink aria-invalid:border-destructive"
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
        {error ? (
          <p id={`${id}-error`} role="alert" className="text-body-sm text-destructive" data-testid="start-error">
            {error}
          </p>
        ) : null}
        {latestEndLocal ? (
          <p className="text-body-sm text-muted-foreground" data-testid="end-limit">
            {t("endBy", { time: latestEndLocal })}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/** 단계 위쪽의 오류 문구(create_slot 거절). 바로 읽히도록 role="alert" */
/** 2단계 "Your own place"(JT-313): 장소 이름, 지역, 주소. 형식은 placeSchema, 최종 판단은 create_free_venue_slot */
function FreePlaceForm({
  areas,
  value,
  onChange,
  errors,
}: {
  areas: AreaOption[];
  value: PlaceInput;
  onChange: (place: PlaceInput) => void;
  errors: Partial<Record<PlaceField, string>>;
}) {
  const t = useTranslations("createSlot.free");
  const set = (field: PlaceField, next: string) => onChange({ ...value, [field]: next });
  const field = (name: PlaceField, label: string, control: (props: FieldProps) => React.ReactNode, hint?: string) => {
    const id = `place-${name}`;
    const error = errors[name] ? t(`errors.${errors[name] as "nameRequired"}`) : null;
    const described = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(" ");
    return (
      <div className="flex flex-col gap-2">
        <label htmlFor={id} className="text-label text-ink">
          {label}
        </label>
        {control({ id, "aria-invalid": error ? true : undefined, "aria-describedby": described || undefined })}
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
  };

  return (
    <div className="flex flex-col gap-4" data-testid="free-place">
      <p className="rounded-card bg-surface-sunken p-3 text-body-sm text-ink">{t("body")}</p>
      {field("name", t("name"), (props) => (
        <input
          {...props}
          type="text"
          maxLength={PLACE_NAME_MAX}
          autoComplete="off"
          value={value.name}
          onChange={(e) => set("name", e.target.value)}
          className={INPUT_CLASS}
        />
      ))}
      {field("areaCode", t("area"), (props) => (
        <select {...props} value={value.areaCode} onChange={(e) => set("areaCode", e.target.value)} className={INPUT_CLASS}>
          <option value="">{t("areaPlaceholder")}</option>
          {areas.map((area) => (
            <option key={area.code} value={area.code}>
              {area.label}
            </option>
          ))}
        </select>
      ))}
      {field(
        "address",
        t("address"),
        (props) => (
          <input
            {...props}
            type="text"
            maxLength={PLACE_ADDRESS_MAX}
            autoComplete="street-address"
            value={value.address}
            onChange={(e) => set("address", e.target.value)}
            className={INPUT_CLASS}
          />
        ),
        t("addressHelp"),
      )}
    </div>
  );
}

function ErrorNote({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <p role="alert" className="rounded-card bg-surface-sunken p-3 text-body-sm text-destructive" data-testid="create-error">
      {text}
    </p>
  );
}

function StepReview({
  category,
  venue,
  start,
  who,
  confirmHours,
  usesApproval,
  error,
  address,
}: {
  category: CreateCategory;
  venue: CreateVenue;
  start: string;
  who: WhoInput;
  confirmHours: number | null;
  /** 승인 요청(1회용)으로 여는 경우 */
  usesApproval: boolean;
  error: string | null;
  /** 직접 입력 장소의 주소(JT-313) */
  address: string | null;
}) {
  const t = useTranslations("createSlot.review");
  const tFree = useTranslations("createSlot.free");
  const tWho = useTranslations("createSlot.who");
  const tLang = useTranslations("onboarding.languageNames");
  const tCard = useTranslations("slotCard");
  const tCommon = useTranslations("common");
  const locale = useLocale();
  const [now] = React.useState(() => new Date());
  const when = (date: Date) => {
    const label = dayLabel(date, now, locale);
    return `${label.kind === "date" ? label.text : tCard(label.kind)} ${timeLabel(date, locale)}`;
  };
  const startDate = new Date(start);
  const freeCancel = new Date(startDate.getTime() - FREE_CANCEL_HOURS * 3_600_000);
  const group = category.group;
  const options = [
    who.womenOnly ? tWho("womenOnly") : null,
    who.similarAge ? tWho("similarAge") : null,
  ].filter((x): x is string => !!x);
  const rows: [string, string][] = [
    [t("what"), category.label],
    [t("where"), address ? [venue.name, venue.areaLabel].filter(Boolean).join(", ") : venue.name],
    [t("when"), `${when(startDate)} (${tCommon("seoulTime")})`],
    [t("seats"), t("seatsValue", { min: who.min, max: who.max })],
    [tWho("language"), `${tLang(who.language as "EN")} (${who.language})`],
    [tWho("title"), who.title.trim()],
  ];
  if (address) rows.splice(2, 0, [tFree("address"), address]);
  if (who.note.trim()) rows.push([t("note"), who.note.trim()]);
  if (options.length) rows.push([t("options"), options.join(", ")]);

  return (
    <div className="flex flex-col gap-4">
      <ErrorNote text={error} />
      <dl className="flex flex-col gap-3 rounded-card border border-border bg-surface p-4" data-testid="review-summary">
        {rows.map(([label, value]) => (
          <div key={label} className="flex flex-col gap-0.5">
            <dt className="text-caption text-muted-foreground">{label}</dt>
            <dd className="text-body text-ink break-words whitespace-pre-line">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-body-sm text-ink" data-testid="review-free-cancel">
        {t("freeCancel", { when: when(freeCancel) })}
      </p>
      <p className="text-body-sm text-muted-foreground" data-testid="review-auto-cancel">
        {confirmHours === null
          ? t("autoCancelNoHours", { min: who.min, group })
          : t("autoCancel", { min: who.min, hours: confirmHours, group })}
      </p>
      {/* 제휴가 아닌 장소는 체크인이 호스트 코드다(BR-21, create_slot이 정한다). 장소 값으로만 판단한다 */}
      {venue.source !== "partner" ? (
        <p className="text-body-sm text-muted-foreground" data-testid="review-host-code">
          {t("hostCode", { group })}
        </p>
      ) : null}
      {usesApproval ? (
        <p className="text-body-sm text-muted-foreground" data-testid="review-approval">
          {t("approvalOnce", { group })}
        </p>
      ) : null}
      {/* 호스트 역할 안내(가이드·사업자가 아님, 금전 수수 금지). 약관 본문은 /terms */}
      <p className="text-body-sm text-muted-foreground" data-testid="review-host-note">
        {t("hostNote")}{" "}
        <Link href="/terms" className="text-ink underline underline-offset-2">
          {t("hostTerms")}
        </Link>
      </p>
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
