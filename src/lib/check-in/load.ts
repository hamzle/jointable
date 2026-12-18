import "server-only";

import type { Db } from "@/lib/rpc/call";

/** 체크인 화면에 필요한 내 참가 정보. 사용자 세션으로 읽는다(participants는 본인 행만, RLS) */
export type CheckInTarget = {
  slotId: string;
  title: string;
  start: string;
  end: string;
  slotStatus: string;
  checkinMethod: string;
  group: string;
  venue: string;
  participantStatus: string;
  hosting: boolean;
  min: number;
};

export class CheckInLoadError extends Error {
  constructor(readonly code: string | undefined) {
    super("check-in load failed");
  }
}

const DEFAULT_GROUP = "dining";
const ACTIVE_PARTICIPANT: readonly string[] = ["joined", "checked_in"];

/** 내가 참여 중(joined/checked_in)인 모임이면 정보를, 아니면 null */
export async function loadCheckInTarget(
  db: Db,
  { userId, slotId, locale }: { userId: string; slotId: string; locale: string },
): Promise<CheckInTarget | null> {
  const { data, error } = await db
    .from("participants")
    .select(
      "status, slots(id, host_id, title, start_time, end_time, status, min_participants, checkin_method, venues(name_ko, name_en), activity_categories(group_code))",
    )
    .eq("user_id", userId)
    .eq("slot_id", slotId)
    .maybeSingle();
  if (error) throw new CheckInLoadError(error.code);
  const s = data?.slots;
  if (!data || !s || !ACTIVE_PARTICIPANT.includes(data.status)) return null;
  return {
    slotId: s.id,
    title: s.title,
    start: s.start_time,
    end: s.end_time,
    slotStatus: s.status,
    checkinMethod: s.checkin_method,
    group: s.activity_categories?.group_code ?? DEFAULT_GROUP,
    venue: s.venues ? (locale === "ko" ? s.venues.name_ko : (s.venues.name_en ?? s.venues.name_ko)) : "",
    participantStatus: data.status,
    hosting: s.host_id === userId,
    min: s.min_participants,
  };
}
