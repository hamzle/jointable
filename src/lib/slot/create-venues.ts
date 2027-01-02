/**
 * 개설 2단계의 탭과 장소 목록 규칙(04 S4, 01 5절·BR-19). 카테고리 값만 읽는다(이름 분기 없음).
 * 화면 표시용이며 최종 판단은 create_slot이 한다(VENUE_INVALID, VENUE_NOT_PARTNER, VENUE_APPROVAL_REQUIRED).
 * - Partner places: 제휴 장소(source='partner')
 * - Confirmed places: 비제휴 장소를 쓸 수 있는 카테고리에서만. 제휴가 필요한 카테고리면 점포의 상시 허용 장소와
 *   내 미사용 승인 요청의 장소만, 제휴가 필요 없는 카테고리면 운영자가 등록한 장소 전부
 * - Request a place: allow_non_partner_venue인 카테고리에서만
 * - Your store: 내 점포 장소(source='store', 본인 것만 조회됨) 또는 운영자가 내 점포에 연결한 제휴 장소(JT-312b)가
 *   이 카테고리에 허용되는 유형일 때 맨 앞에(D-21b·i). 연결된 제휴 장소는 Partner places에도 그대로 나온다
 * - Your own place: allow_free_venue인 카테고리에서 개인 호스트가 장소 이름·지역·주소를 직접 입력(JT-313, D-21d).
 *   목록이 아니라 입력 폼이다. 입력한 장소는 그 모임에만 쓰고 다른 사람의 목록에 나오지 않는다
 * 모든 목록은 allowed_venue_types 안의 장소만 남긴다.
 */
import type { TimeRules } from "./create-time";

export type VenueTab = "store" | "partner" | "confirmed" | "request" | "free";

export type CreateCategory = {
  code: string;
  label: string;
  allowedVenueTypes: string[];
  requiresPartnerVenue: boolean;
  allowNonPartnerVenue: boolean;
  /** 장소 직접 입력 허용(activity_categories.allow_free_venue, D-21d) */
  allowFreeVenue: boolean;
  /** 문구의 table/group 구분(activity_categories.group_code) */
  group: string;
  /** 4단계 인원 기본값 */
  defaultMin: number;
  defaultMax: number;
  /** 3단계 시간 규칙(rules, non_partner_rules, default_duration_min) */
  time: TimeRules;
};

export type CreateVenue = {
  id: string;
  name: string;
  venueType: string;
  source: string;
  standingApproval: boolean;
  /** 상시 허용 장소의 최대 인원(venues.max_party_size) */
  maxPartySize: number | null;
  walkMinutes: number | null;
  areaLabel: string | null;
  /** 내 점포(자기 점포 장소, 또는 연결된 제휴 장소) */
  mine?: boolean;
};

/** 내 미사용 승인 요청(1회용). 시간대·인원 제한은 3·4단계에서 쓴다 */
export type CreateApproval = {
  requestId: string;
  categoryCode: string;
  venueId: string;
  start: string;
  end: string;
  partyMax: number;
};

const isMine = (v: CreateVenue) => v.source === "store" || v.mine === true;

export function venueTabs(category: CreateCategory, venues: readonly CreateVenue[] = []): VenueTab[] {
  const tabs: VenueTab[] = [];
  if (venues.some((v) => isMine(v) && category.allowedVenueTypes.includes(v.venueType))) tabs.push("store");
  tabs.push("partner");
  if (!category.requiresPartnerVenue || category.allowNonPartnerVenue) tabs.push("confirmed");
  if (category.allowNonPartnerVenue) tabs.push("request");
  if (category.allowFreeVenue) tabs.push("free");
  return tabs;
}

export function venuesForTab(
  category: CreateCategory,
  tab: VenueTab,
  venues: CreateVenue[],
  approvals: CreateApproval[],
): CreateVenue[] {
  if (tab === "request" || tab === "free" || !venueTabs(category, venues).includes(tab)) return [];
  const allowed = venues.filter((v) => category.allowedVenueTypes.includes(v.venueType));
  if (tab === "store") return allowed.filter(isMine);
  if (tab === "partner") return allowed.filter((v) => v.source === "partner");
  const approved = new Set(approvals.filter((a) => a.categoryCode === category.code).map((a) => a.venueId));
  return allowed.filter(
    (v) =>
      v.source === "curated" && (!category.requiresPartnerVenue || v.standingApproval || approved.has(v.id)),
  );
}

/** 가까운 곳(도보 시간)부터, 같으면 이름순 */
export function sortVenues(venues: CreateVenue[], locale: string): CreateVenue[] {
  return [...venues].sort(
    (a, b) =>
      (a.walkMinutes ?? Number.POSITIVE_INFINITY) - (b.walkMinutes ?? Number.POSITIVE_INFINITY) ||
      a.name.localeCompare(b.name, locale),
  );
}
