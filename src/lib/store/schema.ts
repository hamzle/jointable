import { z } from "zod";

import { storeUrlKind } from "./url";

/**
 * 점포 호스트 입력(D-21a, JT-312). save_store_host와 같은 규칙이다.
 * 점포 유형은 장소 유형(venues.venue_type) 값과 같고, 어떤 모임을 열 수 있는지는 카테고리의 allowed_venue_types가 정한다(D-21g).
 * 오류 메시지는 i18n 키(trust.store.errors.<key>)다.
 */
export const STORE_TYPES = ["restaurant", "bar", "hotel", "guesthouse"] as const;
export type StoreType = (typeof STORE_TYPES)[number];
export const STORE_NAME_MAX = 80;
export const STORE_ADDRESS_MAX = 200;

export const storeHostSchema = z.object({
  name: z.string().trim().min(1, { error: "name" }).max(STORE_NAME_MAX, { error: "name" }),
  storeType: z.enum(STORE_TYPES, { error: "storeType" }),
  areaCode: z.string().min(1, { error: "area" }),
  address: z.string().trim().min(1, { error: "address" }).max(STORE_ADDRESS_MAX, { error: "address" }),
  url: z
    .string()
    .trim()
    .refine((v) => storeUrlKind(v) !== null, { error: "url" }),
});
export type StoreHostInput = z.infer<typeof storeHostSchema>;
export type StoreHostField = keyof StoreHostInput;
