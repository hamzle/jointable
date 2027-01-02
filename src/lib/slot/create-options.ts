import "server-only";

import { areaLabel, type FeedContext } from "@/lib/entry/context";
import type { Db } from "@/lib/rpc/call";
import { parseTimeRules } from "./create-time";
import { sortVenues, type CreateApproval, type CreateCategory, type CreateVenue } from "./create-venues";
import type { AreaOption } from "./free-place";

/**
 * 개설 1~2단계에 필요한 값(04 S4). 사용자 세션으로 읽어 RLS가 그대로 적용된다.
 * - 카테고리: enabled만 보이는 RLS
 * - 장소: active이고 verification_status='approved'만 보이는 RLS. 도보 시간은 숙소 컨텍스트일 때만
 * - 승인 요청: 본인 행만 보이는 RLS. 미사용이고 승인 시간대가 끝나지 않은 것만
 */
export type CreateHost = {
  /** users.gender. Women only를 켤 수 있는지 화면에 미리 보이기 위함(BR-03) */
  gender: string | null;
  /** 진행 언어 기본값(사용 언어의 첫 번째) */
  languages: string[];
};

export type CreateOptions = {
  categories: CreateCategory[];
  venues: CreateVenue[];
  approvals: CreateApproval[];
  host: CreateHost;
  /** 장소 직접 입력의 지역 선택지(JT-313) */
  areas: AreaOption[];
};

export class CreateOptionsError extends Error {
  constructor(readonly step: string, readonly code: string | undefined) {
    super(`create options ${step} failed`);
  }
}

export async function loadCreateOptions(
  db: Db,
  { locale, context, now, userId }: { locale: string; context: FeedContext | null; now: Date; userId: string },
): Promise<CreateOptions> {
  const [categoriesRes, venuesRes, approvalsRes, walkRes, profileRes, storeRes, areasRes] = await Promise.all([
    db
      .from("activity_categories")
      .select("code, label_ko, label_en, allowed_venue_types, requires_partner_venue, allow_non_partner_venue, allow_free_venue, group_code, default_min, default_max, rules, non_partner_rules, default_duration_min")
      .eq("enabled", true)
      .order("code"),
    // 점포 장소(source='store')는 본인 것만(D-21b). 다른 점포는 남의 개설 목록에 나오지 않는다.
    // 주인은 닫힌 자기 장소도 읽을 수 있으므로(read_own_store, JT-312b) 열린 곳만 고른다
    db
      .from("venues")
      .select("id, name_ko, name_en, venue_type, source, standing_approval, max_party_size, areas(label_ko, label_en)")
      .eq("active", true)
      // 직접 입력 장소(user_added)는 그 모임 하나를 위한 행이라 목록에 넣지 않는다(JT-313)
      .neq("source", "user_added")
      .or(`source.neq.store,owner_user_id.eq.${userId}`),
    db
      .from("venue_requests")
      .select("id, category_code, approved_venue_id, approved_start, approved_end, approved_party_max")
      .eq("status", "approved")
      .is("used_slot_id", null)
      .gt("approved_end", now.toISOString()),
    context?.kind === "hotel"
      ? db.from("venue_walk_times").select("venue_id, walk_minutes").eq("hotel_id", context.hotelId)
      : Promise.resolve({ data: [] as { venue_id: string; walk_minutes: number }[], error: null }),
    db.from("users").select("gender, languages").eq("id", userId).maybeSingle(),
    // 운영자가 내 점포에 연결한 제휴 장소(JT-312b): Your store 탭에 둔다
    db.from("store_hosts").select("partner_venue_id").eq("user_id", userId).maybeSingle(),
    db.from("areas").select("code, label_ko, label_en").eq("enabled", true).order("code"),
  ]);
  if (categoriesRes.error) throw new CreateOptionsError("categories", categoriesRes.error.code);
  if (venuesRes.error) throw new CreateOptionsError("venues", venuesRes.error.code);
  if (approvalsRes.error) throw new CreateOptionsError("approvals", approvalsRes.error.code);
  if (walkRes.error) throw new CreateOptionsError("walk", walkRes.error.code);
  if (profileRes.error) throw new CreateOptionsError("profile", profileRes.error.code);
  if (storeRes.error) throw new CreateOptionsError("store", storeRes.error.code);
  if (areasRes.error) throw new CreateOptionsError("areas", areasRes.error.code);
  const linkedVenue = storeRes.data?.partner_venue_id ?? null;

  const walk = new Map(walkRes.data.map((w) => [w.venue_id, w.walk_minutes]));
  const venues: CreateVenue[] = venuesRes.data.map((v) => ({
    id: v.id,
    name: locale === "ko" ? v.name_ko : (v.name_en ?? v.name_ko),
    venueType: v.venue_type,
    source: v.source,
    standingApproval: v.standing_approval,
    maxPartySize: v.max_party_size,
    walkMinutes: walk.get(v.id) ?? null,
    areaLabel: v.areas ? areaLabel(v.areas, locale) : null,
    mine: v.source === "store" || v.id === linkedVenue,
  }));

  return {
    categories: categoriesRes.data.map((c) => ({
      code: c.code,
      label: locale === "ko" ? c.label_ko : c.label_en,
      allowedVenueTypes: c.allowed_venue_types,
      requiresPartnerVenue: c.requires_partner_venue,
      allowNonPartnerVenue: c.allow_non_partner_venue,
      allowFreeVenue: c.allow_free_venue,
      group: c.group_code,
      defaultMin: c.default_min,
      defaultMax: c.default_max,
      time: parseTimeRules(c.rules, c.non_partner_rules, c.default_duration_min),
    })),
    venues: sortVenues(venues, locale),
    approvals: approvalsRes.data.flatMap((r) =>
      r.approved_venue_id && r.approved_start && r.approved_end && r.approved_party_max
        ? [
            {
              requestId: r.id,
              categoryCode: r.category_code,
              venueId: r.approved_venue_id,
              start: r.approved_start,
              end: r.approved_end,
              partyMax: r.approved_party_max,
            },
          ]
        : [],
    ),
    host: {
      gender: profileRes.data?.gender ?? null,
      languages: profileRes.data?.languages ?? [],
    },
    areas: areasRes.data.map((a) => ({ code: a.code, label: locale === "ko" ? a.label_ko : a.label_en })),
  };
}
