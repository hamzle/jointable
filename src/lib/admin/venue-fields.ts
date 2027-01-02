// 제휴 장소·혜택·직원 PIN 입력 규칙(JT-807). 서버(검증)와 운영자 폼(클라이언트 표시)이 같이 쓴다.
// 최종 판단은 DB 함수(admin_save_venue, admin_save_benefit, admin_set_staff_pin)가 한다. 값은 마이그레이션
// 20261226000000_venue_admin.sql과 맞춘다.
import { z } from "zod";

// venues.venue_type의 모든 값(20270113000000_store_hosts.sql). 호텔·게스트하우스는 점포 호스트와 운영자 확인 장소(JT-312)가 쓴다
export const VENUE_TYPES = ["restaurant", "bar", "hotel", "guesthouse", "palace", "museum", "trail_start", "concert_hall", "other"] as const;
export type VenueType = (typeof VENUE_TYPES)[number];
// 제휴 장소 폼이 고를 수 있는 값(admin_save_venue와 같다)
export const PARTNER_VENUE_TYPES = ["restaurant", "bar", "palace", "museum", "trail_start", "concert_hall", "other"] as const satisfies readonly VenueType[];
export type PartnerVenueType = (typeof PARTNER_VENUE_TYPES)[number];

export const VENUE_NAME_MAX = 100;
export const VENUE_ADDRESS_MAX = 200;
export const VENUE_URL_MAX = 500;
export const MAX_CONCURRENT_MIN = 1;
export const MAX_CONCURRENT_MAX = 20;

export const BENEFIT_LOCALES = ["en", "ko", "ja", "zh"] as const;
export type BenefitLocale = (typeof BENEFIT_LOCALES)[number];
/** 반드시 채워야 하는 혜택 문구 언어 */
export const BENEFIT_REQUIRED_LOCALES = ["en", "ko"] as const satisfies readonly BenefitLocale[];
export const BENEFIT_TEXT_MAX = 200;
export const MIN_CHECKED_IN_MIN = 1;
export const MIN_CHECKED_IN_MAX = 12;

export const STAFF_PIN_LENGTH = 6;

/** 빈 문자열은 "없음"으로 본다 */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value === "" ? null : value));

export const venueInput = z.object({
  venueId: z.uuid().optional(),
  nameKo: z.string().trim().min(1).max(VENUE_NAME_MAX),
  nameEn: optionalText(VENUE_NAME_MAX),
  venueType: z.enum(PARTNER_VENUE_TYPES),
  areaCode: z.string().trim().min(1).max(50),
  address: z.string().trim().min(1).max(VENUE_ADDRESS_MAX),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  officialUrl: optionalText(VENUE_URL_MAX).refine((value) => value === null || /^https:\/\/\S+$/.test(value)),
  maxConcurrentSlots: z.number().int().min(MAX_CONCURRENT_MIN).max(MAX_CONCURRENT_MAX),
  active: z.boolean(),
});
export type VenueInput = z.input<typeof venueInput>;

/** 날짜(YYYY-MM-DD, 서울 기준) 또는 빈 값 */
const dateOrEmpty = z
  .string()
  .trim()
  .refine((value) => value === "" || /^\d{4}-\d{2}-\d{2}$/.test(value))
  .transform((value) => (value === "" ? null : value));

export const benefitInput = z
  .object({
    venueId: z.uuid(),
    benefitId: z.uuid().optional(),
    text: z.object({
      en: z.string().trim().min(1).max(BENEFIT_TEXT_MAX),
      ko: z.string().trim().min(1).max(BENEFIT_TEXT_MAX),
      ja: optionalText(BENEFIT_TEXT_MAX),
      zh: optionalText(BENEFIT_TEXT_MAX),
    }),
    minCheckedIn: z.number().int().min(MIN_CHECKED_IN_MIN).max(MIN_CHECKED_IN_MAX),
    validFrom: dateOrEmpty,
    validTo: dateOrEmpty,
    active: z.boolean(),
  })
  .refine(({ validFrom, validTo }) => validFrom === null || validTo === null || validFrom <= validTo);
export type BenefitInput = z.input<typeof benefitInput>;

/** 같은 숫자 반복(111111)이나 연속(123456, 987654)처럼 추측하기 쉬운 PIN */
export function isWeakPin(pin: string): boolean {
  if (/^(\d)\1+$/.test(pin)) return true;
  const digits = [...pin].map(Number);
  const steps = digits.slice(1).map((digit, i) => digit - digits[i]);
  return steps.every((step) => step === 1) || steps.every((step) => step === -1);
}

export const staffPin = z
  .string()
  .regex(new RegExp(`^\\d{${STAFF_PIN_LENGTH}}$`))
  .refine((pin) => !isWeakPin(pin));
