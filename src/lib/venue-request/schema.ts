import { z } from "zod";

/**
 * 장소 요청 입력(04 S4b, 02 2.11). 길이·인원 범위는 request_venue_slot의 INVALID_INPUT 검사와 같다.
 * 클라이언트와 Server Action에서 먼저 막고, 최종 판단은 RPC가 한다.
 * 오류 메시지는 i18n 키(placeRequest.errors.<key>)다.
 */
export const PLACE_NAME_MAX = 120;
export const PLACE_ADDRESS_MAX = 300;
export const PLACE_LINK_MAX = 500;
export const REQUEST_NOTE_MAX = 500;
export const PARTY_MIN = 2;
export const PARTY_MAX = 12;

export type RequestErrorKey =
  | "nameRequired"
  | "nameTooLong"
  | "placeTooLong"
  | "startRequired"
  | "partyRange"
  | "noteTooLong";

/** 주소 칸에 http(s) 주소를 넣으면 지도 링크로, 그 밖은 주소로 보낸다(04 S4b "Address or map link") */
export function isPlaceLink(value: string): boolean {
  return /^https?:\/\/\S+$/i.test(value.trim());
}

export const requestInputSchema = z.object({
  category: z.string().regex(/^[a-z0-9_]{1,40}$/),
  placeName: z
    .string()
    .trim()
    .min(1, { error: "nameRequired" })
    .max(PLACE_NAME_MAX, { error: "nameTooLong" }),
  place: z
    .string()
    .trim()
    .refine((v) => v.length <= (isPlaceLink(v) ? PLACE_LINK_MAX : PLACE_ADDRESS_MAX), { error: "placeTooLong" }),
  start: z.iso.datetime({ offset: true, error: "startRequired" }),
  partySize: z
    .int({ error: "partyRange" })
    .min(PARTY_MIN, { error: "partyRange" })
    .max(PARTY_MAX, { error: "partyRange" }),
  note: z.string().trim().max(REQUEST_NOTE_MAX, { error: "noteTooLong" }),
});
export type RequestInput = z.infer<typeof requestInputSchema>;
export type RequestField = Exclude<keyof RequestInput, "category">;

/** 필드별 첫 오류 키. 통과하면 빈 객체 */
export function requestErrors(input: unknown): Partial<Record<RequestField, RequestErrorKey>> {
  const parsed = requestInputSchema.safeParse(input);
  if (parsed.success) return {};
  const errors: Partial<Record<RequestField, RequestErrorKey>> = {};
  for (const issue of parsed.error.issues) {
    const field = issue.path[0];
    if (typeof field !== "string" || field === "category") continue;
    const key = field as RequestField;
    errors[key] ??= issue.message as RequestErrorKey;
  }
  return errors;
}

export function toRequestArgs(input: RequestInput) {
  const place = input.place.trim();
  const link = place && isPlaceLink(place);
  return {
    p_category: input.category,
    p_place_name: input.placeName,
    p_place_address: place && !link ? place : "",
    p_place_link: link ? place : "",
    p_desired_start: input.start,
    p_party_size: input.partySize,
    p_note: input.note || undefined,
  };
}
