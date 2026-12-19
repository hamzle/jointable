import "server-only";

import { benefitViews, type BenefitView } from "@/lib/check-in/benefit";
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
  participantId: string;
  venueId: string | null;
  /** 체크인 인원(slots.checked_in_count)과 참여 인원(joined_count, 체크인 포함) */
  checkedInCount: number;
  joinedCount: number;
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
      "id, status, slots(id, host_id, title, start_time, end_time, status, min_participants, checkin_method, venue_id, joined_count, checked_in_count, venues(name_ko, name_en), activity_categories(group_code))",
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
    participantId: data.id,
    venueId: s.venue_id,
    checkedInCount: s.checked_in_count,
    joinedCount: s.joined_count,
  };
}

/**
 * 체크인 성공 화면의 혜택 카드(JT-406). 장소 혜택(활성만, RLS)과 내 발급 행(본인 참가 행, RLS)을 사용자 세션으로 읽는다.
 */
export async function loadMyBenefits(
  db: Db,
  { target, locale, now }: { target: CheckInTarget; locale: string; now: Date },
): Promise<BenefitView[]> {
  if (!target.venueId) return [];
  const [benefits, redemptions] = await Promise.all([
    db
      .from("venue_benefits")
      .select("id, benefit_text, min_checked_in, valid_from, valid_to")
      .eq("venue_id", target.venueId),
    db.from("benefit_redemptions").select("benefit_id, redeemed_at").eq("participant_id", target.participantId),
  ]);
  if (benefits.error) throw new CheckInLoadError(benefits.error.code);
  if (redemptions.error) throw new CheckInLoadError(redemptions.error.code);
  return benefitViews({
    benefits: benefits.data,
    redemptions: redemptions.data,
    checkedIn: target.checkedInCount,
    locale,
    now,
  });
}
