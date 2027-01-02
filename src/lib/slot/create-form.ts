import { z } from "zod";

import { LANGUAGES } from "@/lib/onboarding/schema";
import { detailsSchemaFor } from "./create-details";
import { isNonPartnerFlow } from "./create-time";
import { placeSchema } from "./free-place";
import type { CreateApproval, CreateCategory, CreateVenue } from "./create-venues";

/**
 * 개설 4단계(누가 함께하나요) 입력(04 S4, 02 1.5). 인원 범위는 slots CHECK(2 ≤ min ≤ max ≤ 12)와 같다.
 * 클라이언트에서 먼저 막아 DB 예외가 나지 않게 한다. Women only·승인 인원 등 최종 판단은 create_slot이 한다.
 * 오류 메시지는 i18n 키(createSlot.who.errors.<key>)다.
 * 호스트의 SNS 공개 토글은 없다(D-21, JT-311): 호스트 계정은 항상 로그인 사용자에게 공개되고 create_slot은 p_share_social=true로 부른다.
 */
export const SEATS_MIN = 2;
export const SEATS_MAX = 12;
export const TITLE_MAX = 60;
export const NOTE_MAX = 500;

export type WhoInput = {
  min: number;
  max: number;
  womenOnly: boolean;
  similarAge: boolean;
  language: string;
  title: string;
  note: string;
  details: Record<string, unknown>;
};
export type WhoField = keyof WhoInput;

export type WhoContext = {
  categoryCode: string;
  /** 이 장소에서 받을 수 있는 최대 인원(승인 요청·상시 허용). 없으면 SEATS_MAX */
  seatCap: number;
  /** 호스트 성별이 female일 때만 Women only를 켤 수 있다(BR-03) */
  canWomenOnly: boolean;
};

export function whoSchema(ctx: WhoContext) {
  const details = detailsSchemaFor(ctx.categoryCode);
  return z
    .object({
      min: z.int({ error: "seatsRange" }).min(SEATS_MIN, { error: "seatsRange" }).max(SEATS_MAX, { error: "seatsRange" }),
      max: z
        .int({ error: "seatsRange" })
        .min(SEATS_MIN, { error: "seatsRange" })
        .max(Math.min(SEATS_MAX, ctx.seatCap), { error: ctx.seatCap < SEATS_MAX ? "seatCap" : "seatsRange" }),
      womenOnly: z.boolean().refine((v) => !v || ctx.canWomenOnly, { error: "womenOnly" }),
      similarAge: z.boolean(),
      language: z.enum(LANGUAGES, { error: "language" }),
      title: z.string().trim().min(1, { error: "titleRequired" }).max(TITLE_MAX, { error: "titleTooLong" }),
      note: z.string().trim().max(NOTE_MAX, { error: "noteTooLong" }),
      details: details ?? z.never({ error: "details" }),
    })
    .refine((v) => v.max >= v.min, { path: ["max"], error: "maxBelowMin" });
}

/** 필드별 첫 오류 키. 통과하면 빈 객체 */
export function whoErrors(input: WhoInput, ctx: WhoContext): Partial<Record<WhoField, string>> {
  const result = whoSchema(ctx).safeParse(input);
  if (result.success) return {};
  const errors: Partial<Record<WhoField, string>> = {};
  for (const issue of result.error.issues) {
    const field = issue.path[0] as WhoField | undefined;
    if (field && !errors[field]) errors[field] = issue.message;
  }
  return errors;
}

/**
 * 이 장소에서 받을 수 있는 최대 인원. create_slot 13번과 같은 근거:
 * 승인 요청(approved_party_max) 또는 점포의 상시 허용(max_party_size). 제휴 장소면 SEATS_MAX.
 * approvals는 3단계에서 승인 시간대로 제한한 경우의 그 요청들이다.
 */
export function seatCap(category: CreateCategory, venue: CreateVenue, approvals: CreateApproval[]): number {
  if (!isNonPartnerFlow(category, venue)) return SEATS_MAX;
  const caps = approvals.map((a) => a.partyMax);
  if (venue.standingApproval && venue.maxPartySize !== null) caps.push(venue.maxPartySize);
  return caps.length ? Math.min(SEATS_MAX, Math.max(...caps)) : SEATS_MAX;
}

/** 4단계 기본값: 카테고리 기본 인원(최대 인원 안으로), 사용 언어의 첫 번째 */
export function defaultWho(category: CreateCategory, cap: number, languages: string[]): WhoInput {
  const max = Math.min(category.defaultMax, cap);
  const language = languages.map((l) => l.toUpperCase()).find((l): l is (typeof LANGUAGES)[number] => (LANGUAGES as readonly string[]).includes(l));
  return {
    min: Math.min(category.defaultMin, max),
    max,
    womenOnly: false,
    similarAge: false,
    language: language ?? LANGUAGES[0],
    title: "",
    note: "",
    details: {},
  };
}

/**
 * 서버 액션이 받는 개설 입력의 모양(장소 상한·성별 같은 맥락 없이 형식만). 맥락 검사는 create_slot이 한다.
 * 1.5절의 DB 예외(인원 CHECK, NOT NULL)가 나지 않도록 형식은 여기서 다시 막는다.
 */
export const createInputSchema = z
  .object({
    category: z.string().min(1).max(64),
    /** 목록에서 고른 장소. 직접 입력(place)이면 null(JT-313) */
    venueId: z.guid().nullable(),
    place: placeSchema.nullable(),
    start: z.iso.datetime({ offset: true }),
    min: z.int().min(SEATS_MIN).max(SEATS_MAX),
    max: z.int().min(SEATS_MIN).max(SEATS_MAX),
    womenOnly: z.boolean(),
    similarAge: z.boolean(),
    language: z.enum(LANGUAGES),
    title: z.string().trim().min(1).max(TITLE_MAX),
    note: z.string().trim().max(NOTE_MAX),
    details: z.record(z.string(), z.json()),
  })
  .refine((v) => v.max >= v.min)
  .refine((v) => (v.venueId === null) !== (v.place === null))
  .refine((v) => detailsSchemaFor(v.category)?.safeParse(v.details).success === true);
export type CreateInput = z.infer<typeof createInputSchema>;
