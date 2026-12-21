// 숙소 입력 규칙(JT-809). 서버(검증)와 운영자 폼(클라이언트 표시)이 같이 쓴다.
// 최종 판단은 DB 함수(admin_save_hotel)가 한다. 값은 마이그레이션 20261227000000_hotel_admin.sql과 맞춘다.
import { z } from "zod";

export const HOTEL_NAME_MAX = 100;
export const HOTEL_ADDRESS_MAX = 200;

export const hotelInput = z.object({
  hotelId: z.uuid().optional(),
  name: z.string().trim().min(1).max(HOTEL_NAME_MAX),
  areaCode: z.string().trim().min(1).max(50),
  address: z.string().trim().min(1).max(HOTEL_ADDRESS_MAX),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  active: z.boolean(),
});
export type HotelInput = z.input<typeof hotelInput>;
