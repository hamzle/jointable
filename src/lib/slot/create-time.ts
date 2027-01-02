import { z } from "zod";

import type { CreateApproval, CreateCategory, CreateVenue } from "./create-venues";

/**
 * 개설 3단계(시간)의 선택 범위(01 3절·3.1, BR-18~20, 04 S4). 카테고리 값만 읽고 시간 값을 코드에 두지 않는다.
 * create_slot의 시간 검사를 화면에서 미리 따라 하는 것이며 최종 판단은 RPC가 한다
 * (START_TOO_SOON, START_TOO_FAR, END_TOO_LATE, APPROVAL_OUT_OF_RANGE).
 * - 최소 여유: 비제휴 흐름이면 non_partner_rules.min_lead_hours, 아니면 rules.min_lead_hours
 * - 최대 여유: rules.max_lead_hours(비제휴 흐름도 같은 값). 없으면 상한 없음
 * - 종료 상한: rules.latest_end_local(Asia/Seoul 'HH:MM'), 종료 = 시작 + default_duration_min
 * - 승인 요청 장소(상시 허용이 없는 비제휴 장소): 승인 시간대 안에서 시작하고 끝나야 한다
 */

/** activity_categories.rules / non_partner_rules(JSONB). 모르는 키는 무시한다 */
const leadRulesSchema = z.looseObject({
  min_lead_hours: z.number().nonnegative().optional(),
  max_lead_hours: z.number().positive().optional(),
  confirm_hours_before: z.number().nonnegative().optional(),
  request_lead_hours: z.number().nonnegative().optional(),
  latest_end_local: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .optional(),
});

export type TimeRules = {
  minLeadHours: number | null;
  maxLeadHours: number | null;
  latestEndLocal: string | null;
  nonPartnerMinLeadHours: number | null;
  /** 자동 취소 판정 시각(시작 N시간 전). 5단계 안내용 */
  confirmHoursBefore: number | null;
  nonPartnerConfirmHoursBefore: number | null;
  /** 장소 요청 마감(희망 시작 N시간 전, non_partner_rules.request_lead_hours). 없으면 null(서버 기본값) */
  requestLeadHours: number | null;
  durationMin: number;
};

export function parseTimeRules(rules: unknown, nonPartnerRules: unknown, durationMin: number): TimeRules {
  const main = leadRulesSchema.safeParse(rules ?? {});
  const nonPartner = leadRulesSchema.safeParse(nonPartnerRules ?? {});
  const r = main.success ? main.data : {};
  const np = nonPartner.success ? nonPartner.data : {};
  return {
    minLeadHours: r.min_lead_hours ?? null,
    maxLeadHours: r.max_lead_hours ?? null,
    latestEndLocal: r.latest_end_local ?? null,
    nonPartnerMinLeadHours: np.min_lead_hours ?? null,
    confirmHoursBefore: r.confirm_hours_before ?? null,
    nonPartnerConfirmHoursBefore: np.confirm_hours_before ?? null,
    requestLeadHours: np.request_lead_hours ?? null,
    durationMin,
  };
}

export const SLOT_STEP_MIN = 30;
const STEP_MS = SLOT_STEP_MIN * 60_000;
const HOUR_MS = 3_600_000;
/** 서울은 서머타임이 없어 +9시간이 고정이다 */
const SEOUL_OFFSET_MS = 9 * HOUR_MS;
/** 최대 여유가 없는 카테고리에서 날짜를 몇 개까지 보여 줄지(화면 표시 범위일 뿐 규칙이 아니다) */
export const OPEN_ENDED_DAYS = 14;

export type StartWindow = {
  /** 이 시각 이후(포함)부터 시작 가능 */
  earliest: Date;
  /** 이 시각까지(포함) 시작 가능. null이면 상한 없음 */
  latest: Date | null;
  durationMin: number;
  latestEndLocal: string | null;
  /** 승인 요청 장소면 시작 가능한 구간들(시작 ~ 종료 − 모임 길이), 아니면 null */
  approvals: { start: Date; end: Date }[] | null;
};

export function isNonPartnerFlow(category: CreateCategory, venue: CreateVenue): boolean {
  // 자기 점포(store)와 직접 입력 장소(user_added)는 승인 흐름이 아니고 제휴 시간 규칙을 쓴다(D-21b·c, create_slot 7번)
  return (
    category.requiresPartnerVenue && venue.source !== "partner" && venue.source !== "store" && venue.source !== "user_added"
  );
}

export function startWindow(
  category: CreateCategory,
  venue: CreateVenue,
  approvals: CreateApproval[],
  now: Date,
): StartWindow {
  const rules = category.time;
  const nonPartner = isNonPartnerFlow(category, venue);
  const minLead = nonPartner ? rules.nonPartnerMinLeadHours : rules.minLeadHours;
  const durationMs = rules.durationMin * 60_000;
  const mine = approvals.filter((a) => a.categoryCode === category.code && a.venueId === venue.id);
  // 점포의 상시 허용이 있으면 승인 요청이 없어도 개설할 수 있으므로 시간대 제한을 두지 않는다(create_slot 13번)
  const useApprovals = nonPartner && !venue.standingApproval && mine.length > 0;
  return {
    earliest: new Date(now.getTime() + (minLead ?? 0) * HOUR_MS),
    latest: rules.maxLeadHours === null ? null : new Date(now.getTime() + rules.maxLeadHours * HOUR_MS),
    durationMin: rules.durationMin,
    latestEndLocal: rules.latestEndLocal,
    approvals: useApprovals
      ? mine.map((a) => ({ start: new Date(a.start), end: new Date(Date.parse(a.end) - durationMs) }))
      : null,
  };
}

function seoulMinutesOfDay(date: Date): number {
  const ms = (date.getTime() + SEOUL_OFFSET_MS) % 86_400_000;
  return Math.floor(ms / 60_000);
}

function localMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

/** create_slot과 같은 판단: 최소·최대 여유, 종료 상한(서울 시각의 시:분 비교), 승인 시간대 */
export function isStartAllowed(start: Date, window: StartWindow): boolean {
  const t = start.getTime();
  if (t < window.earliest.getTime()) return false;
  if (window.latest && t > window.latest.getTime()) return false;
  if (window.latestEndLocal) {
    const end = new Date(t + window.durationMin * 60_000);
    if (seoulMinutesOfDay(end) > localMinutes(window.latestEndLocal)) return false;
  }
  if (window.approvals && !window.approvals.some((a) => t >= a.start.getTime() && t <= a.end.getTime())) {
    return false;
  }
  return true;
}

export type StartDay = {
  /** 서울 날짜 YYYY-MM-DD */
  key: string;
  /** 그날 0시(서울) */
  midnight: Date;
  /** 그날의 30분 단위 시작 시각 전부와 선택 가능 여부 */
  times: { start: Date; allowed: boolean }[];
};

function seoulDayIndex(date: Date): number {
  return Math.floor((date.getTime() + SEOUL_OFFSET_MS) / 86_400_000);
}

function dayKey(index: number): string {
  return new Date(index * 86_400_000).toISOString().slice(0, 10);
}

/** 선택 가능한 시각이 하나라도 있는 날짜만, 이른 날짜부터 */
export function startDays(window: StartWindow): StartDay[] {
  const first = seoulDayIndex(window.earliest);
  const lastBound =
    window.latest ??
    (window.approvals?.length
      ? new Date(Math.max(...window.approvals.map((a) => a.end.getTime())))
      : new Date(window.earliest.getTime() + OPEN_ENDED_DAYS * 86_400_000));
  const last = seoulDayIndex(lastBound);
  const days: StartDay[] = [];
  for (let index = first; index <= last; index++) {
    const midnight = new Date(index * 86_400_000 - SEOUL_OFFSET_MS);
    const times = Array.from({ length: 86_400_000 / STEP_MS }, (_, i) => {
      const start = new Date(midnight.getTime() + i * STEP_MS);
      return { start, allowed: isStartAllowed(start, window) };
    });
    if (times.some((x) => x.allowed)) days.push({ key: dayKey(index), midnight, times });
  }
  return days;
}

/** 선택 가능한 가장 이른/늦은 시각(안내 문구용) */
export function startBounds(days: StartDay[]): { first: Date; last: Date } | null {
  const allowed = days.flatMap((d) => d.times.filter((x) => x.allowed).map((x) => x.start));
  const first = allowed[0];
  const last = allowed[allowed.length - 1];
  return first && last ? { first, last } : null;
}

/** 자동 취소 안내 시각(시작 N시간 전). 비제휴 흐름은 non_partner_rules 값. 값이 없으면 null(시간 없이 안내) */
export function confirmHoursBefore(category: CreateCategory, venue: CreateVenue): number | null {
  return isNonPartnerFlow(category, venue)
    ? category.time.nonPartnerConfirmHoursBefore
    : category.time.confirmHoursBefore;
}
