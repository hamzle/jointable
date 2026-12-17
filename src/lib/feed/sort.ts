import { seoulMidnight } from "@/lib/slot/when";
import type { DateFilter } from "./filters";

/**
 * 피드 정렬(04 S2): 시작 시각 빠른 순 → 같은 시각이면 마감(full)을 뒤로 → 채운 비율이 높은 순
 * → 성사까지 남은 인원이 적은 순 → id(순서를 고정하기 위해).
 */
export type SortableSlot = {
  id: string;
  startTime: string;
  status: string;
  joined: number;
  min: number;
  max: number;
};

export function compareFeedSlots(a: SortableSlot, b: SortableSlot): number {
  const byTime = Date.parse(a.startTime) - Date.parse(b.startTime);
  if (byTime !== 0) return byTime;
  const full = Number(a.status === "full") - Number(b.status === "full");
  if (full !== 0) return full;
  const byRatio = b.joined / b.max - a.joined / a.max;
  if (byRatio !== 0) return byRatio;
  const byNeeded = Math.max(a.min - a.joined, 0) - Math.max(b.min - b.joined, 0);
  if (byNeeded !== 0) return byNeeded;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function sortFeed<T extends SortableSlot>(slots: readonly T[]): T[] {
  return [...slots].sort(compareFeedSlots);
}

/** 날짜 칩의 시작 시각 범위(Asia/Seoul 날짜 기준). from은 포함, to는 제외. */
export function dateRange(filter: DateFilter, now: Date): { from: Date; to: Date } {
  switch (filter) {
    case "today":
      return { from: now, to: seoulMidnight(now, 1) };
    case "tomorrow":
      return { from: seoulMidnight(now, 1), to: seoulMidnight(now, 2) };
    case "week":
      return { from: now, to: seoulMidnight(now, 7) };
  }
}
