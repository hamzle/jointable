/**
 * 장소 직접 입력 모임(JT-313, D-21 ③, 02 2.2a). 개인 호스트가 목록에 없는 곳을 이름·지역·주소로 입력해 연다.
 * 형식 검사는 여기서 먼저 하고 최종 판단은 create_free_venue_slot이 한다(장소 이름 1~80자, 주소 1~200자, 있는 지역).
 * 주소는 로그인 사용자에게만 보이고(get_slot_place_address), 구글 지도 검색 링크로만 연다(주소를 URL로 쓰지 않는다).
 */
import { z } from "zod";

import type { CreateCategory, CreateVenue } from "./create-venues";

export const PLACE_NAME_MAX = 80;
export const PLACE_ADDRESS_MAX = 200;
/** 2단계에서 직접 입력 장소를 고른 상태를 나타내는 값(실제 장소 행은 개설할 때 DB가 만든다) */
export const FREE_VENUE_ID = "free";

export type PlaceInput = { name: string; address: string; areaCode: string };
export type PlaceField = keyof PlaceInput;
export type AreaOption = { code: string; label: string };

export const placeSchema = z.object({
  name: z.string().trim().min(1, { error: "nameRequired" }).max(PLACE_NAME_MAX, { error: "nameTooLong" }),
  address: z.string().trim().min(1, { error: "addressRequired" }).max(PLACE_ADDRESS_MAX, { error: "addressTooLong" }),
  areaCode: z.string().min(1, { error: "areaRequired" }).max(64, { error: "areaRequired" }),
});

export const EMPTY_PLACE: PlaceInput = { name: "", address: "", areaCode: "" };

/** 필드별 첫 오류 키(createSlot.free.errors.<key>). 통과하면 빈 객체 */
export function placeErrors(input: PlaceInput): Partial<Record<PlaceField, string>> {
  const result = placeSchema.safeParse(input);
  if (result.success) return {};
  const errors: Partial<Record<PlaceField, string>> = {};
  for (const issue of result.error.issues) {
    const field = issue.path[0] as PlaceField | undefined;
    if (field && !errors[field]) errors[field] = issue.message;
  }
  return errors;
}

/** 3~5단계가 쓰는 장소 값. 유형은 카테고리의 첫 허용 유형(DB와 같다), 출처는 user_added */
export function freeVenue(category: CreateCategory, place: PlaceInput, areas: readonly AreaOption[]): CreateVenue {
  return {
    id: FREE_VENUE_ID,
    name: place.name.trim(),
    venueType: category.allowedVenueTypes[0] ?? "restaurant",
    source: "user_added",
    standingApproval: false,
    maxPartySize: null,
    walkMinutes: null,
    areaLabel: areas.find((a) => a.code === place.areaCode)?.label ?? null,
  };
}

/** 주소를 구글 지도 검색으로 연다(지도 공급자 결정: 구글 지도, JT-313) */
export function mapsSearchUrl(address: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address.trim())}`;
}
