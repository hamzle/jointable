/**
 * 내 일정 카드의 체크인 버튼 상태(04 S5, 01 3절 체크인 창, BR-07). 화면 표시용이며 최종 판단은 서버가 한다
 * (SLOT_NOT_CONFIRMED, OUT_OF_WINDOW, ALREADY_CHECKED_IN).
 * - 확정(confirmed/full)된 모임만, 시작 30분 전부터 종료까지, 참여 중(joined)일 때 누를 수 있다
 */
export const CHECKIN_OPENS_MIN = 30;
const OPEN_MS = CHECKIN_OPENS_MIN * 60_000;

export type CheckinSlot = { status: string; start: string; end: string };

export type CheckinState =
  | { kind: "checkedIn" }
  | { kind: "ready" }
  | { kind: "notConfirmed" }
  | { kind: "opensAt"; at: Date }
  | { kind: "closed" };

const CONFIRMED: readonly string[] = ["confirmed", "full"];

export function checkinState(slot: CheckinSlot, participantStatus: string, now: Date): CheckinState {
  if (participantStatus === "checked_in") return { kind: "checkedIn" };
  const opens = Date.parse(slot.start) - OPEN_MS;
  const t = now.getTime();
  if (t > Date.parse(slot.end)) return { kind: "closed" };
  if (!CONFIRMED.includes(slot.status)) return { kind: "notConfirmed" };
  if (t < opens) return { kind: "opensAt", at: new Date(opens) };
  return { kind: "ready" };
}

/** 화면이 다시 계산해야 하는 다음 시각(체크인 창 열림, 시작, 종료). 없으면 null */
export function nextBoundary(slot: CheckinSlot, now: Date): number | null {
  const t = now.getTime();
  const marks = [Date.parse(slot.start) - OPEN_MS, Date.parse(slot.start), Date.parse(slot.end) + 1];
  const next = marks.filter((m) => m > t).sort((a, b) => a - b)[0];
  return next ?? null;
}

/** "in 2 h 10 min" 같은 남은 시간. 시작했으면 null */
export function untilStart(start: string, now: Date): { hours: number; minutes: number } | null {
  const ms = Date.parse(start) - now.getTime();
  if (ms <= 0) return null;
  const total = Math.ceil(ms / 60_000);
  return { hours: Math.floor(total / 60), minutes: total % 60 };
}

export type HostCodeSlot = CheckinSlot & { hosting: boolean; checkinMethod: string };

/**
 * 호스트의 "Show check-in code" 노출(04 S5 host_code, 01 G9, JT-404). 체크인 방식은 슬롯 값으로 정한다.
 * - 내가 호스트이고 host_code 모임이며 확정(confirmed/full)됐고 체크인 창(시작 30분 전~종료) 안일 때만
 * - issue_checkin_code는 확정 여부를 보지 않으므로(G9) 확정 전에는 화면에서 숨긴다
 */
export function hostCodeAvailable(slot: HostCodeSlot, now: Date): boolean {
  if (!slot.hosting || slot.checkinMethod !== "host_code" || !CONFIRMED.includes(slot.status)) return false;
  const t = now.getTime();
  return t >= Date.parse(slot.start) - OPEN_MS && t <= Date.parse(slot.end);
}
