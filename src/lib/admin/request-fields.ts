// 장소 요청 처리·비제휴 장소 입력 규칙(JT-805). 서버(검증)와 운영자 폼(클라이언트 표시)이 같이 쓴다.
// 최종 판단은 DB 함수(resolve_venue_request, admin_save_curated_venue)가 한다.
// 값은 마이그레이션 20261217000100_v2_2_non_partner_venues.sql, 20261228000000_venue_request_admin.sql과 맞춘다.
import { z } from "zod";
import { REJECT_REASONS } from "@/lib/venue-request/format";
import { VENUE_ADDRESS_MAX, VENUE_NAME_MAX, VENUE_TYPES, VENUE_URL_MAX } from "./venue-fields";

export { REJECT_REASONS, type RejectReason } from "@/lib/venue-request/format";

export const PARTY_MAX_MIN = 2;
export const PARTY_MAX_MAX = 12;

/** 서울 시각 입력(datetime-local): YYYY-MM-DDTHH:mm */
export const SEOUL_INPUT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const SEOUL_OFFSET = "+09:00";

/** datetime-local 값(서울 시각)을 ISO 시각으로. 형식이 틀리면 null */
export function seoulInputToIso(value: string): string | null {
  if (!SEOUL_INPUT.test(value)) return null;
  const date = new Date(`${value}:00${SEOUL_OFFSET}`);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** ISO 시각을 datetime-local 값(서울 시각)으로 */
export function isoToSeoulInput(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "00";
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
}

const seoulTime = z.string().refine((value) => seoulInputToIso(value) !== null);

export const approveRequestInput = z
  .object({
    requestId: z.uuid(),
    venueId: z.uuid(),
    start: seoulTime,
    end: seoulTime,
    partyMax: z.number().int().min(PARTY_MAX_MIN).max(PARTY_MAX_MAX),
  })
  .refine(({ start, end }) => seoulInputToIso(start)! < seoulInputToIso(end)!);
export type ApproveRequestInput = z.input<typeof approveRequestInput>;

export const rejectRequestInput = z.object({
  requestId: z.uuid(),
  reason: z.enum(REJECT_REASONS),
});
export type RejectRequestInput = z.input<typeof rejectRequestInput>;

/** 빈 문자열은 "없음" */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value === "" ? null : value));

export const curatedVenueInput = z
  .object({
    venueId: z.uuid().optional(),
    /** 이 요청을 처리하다 등록했으면 요청 id(감사 기록용) */
    requestId: z.uuid().optional(),
    nameKo: z.string().trim().min(1).max(VENUE_NAME_MAX),
    nameEn: optionalText(VENUE_NAME_MAX),
    venueType: z.enum(VENUE_TYPES),
    areaCode: z.string().trim().min(1).max(50),
    address: z.string().trim().min(1).max(VENUE_ADDRESS_MAX),
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    officialUrl: optionalText(VENUE_URL_MAX).refine((value) => value === null || /^https:\/\/\S+$/.test(value)),
    standingApproval: z.boolean(),
    maxPartySize: z.number().int().min(PARTY_MAX_MIN).max(PARTY_MAX_MAX).nullable(),
    active: z.boolean(),
  })
  .refine(({ standingApproval, maxPartySize }) => !standingApproval || maxPartySize !== null);
export type CuratedVenueInput = z.input<typeof curatedVenueInput>;
