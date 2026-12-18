import "server-only";

import type { Db } from "@/lib/rpc/call";

/**
 * 내 일정(04 S5). 사용자 세션으로 읽는다: participants는 본인 행만, slots는 내가 참여한 모임이면 지난 것도 보인다(RLS).
 * - Upcoming: 참여 중(joined/checked_in)이고 모임이 진행 중(open/confirmed/full)이며 아직 끝나지 않은 것, 이른 순
 * - Past: 끝났거나(종료 시각 경과, completed) 취소된 모임, 최근 순. 내가 나간 모임(참가 취소)은 모임이 취소된 경우만 보인다
 */
export type MyItem = {
  slotId: string;
  title: string;
  start: string;
  end: string;
  slotStatus: string;
  joined: number;
  min: number;
  max: number;
  checkinMethod: string;
  cancelDeadline: string;
  hosting: boolean;
  group: string;
  venue: string | null;
  participantStatus: string;
  shareSocial: boolean;
};

export type PastLabel = "completed" | "cancelled" | "noShow";
export type MySchedule = { upcoming: MyItem[]; past: (MyItem & { label: PastLabel })[]; hasLink: boolean };

export const PAST_LIMIT = 30;
const ACTIVE_SLOT: readonly string[] = ["open", "confirmed", "full"];
const ACTIVE_PARTICIPANT: readonly string[] = ["joined", "checked_in"];
/** 카테고리가 꺼져 RLS로 안 보이면 문구는 기본 그룹(table)으로 */
const DEFAULT_GROUP = "dining";

export class MyScheduleError extends Error {
  constructor(readonly step: string, readonly code: string | undefined) {
    super(`my schedule ${step} failed`);
  }
}

export function pastLabel(item: Pick<MyItem, "participantStatus" | "slotStatus">): PastLabel {
  if (item.participantStatus === "no_show") return "noShow";
  if (item.slotStatus === "cancelled") return "cancelled";
  return "completed";
}

export async function loadMySchedule(
  db: Db,
  { userId, locale, now }: { userId: string; locale: string; now: Date },
): Promise<MySchedule> {
  const [rowsRes, linksRes] = await Promise.all([
    db
      .from("participants")
      .select(
        "status, share_social, slots(id, title, start_time, end_time, status, joined_count, min_participants, max_participants, checkin_method, cancel_deadline, host_id, venues(name_ko, name_en), activity_categories(group_code))",
      )
      .eq("user_id", userId),
    db.from("social_links").select("id", { count: "exact", head: true }).eq("user_id", userId),
  ]);
  if (rowsRes.error) throw new MyScheduleError("participants", rowsRes.error.code);
  if (linksRes.error) throw new MyScheduleError("social", linksRes.error.code);

  const items: MyItem[] = rowsRes.data.flatMap((row) => {
    const s = row.slots;
    if (!s) return [];
    return [
      {
        slotId: s.id,
        title: s.title,
        start: s.start_time,
        end: s.end_time,
        slotStatus: s.status,
        joined: s.joined_count,
        min: s.min_participants,
        max: s.max_participants,
        checkinMethod: s.checkin_method,
        cancelDeadline: s.cancel_deadline,
        hosting: s.host_id === userId,
        group: s.activity_categories?.group_code ?? DEFAULT_GROUP,
        venue: s.venues ? (locale === "ko" ? s.venues.name_ko : (s.venues.name_en ?? s.venues.name_ko)) : null,
        participantStatus: row.status,
        shareSocial: row.share_social,
      },
    ];
  });

  const t = now.getTime();
  const upcoming = items
    .filter(
      (i) =>
        ACTIVE_PARTICIPANT.includes(i.participantStatus) && ACTIVE_SLOT.includes(i.slotStatus) && Date.parse(i.end) > t,
    )
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  const upcomingIds = new Set(upcoming.map((i) => i.slotId));
  const past = items
    .filter((i) => !upcomingIds.has(i.slotId))
    .filter((i) => i.slotStatus === "cancelled" || i.slotStatus === "completed" || Date.parse(i.end) <= t)
    .filter((i) => i.participantStatus !== "cancelled" || i.slotStatus === "cancelled")
    .sort((a, b) => Date.parse(b.start) - Date.parse(a.start))
    .slice(0, PAST_LIMIT)
    .map((i) => ({ ...i, label: pastLabel(i) }));

  return { upcoming, past, hasLink: (linksRes.count ?? 0) > 0 };
}
