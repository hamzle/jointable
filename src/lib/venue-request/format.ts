/** 요청 카드 상태(04 S4b 요청 상태 표). approved 중 모임을 만든 것은 used */
export type RequestState = "new" | "contacting" | "approved" | "used" | "rejected" | "expired" | "cancelled";
/** 거절 사유(resolve_venue_request의 p_reject_reason 값) */
export const REJECT_REASONS = ["closed", "no_group", "too_far", "type_not_allowed", "no_answer", "other"] as const;
export type RejectReason = (typeof REJECT_REASONS)[number];

/**
 * 요청 카드의 남은 시간(04 S4b: 승인된 요청은 승인 시간대가 끝나면 만료되므로 남은 시간을 표시). 분 단위 내림.
 * 하루 이상이면 일·시간, 한 시간 이상이면 시간·분, 그 밖은 분.
 */
export type TimeLeft =
  | { key: "leftDays"; values: { days: number; hours: number } }
  | { key: "leftHours"; values: { hours: number; minutes: number } }
  | { key: "leftMinutes"; values: { minutes: number } };

export function timeLeft(end: Date, now: Date): TimeLeft {
  const minutes = Math.max(0, Math.floor((end.getTime() - now.getTime()) / 60_000));
  if (minutes >= 24 * 60) {
    return { key: "leftDays", values: { days: Math.floor(minutes / 1440), hours: Math.floor((minutes % 1440) / 60) } };
  }
  if (minutes >= 60) return { key: "leftHours", values: { hours: Math.floor(minutes / 60), minutes: minutes % 60 } };
  return { key: "leftMinutes", values: { minutes } };
}
