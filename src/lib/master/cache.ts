import "server-only";
import { cacheLife, cacheTag } from "next/cache";

import { createPublicClient } from "@/lib/supabase/public";

/**
 * 피드 마스터 데이터 캐시(JT-905, docx 8.1 "SSR + 캐시", 2.x "마스터 데이터 캐시").
 * 모두가 같은 값을 보는 공개 데이터만 서버에 캐시한다(anon 클라이언트, 쿠키 없음).
 * - 지역 목록, 숙소의 이름·지역: 분 단위(운영자가 바꾸면 몇 분 안에 반영)
 * - 숙소→장소 도보 시간(사전 계산 표): 시간 단위
 * 캐시하지 않는 것: 모임 목록·좌석 수(실시간, 차단·권한), 카테고리 enabled(운영 스위치라 바로 반영),
 * 장소 혜택(유효 기간이 있어 시각에 따라 바뀐다).
 * 조회에 실패하면 캐시하지 않고 MasterDataError를 던진다(다음 요청이 다시 조회).
 */

export class MasterDataError extends Error {
  constructor(
    readonly step: "areas" | "hotel" | "walk",
    readonly code: string | undefined,
  ) {
    super(`master data ${step} failed`);
  }
}

export const MASTER_TAGS = { areas: "master:areas", hotels: "master:hotels", walk: "master:walk" } as const;

export type MasterArea = { code: string; label_ko: string; label_en: string };
export type MasterHotel = { name: string; area_code: string; area: { label_ko: string; label_en: string } | null };

/** 켜진 지역 목록(code 순) */
export async function cachedAreas(): Promise<MasterArea[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag(MASTER_TAGS.areas);
  const { data, error } = await createPublicClient().from("areas").select("code, label_ko, label_en").order("code");
  if (error) throw new MasterDataError("areas", error.code);
  return data;
}

/** 활성 숙소의 이름과 지역. 없거나 비활성이면 null */
export async function cachedHotel(hotelId: string): Promise<MasterHotel | null> {
  "use cache";
  cacheLife("minutes");
  cacheTag(MASTER_TAGS.hotels);
  const { data, error } = await createPublicClient()
    .from("hotels")
    .select("name, area_code, areas(label_ko, label_en)")
    .eq("id", hotelId)
    .maybeSingle();
  if (error) throw new MasterDataError("hotel", error.code);
  return data ? { name: data.name, area_code: data.area_code, area: data.areas } : null;
}

/** 숙소에서 각 장소까지 도보 시간(분). venue_id → 분 */
export async function cachedWalkTimes(hotelId: string): Promise<Record<string, number>> {
  "use cache";
  cacheLife("hours");
  cacheTag(MASTER_TAGS.walk);
  const { data, error } = await createPublicClient()
    .from("venue_walk_times")
    .select("venue_id, walk_minutes")
    .eq("hotel_id", hotelId);
  if (error) throw new MasterDataError("walk", error.code);
  return Object.fromEntries(data.map((row) => [row.venue_id, row.walk_minutes]));
}
