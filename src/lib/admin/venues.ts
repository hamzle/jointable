import "server-only";
// 제휴 장소·혜택·QR 키·직원 PIN 관리(JT-807). 운영자 가드(operatorSession)를 통과한 화면에서만 읽고,
// 쓰기는 runOperatorAction → admin_* RPC(service role). 비밀 값(QR 키, PIN 해시)은 화면에 내보내지 않는다.
import { z } from "zod";
import type { RpcOutcome } from "@/lib/rpc/result";
import {
  adminRotateVenueQr,
  adminSaveBenefit,
  adminSaveVenue,
  adminSetStaffPin,
} from "@/lib/rpc/server";
import { loadStaffPinVenueIds } from "@/lib/qr/venue-secret";
import { createAdminClient } from "@/lib/supabase/admin";
import { runOperatorAction, type OperatorActionResult } from "./guard";
import { hashStaffPin } from "./staff-pin";
import { benefitInput, BENEFIT_LOCALES, staffPin, venueInput, PARTNER_VENUE_TYPES, type BenefitLocale, type PartnerVenueType } from "./venue-fields";

export const VENUE_LIST_LIMIT = 200;
export const BENEFIT_LIST_LIMIT = 50;
/** 혜택 기간 날짜를 해석하는 시간대(CLAUDE.md 8절: 표시는 서울 기준) */
const SEOUL_OFFSET = "+09:00";

export type AreaOption = { code: string; labelEn: string; labelKo: string };

export type AdminVenueRow = {
  id: string;
  nameKo: string;
  nameEn: string | null;
  venueType: PartnerVenueType;
  areaCode: string;
  maxConcurrentSlots: number;
  active: boolean;
  activeBenefits: number;
  pinSet: boolean;
};

export type AdminBenefit = {
  id: string;
  text: Partial<Record<BenefitLocale, string>>;
  minCheckedIn: number;
  /** YYYY-MM-DD(서울) 또는 null */
  validFrom: string | null;
  validTo: string | null;
  active: boolean;
  /** 발급된 수 / 그중 사용된 수 */
  issued: number;
  redeemed: number;
};

export type AdminVenue = Omit<AdminVenueRow, "activeBenefits"> & {
  address: string;
  latitude: number;
  longitude: number;
  officialUrl: string | null;
  upcomingTables: number;
  benefits: AdminBenefit[];
};

export class VenueLoadError extends Error {
  constructor(
    readonly step: "venues" | "areas" | "benefits" | "slots" | "redemptions",
    readonly code: string,
  ) {
    super(`admin venue ${step} failed`);
    this.name = "VenueLoadError";
  }
}


// 제휴 장소만 읽으므로 제휴 폼의 값으로 좁힌다
const asVenueType = (value: string): PartnerVenueType =>
  (PARTNER_VENUE_TYPES as readonly string[]).includes(value) ? (value as PartnerVenueType) : "other";

export async function loadAreas(): Promise<AreaOption[]> {
  const { data, error } = await createAdminClient().from("areas").select("code, label_en, label_ko").order("code");
  if (error) throw new VenueLoadError("areas", error.code || "unknown");
  return data.map((row) => ({ code: row.code, labelEn: row.label_en, labelKo: row.label_ko }));
}

const VENUE_COLUMNS = "id, name_ko, name_en, venue_type, area_code, max_concurrent_slots, active";

/** 제휴 장소 목록. 활성 먼저, 이름순, 최대 200개 */
export async function loadPartnerVenues(): Promise<AdminVenueRow[]> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("venues")
    .select(VENUE_COLUMNS)
    .eq("source", "partner")
    .order("active", { ascending: false })
    .order("name_ko", { ascending: true })
    .limit(VENUE_LIST_LIMIT);
  if (error) throw new VenueLoadError("venues", error.code || "unknown");
  const ids = data.map((row) => row.id);
  const [benefits, pins] = await Promise.all([
    ids.length === 0
      ? Promise.resolve({ data: [] as { venue_id: string }[], error: null })
      : admin.from("venue_benefits").select("venue_id").in("venue_id", ids).eq("active", true),
    loadStaffPinVenueIds(ids),
  ]);
  if (benefits.error) throw new VenueLoadError("benefits", benefits.error.code || "unknown");
  const counts = new Map<string, number>();
  for (const row of benefits.data) counts.set(row.venue_id, (counts.get(row.venue_id) ?? 0) + 1);
  return data.map((row) => ({
    id: row.id,
    nameKo: row.name_ko,
    nameEn: row.name_en,
    venueType: asVenueType(row.venue_type),
    areaCode: row.area_code,
    maxConcurrentSlots: row.max_concurrent_slots,
    active: row.active,
    activeBenefits: counts.get(row.id) ?? 0,
    pinSet: pins.has(row.id),
  }));
}

/** 시각 → 서울 날짜(YYYY-MM-DD) */
function seoulDate(value: string | null): string | null {
  if (!value) return null;
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date(value),
  );
}

function benefitText(value: unknown): Partial<Record<BenefitLocale, string>> {
  const out: Partial<Record<BenefitLocale, string>> = {};
  if (value && typeof value === "object" && !Array.isArray(value)) {
    for (const locale of BENEFIT_LOCALES) {
      const text = (value as Record<string, unknown>)[locale];
      if (typeof text === "string") out[locale] = text;
    }
  }
  return out;
}

/** 제휴 장소 한 건. 없거나 제휴가 아니거나 id 형식이 틀리면 null */
export async function loadAdminVenue(id: string, now: Date = new Date()): Promise<AdminVenue | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const admin = createAdminClient();
  const { data: venue, error } = await admin
    .from("venues")
    .select(`${VENUE_COLUMNS}, address, latitude, longitude, official_url`)
    .eq("id", id)
    .eq("source", "partner")
    .maybeSingle();
  if (error) throw new VenueLoadError("venues", error.code || "unknown");
  if (!venue) return null;

  const [benefits, pins, upcoming] = await Promise.all([
    admin
      .from("venue_benefits")
      .select("id, benefit_text, min_checked_in, valid_from, valid_to, active")
      .eq("venue_id", id)
      .order("active", { ascending: false })
      .order("id", { ascending: true })
      .limit(BENEFIT_LIST_LIMIT),
    loadStaffPinVenueIds([id]),
    admin
      .from("slots")
      .select("id", { count: "exact", head: true })
      .eq("venue_id", id)
      .in("status", ["open", "confirmed", "full"])
      .gt("end_time", now.toISOString()),
  ]);
  if (benefits.error) throw new VenueLoadError("benefits", benefits.error.code || "unknown");
  if (upcoming.error) throw new VenueLoadError("slots", upcoming.error.code || "unknown");

  const benefitIds = benefits.data.map((row) => row.id);
  const usage = new Map<string, { issued: number; redeemed: number }>();
  if (benefitIds.length > 0) {
    const { data: redemptions, error: redemptionError } = await admin
      .from("benefit_redemptions")
      .select("benefit_id, redeemed_at")
      .in("benefit_id", benefitIds);
    if (redemptionError) throw new VenueLoadError("redemptions", redemptionError.code || "unknown");
    for (const row of redemptions) {
      const entry = usage.get(row.benefit_id) ?? { issued: 0, redeemed: 0 };
      entry.issued += 1;
      if (row.redeemed_at) entry.redeemed += 1;
      usage.set(row.benefit_id, entry);
    }
  }

  // 제휴 장소는 좌표가 반드시 있다(venues_coords_chk: 좌표가 없는 것은 점포 장소뿐)
  if (venue.latitude === null || venue.longitude === null) throw new VenueLoadError("venues", "coords");
  return {
    id: venue.id,
    nameKo: venue.name_ko,
    nameEn: venue.name_en,
    venueType: asVenueType(venue.venue_type),
    areaCode: venue.area_code,
    maxConcurrentSlots: venue.max_concurrent_slots,
    active: venue.active,
    pinSet: pins.has(venue.id),
    address: venue.address,
    latitude: venue.latitude,
    longitude: venue.longitude,
    officialUrl: venue.official_url,
    upcomingTables: upcoming.count ?? 0,
    benefits: benefits.data.map((row) => ({
      id: row.id,
      text: benefitText(row.benefit_text),
      minCheckedIn: row.min_checked_in,
      validFrom: seoulDate(row.valid_from),
      validTo: seoulDate(row.valid_to),
      active: row.active,
      issued: usage.get(row.id)?.issued ?? 0,
      redeemed: usage.get(row.id)?.redeemed ?? 0,
    })),
  };
}

/** RPC 결과 → 운영자 Action 결과 */
function toActionResult<T>(outcome: RpcOutcome<T>): OperatorActionResult<T> {
  if (outcome.ok) return { ok: true, data: outcome.data };
  return { ok: false, code: outcome.kind === "business" ? outcome.code : "SYSTEM" };
}

export type SaveVenueResult = { venueId: string; created: boolean; upcomingTables: number };

/**
 * 제휴 장소 만들기·고치기. 만들 때 QR 서명 키가 함께 생긴다.
 * 감사 로그: venue.create / venue.update, 대상 venue, detail { active } — 이름·주소는 넣지 않는다
 */
export async function saveVenue(input: unknown): Promise<OperatorActionResult<SaveVenueResult>> {
  const parsed = venueInput.safeParse(input);
  if (!parsed.success) return { ok: false, code: "INVALID_INPUT" };
  const v = parsed.data;
  return runOperatorAction(
    { action: v.venueId ? "venue.update" : "venue.create", targetType: "venue", targetId: v.venueId, detail: { active: v.active } },
    async ({ operatorId, admin }) =>
      toActionResult(
        await adminSaveVenue(admin, {
          p_operator: operatorId,
          p_name_ko: v.nameKo,
          // 빈 값은 DB가 NULL로 저장한다(NULLIF)
          p_name_en: v.nameEn ?? "",
          p_venue_type: v.venueType,
          p_area_code: v.areaCode,
          p_address: v.address,
          p_latitude: v.latitude,
          p_longitude: v.longitude,
          p_official_url: v.officialUrl ?? "",
          p_max_concurrent_slots: v.maxConcurrentSlots,
          p_active: v.active,
          p_venue_id: v.venueId,
        }),
      ),
    (data) => ({ targetId: data.venueId }),
  );
}

/** QR 서명 키 재발급. 이전에 인쇄한 QR은 더 이상 체크인되지 않는다. 감사 로그: venue.rotate_qr */
export async function rotateVenueQr(input: unknown): Promise<OperatorActionResult<Record<string, never>>> {
  const parsed = z.object({ venueId: z.uuid() }).safeParse(input);
  if (!parsed.success) return { ok: false, code: "INVALID_INPUT" };
  const { venueId } = parsed.data;
  return runOperatorAction({ action: "venue.rotate_qr", targetType: "venue", targetId: venueId }, async ({ operatorId, admin }) => {
    const outcome = await adminRotateVenueQr(admin, { p_venue_id: venueId, p_operator: operatorId });
    return outcome.ok ? { ok: true, data: {} } : toActionResult(outcome);
  });
}

/**
 * 직원 PIN 설정(6자리, 추측 쉬운 값 거부). 서버에서 scrypt로 해시해 해시만 보낸다.
 * 감사 로그: venue.set_pin — PIN과 해시는 넣지 않는다
 */
export async function setStaffPin(input: unknown): Promise<OperatorActionResult<Record<string, never>>> {
  const parsed = z.object({ venueId: z.uuid(), pin: staffPin }).safeParse(input);
  if (!parsed.success) return { ok: false, code: "INVALID_INPUT" };
  const { venueId, pin } = parsed.data;
  return runOperatorAction({ action: "venue.set_pin", targetType: "venue", targetId: venueId }, async ({ operatorId, admin }) => {
    const outcome = await adminSetStaffPin(admin, { p_venue_id: venueId, p_operator: operatorId, p_pin_hash: await hashStaffPin(pin) });
    return outcome.ok ? { ok: true, data: {} } : toActionResult(outcome);
  });
}

export type SaveBenefitResult = { benefitId: string; created: boolean };

/**
 * 혜택 만들기·고치기. 기간은 서울 날짜로 받아 시작일 0시 ~ 종료일 끝까지로 저장한다.
 * 감사 로그: benefit.create / benefit.update, 대상 venue, detail { benefit_id, active }
 */
export async function saveBenefit(input: unknown): Promise<OperatorActionResult<SaveBenefitResult>> {
  const parsed = benefitInput.safeParse(input);
  if (!parsed.success) return { ok: false, code: "INVALID_INPUT" };
  const b = parsed.data;
  const text: Record<string, string> = { en: b.text.en, ko: b.text.ko };
  if (b.text.ja) text.ja = b.text.ja;
  if (b.text.zh) text.zh = b.text.zh;
  return runOperatorAction(
    {
      action: b.benefitId ? "benefit.update" : "benefit.create",
      targetType: "venue",
      targetId: b.venueId,
      detail: { active: b.active, ...(b.benefitId ? { benefit_id: b.benefitId } : {}) },
    },
    async ({ operatorId, admin }) =>
      toActionResult(
        await adminSaveBenefit(admin, {
          p_venue_id: b.venueId,
          p_operator: operatorId,
          p_text: text,
          p_min_checked_in: b.minCheckedIn,
          p_active: b.active,
          p_valid_from: b.validFrom ? `${b.validFrom}T00:00:00${SEOUL_OFFSET}` : undefined,
          p_valid_to: b.validTo ? `${b.validTo}T23:59:59.999${SEOUL_OFFSET}` : undefined,
          p_benefit_id: b.benefitId,
        }),
      ),
    (data) => ({ detail: { benefit_id: data.benefitId } }),
  );
}
