import { TIME_ZONE } from "@/lib/i18n/routing";

/**
 * 카드의 시각과 날짜 라벨(04 2절): Asia/Seoul 기준 "18:30" + "Today" / "Tomorrow" / "Sat, Dec 20".
 * now는 호출하는 쪽이 넘긴다(서버 조회 시각 등). 렌더마다 시계를 읽지 않아 결과가 일정하다.
 */
export type DayLabel = { kind: "today" } | { kind: "tomorrow" } | { kind: "date"; text: string };

function seoulDayNumber(date: Date): number {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date); // YYYY-MM-DD
  return Math.round(Date.parse(`${parts}T00:00:00Z`) / 86_400_000);
}

export function dayLabel(start: Date, now: Date, locale: string): DayLabel {
  const diff = seoulDayNumber(start) - seoulDayNumber(now);
  if (diff === 0) return { kind: "today" };
  if (diff === 1) return { kind: "tomorrow" };
  return {
    kind: "date",
    text: new Intl.DateTimeFormat(locale, {
      timeZone: TIME_ZONE,
      weekday: "short",
      month: "short",
      day: "numeric",
    }).format(start),
  };
}

/** 24시간제 "18:30" */
export function timeLabel(start: Date, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone: TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(start);
}

/** Asia/Seoul의 "오늘 0시"에서 days일 뒤 0시(UTC 시각). 서울은 서머타임이 없어 +9시간이 고정이다. */
const SEOUL_OFFSET_MS = 9 * 60 * 60 * 1000;
export function seoulMidnight(now: Date, days = 0): Date {
  return new Date((seoulDayNumber(now) + days) * 86_400_000 - SEOUL_OFFSET_MS);
}

/** 24시간제 초 단위 "19:12:05" (혜택 "Show to staff" 화면) */
export function clockLabel(at: Date, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone: TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).format(at);
}

/** 날짜만 "Dec 19"(서울 기준). 차단 목록의 차단 날짜 */
export function dateLabel(at: Date, locale: string): string {
  return new Intl.DateTimeFormat(locale, { timeZone: TIME_ZONE, month: "short", day: "numeric" }).format(at);
}
