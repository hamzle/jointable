import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import type { ProfileChipProps } from "@/components/slot/profile-chip";
import { areaLabel, type FeedContext } from "@/lib/entry/context";
import { localized } from "@/lib/feed/query";
import { getSlotPlaceAddress } from "@/lib/rpc/user";
import type { Database } from "@/types/database";

/**
 * 모임 상세 조회(04 S3, 02 7절). 사용자 세션 클라이언트로 읽어 RLS가 그대로 적용된다.
 * - 진행 중(open/confirmed/full)은 누구나, 취소·완료는 호스트와 참가자만 보인다(slots_read)
 * - 참가자는 slot_roster 뷰만 읽는다. users를 직접 조회하지 않는다
 * - 장소가 approved가 아니면 venues 행이 보이지 않는다(G19) → venue null
 */
type Db = SupabaseClient<Database>;

export type DetailMember = ProfileChipProps & {
  userId: string;
  role: "host" | "guest";
  snsVerified: boolean;
  idVerified: boolean;
  /** 제휴 점포(D-21j, JT-312b) */
  storePartner: boolean;
};

export type SlotDetail = {
  id: string;
  title: string;
  description: string | null;
  startTime: string;
  endTime: string;
  status: string;
  group: string;
  joined: number;
  min: number;
  max: number;
  womenOnly: boolean;
  mainLanguage: string | null;
  meetingPoint: string | null;
  costNote: string | null;
  ticketPolicy: string;
  cancelDeadline: string;
  venueSource: string;
  venue: {
    name: string;
    address: string;
    /** 직접 입력 장소(user_added, JT-313)의 주소. 로그인 사용자에게만(get_slot_place_address), 아니면 null */
    placeAddress: string | null;
    areaLabel: string | null;
    officialUrl: string | null;
  } | null;
  walkMinutes: number | null;
  benefit: { text: string; minCheckedIn: number } | null;
  members: DetailMember[];
};

export class SlotDetailError extends Error {
  constructor(readonly step: string, readonly code: string | undefined) {
    super(`slot detail ${step} failed`);
  }
}

const idSchema = z.guid();
/** 공식 링크는 http(s)만 연다(javascript: 등 차단) */
const urlSchema = z.url({ protocol: /^https?$/ });

export async function loadSlotDetail(
  db: Db,
  { id, locale, context }: { id: string; locale: string; context: FeedContext | null },
): Promise<SlotDetail | null> {
  if (!idSchema.safeParse(id).success) return null;

  const slotRes = await db
    .from("slots")
    .select(
      "id, title, description, start_time, end_time, status, joined_count, min_participants, max_participants, women_only, main_language, meeting_point_text, cost_note, ticket_policy, cancel_deadline, venue_source, venue_id, activity_categories(group_code), venues(name_ko, name_en, address, official_url, areas(label_ko, label_en))",
    )
    .eq("id", id)
    .maybeSingle();
  if (slotRes.error) throw new SlotDetailError("slot", slotRes.error.code);
  const row = slotRes.data;
  // RLS로 안 보이거나(비활성 카테고리, 남의 취소 모임) 없는 모임
  if (!row || !row.activity_categories) return null;

  // 직접 입력 장소의 주소는 venues에 없고 로그인 사용자만 RPC로 읽는다(JT-313)
  const freePlace = row.venue_source === "user_added";
  const signedIn = freePlace ? Boolean((await db.auth.getClaims()).data?.claims.sub) : false;
  const [rosterRes, walkRes, benefitRes, placeRes] = await Promise.all([
    db
      .from("slot_roster")
      .select("user_id, role, first_name, nationality, age_group, gender, verified_visits, sns_verified, id_verified, store_partner")
      .eq("slot_id", id),
    context?.kind === "hotel"
      ? db
          .from("venue_walk_times")
          .select("walk_minutes")
          .eq("hotel_id", context.hotelId)
          .eq("venue_id", row.venue_id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    db.from("venue_benefits").select("benefit_text, min_checked_in, valid_from, valid_to").eq("venue_id", row.venue_id),
    signedIn ? getSlotPlaceAddress(db, { p_slot_id: row.id }) : Promise.resolve(null),
  ]);
  if (rosterRes.error) throw new SlotDetailError("roster", rosterRes.error.code);
  if (walkRes.error) throw new SlotDetailError("walk", walkRes.error.code);
  if (benefitRes.error) throw new SlotDetailError("benefits", benefitRes.error.code);

  const start = Date.parse(row.start_time);
  const benefitRow = benefitRes.data.find(
    (b) => (!b.valid_from || Date.parse(b.valid_from) <= start) && (!b.valid_to || Date.parse(b.valid_to) > start),
  );
  const benefitText = benefitRow ? localized(benefitRow.benefit_text, locale) : null;

  const members: DetailMember[] = rosterRes.data
    .flatMap((m) =>
      m.user_id && (m.role === "host" || m.role === "guest")
        ? [
            {
              userId: m.user_id,
              role: m.role,
              firstName: m.first_name,
              nationality: m.nationality,
              ageGroup: m.age_group,
              gender: m.gender,
              verifiedVisits: m.verified_visits ?? 0,
              snsVerified: m.sns_verified ?? false,
              idVerified: m.id_verified ?? false,
              storePartner: m.store_partner ?? false,
            } satisfies DetailMember,
          ]
        : [],
    )
    .sort((a, b) => Number(b.role === "host") - Number(a.role === "host"));

  const venue = row.venues;
  const officialUrl = venue?.official_url && urlSchema.safeParse(venue.official_url).success ? venue.official_url : null;

  return {
    id: row.id,
    title: row.title,
    description: row.description,
    startTime: row.start_time,
    endTime: row.end_time,
    status: row.status,
    group: row.activity_categories.group_code,
    joined: row.joined_count,
    min: row.min_participants,
    max: row.max_participants,
    womenOnly: row.women_only,
    mainLanguage: row.main_language,
    meetingPoint: row.meeting_point_text,
    costNote: row.cost_note,
    ticketPolicy: row.ticket_policy,
    cancelDeadline: row.cancel_deadline,
    venueSource: row.venue_source,
    venue: venue
      ? {
          name: locale === "ko" ? venue.name_ko : (venue.name_en ?? venue.name_ko),
          address: venue.address,
          placeAddress: placeRes?.ok ? placeRes.data : null,
          areaLabel: venue.areas ? areaLabel(venue.areas, locale) : null,
          officialUrl,
        }
      : null,
    walkMinutes: walkRes.data?.walk_minutes ?? null,
    benefit: benefitText && benefitRow ? { text: benefitText, minCheckedIn: benefitRow.min_checked_in } : null,
    members,
  };
}
