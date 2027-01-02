import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

import type { SlotCardData } from "@/components/slot/slot-card";
import type { MeterParticipant } from "@/components/slot/table-meter";
import { areaLabel, type FeedContext } from "@/lib/entry/context";
import { cachedAreas, cachedHotel, cachedWalkTimes, MasterDataError } from "@/lib/master/cache";
import type { Database, Json } from "@/types/database";
import { ALL_AREAS, type FeedFilters } from "./filters";
import { dateRange, sortFeed } from "./sort";

/**
 * 피드 조회(02 7절 "피드", 04 S2). 사용자 세션 클라이언트로 읽으므로 RLS가 그대로 적용된다.
 * - slots: 진행 중(open/confirmed/full)이고 아직 시작하지 않은 모임
 * - activity_categories: RLS가 enabled 행만 보인다. 그룹 탭과 카테고리 칩도 이 행에서 만든다(코드 분기 없음)
 * - 참가자: slot_roster 뷰만 읽는다(users 직접 조회 금지). 비로그인도 같은 범위(D-2 기본안)
 */
type Db = SupabaseClient<Database>;

/** activity_categories.group_code의 표시 순서. 목록에 없는 그룹은 뒤에 붙는다. */
const GROUP_ORDER = ["dining", "tour", "show"];
const FEED_LIMIT = 100;
const LIVE_STATUSES = ["open", "confirmed", "full"];

export type FeedOption = { value: string; label: string };

export type FeedResult = {
  /** enabled 카테고리가 속한 그룹이 2개 이상일 때만 값이 있다 */
  groups: string[];
  activeGroup: string | null;
  categories: FeedOption[];
  areas: FeedOption[];
  /** 실제로 적용된 지역(null = 모든 지역) */
  area: string | null;
  /** 숙소 컨텍스트에서 온 기본 지역 */
  contextArea: string | null;
  /** 실제로 적용된 필터(형식은 맞지만 없는 값은 버린 뒤) */
  filters: FeedFilters;
  /** 피드 기본 그룹(카드 문구의 table/group 선택) */
  group: string;
  slots: SlotCardData[];
};

export class FeedLoadError extends Error {
  constructor(readonly step: string, readonly code: string | undefined) {
    super(`feed ${step} failed`);
  }
}

function fail(step: string, error: { code?: string } | null): never {
  throw new FeedLoadError(step, error?.code);
}

/** 마스터 데이터 조회 실패도 피드 오류(단계·코드)로 바꾼다 */
async function master<T>(load: Promise<T>): Promise<T> {
  try {
    return await load;
  } catch (error) {
    if (error instanceof MasterDataError) throw new FeedLoadError(error.step, error.code);
    throw error;
  }
}

/** 다국어 JSONB({"en": ..., "ko": ...})에서 로케일 문구를 고른다. 없으면 en. */
export function localized(text: Json, locale: string): string | null {
  if (!text || typeof text !== "object" || Array.isArray(text)) return null;
  const value = text[locale] ?? text.en;
  return typeof value === "string" && value.trim() ? value : null;
}

function sortGroups(groups: Iterable<string>): string[] {
  const rank = (group: string) => {
    const index = GROUP_ORDER.indexOf(group);
    return index === -1 ? GROUP_ORDER.length : index;
  };
  return [...new Set(groups)].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

export async function loadFeed(
  db: Db,
  { filters, locale, now, context }: { filters: FeedFilters; locale: string; now: Date; context: FeedContext | null },
): Promise<FeedResult> {
  // 지역·숙소는 마스터 데이터 캐시(JT-905). 카테고리 enabled는 운영 스위치라 매번 읽는다
  const [categoriesRes, areas, hotel] = await Promise.all([
    db.from("activity_categories").select("code, group_code, label_ko, label_en").eq("enabled", true).order("code"),
    master(cachedAreas()),
    context?.kind === "hotel" ? master(cachedHotel(context.hotelId)) : Promise.resolve(null),
  ]);
  if (categoriesRes.error) fail("categories", categoriesRes.error);

  const allCategories = categoriesRes.data;
  const enabledGroups = sortGroups(allCategories.map((category) => category.group_code));
  const groups = enabledGroups.length >= 2 ? enabledGroups : [];
  const activeGroup = groups.length ? (groups.find((g) => g === filters.group) ?? groups[0]) : null;
  const visibleCategories = activeGroup
    ? allCategories.filter((category) => category.group_code === activeGroup)
    : allCategories;
  const category = visibleCategories.find((c) => c.code === filters.cat)?.code;

  const contextArea =
    context?.kind === "hotel"
      ? (hotel?.area_code ?? null)
      : context?.kind === "area" && areas.some((a) => a.code === context.areaCode)
        ? context.areaCode
        : null;
  const pickedArea = areas.find((a) => a.code === filters.area)?.code;
  const area = filters.area === ALL_AREAS ? null : (pickedArea ?? contextArea);

  const applied: FeedFilters = {
    group: activeGroup ?? undefined,
    cat: category,
    date: filters.date,
    women: filters.women,
    partner: filters.partner,
    area: filters.area === ALL_AREAS ? ALL_AREAS : pickedArea,
  };

  const base = {
    groups,
    activeGroup,
    // 카테고리 이름도 지역과 같이 label_ko·label_en만 있다
    categories: visibleCategories.map((c) => ({ value: c.code, label: areaLabel(c, locale) })),
    areas: areas.map((a) => ({ value: a.code, label: areaLabel(a, locale) })),
    area,
    contextArea,
    filters: applied,
    group: activeGroup ?? visibleCategories[0]?.group_code ?? GROUP_ORDER[0],
  };
  // 보이는 카테고리가 없으면(모두 꺼짐) 조회하지 않는다
  if (!visibleCategories.length) return { ...base, slots: [] };

  const range = filters.date ? dateRange(filters.date, now) : null;
  let query = db
    .from("slots")
    .select(
      "id, start_time, end_time, status, title, venue_source, meeting_point_text, joined_count, min_participants, max_participants, women_only, main_language, category_code, venue_id, activity_categories!inner(group_code), venues(name_ko, name_en, area_code, areas(label_ko, label_en))",
    )
    .in("status", LIVE_STATUSES)
    .gt("start_time", now.toISOString())
    .in(
      "category_code",
      category ? [category] : visibleCategories.map((c) => c.code),
    )
    .order("start_time")
    .limit(FEED_LIMIT);
  if (range) query = query.gte("start_time", range.from.toISOString()).lt("start_time", range.to.toISOString());
  if (filters.women) query = query.eq("women_only", true);
  if (filters.partner) query = query.eq("venue_source", "partner");
  // 지역은 장소 행으로 거른다. 승인되지 않은 장소(RLS로 안 보임)의 모임은 지역 필터에서 빠진다(G19).
  if (area) query = query.eq("venues.area_code", area).not("venues", "is", null);

  const slotsRes = await query;
  if (slotsRes.error) fail("slots", slotsRes.error);
  const rows = slotsRes.data;
  if (!rows.length) return { ...base, slots: [] };

  const slotIds = rows.map((row) => row.id);
  const venueIds = [...new Set(rows.map((row) => row.venue_id))];
  const [rosterRes, walkTimes, benefitRes] = await Promise.all([
    db
      .from("slot_roster")
      .select("slot_id, role, first_name, nationality, age_group, gender, verified_visits, sns_verified, id_verified, store_partner")
      .in("slot_id", slotIds),
    context?.kind === "hotel" ? master(cachedWalkTimes(context.hotelId)) : Promise.resolve({} as Record<string, number>),
    db.from("venue_benefits").select("venue_id, benefit_text, valid_from, valid_to").in("venue_id", venueIds),
  ]);
  if (rosterRes.error) fail("roster", rosterRes.error);
  if (benefitRes.error) fail("benefits", benefitRes.error);

  const walk = new Map(Object.entries(walkTimes));

  const slots = rows.map((row): SlotCardData => {
    const roster = rosterRes.data
      .filter((member) => member.slot_id === row.id)
      .sort((a, b) => Number(b.role === "host") - Number(a.role === "host"));
    const host = roster.find((member) => member.role === "host");
    const participants: MeterParticipant[] = roster.map((member) => ({
      initial: member.first_name?.trim().charAt(0).toUpperCase() || "?",
      isHost: member.role === "host",
    }));
    const start = Date.parse(row.start_time);
    const benefit = benefitRes.data.find(
      (b) =>
        b.venue_id === row.venue_id &&
        (!b.valid_from || Date.parse(b.valid_from) <= start) &&
        (!b.valid_to || Date.parse(b.valid_to) > start),
    );
    const venue = row.venues;
    return {
      id: row.id,
      startTime: row.start_time,
      endTime: row.end_time,
      status: row.status,
      title: row.title,
      group: row.activity_categories.group_code,
      venue: venue
        ? {
            name: locale === "ko" ? venue.name_ko : (venue.name_en ?? venue.name_ko),
            areaLabel: venue.areas ? areaLabel(venue.areas, locale) : null,
          }
        : null,
      venueSource: row.venue_source,
      walkMinutes: walk.get(row.venue_id) ?? null,
      meetingPoint: row.meeting_point_text,
      joined: row.joined_count,
      min: row.min_participants,
      max: row.max_participants,
      participants,
      host: {
        firstName: host?.first_name ?? null,
        nationality: host?.nationality ?? null,
        ageGroup: host?.age_group ?? null,
        gender: host?.gender ?? null,
        verifiedVisits: host?.verified_visits ?? 0,
        snsVerified: host?.sns_verified ?? false,
        idVerified: host?.id_verified ?? false,
        storePartner: host?.store_partner ?? false,
      },
      womenOnly: row.women_only,
      benefit: benefit ? localized(benefit.benefit_text, locale) : null,
      mainLanguage: row.main_language,
    };
  });

  return { ...base, slots: sortFeed(slots) };
}
