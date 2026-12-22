import "server-only";
// 장소 요청 처리(JT-805, D-13). 운영자 가드(operatorSession)를 통과한 화면에서만 읽고,
// 쓰기는 runOperatorAction → set_venue_request_contacting / resolve_venue_request / admin_save_curated_venue(service role).
// venue_requests는 요청자 본인 행만 RLS로 읽을 수 있어 운영자 화면은 service role로 읽는다.
// D-13: 운영자 누구나 처리, 점포 확인은 앱 밖(전화)에서 하고 결과만 기록, 목표 처리 시간은 접수 후 12시간.
import { z } from "zod";
import type { RpcOutcome } from "@/lib/rpc/result";
import { adminSaveCuratedVenue, resolveVenueRequest, setVenueRequestContacting } from "@/lib/rpc/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { runOperatorAction, type OperatorActionResult } from "./guard";
import { approveRequestInput, curatedVenueInput, rejectRequestInput, seoulInputToIso, type RejectReason } from "./request-fields";
import type { VenueType } from "./venue-fields";

/** D-13 처리 목표: 접수 후 이 시간 안에 승인·거절한다. 넘긴 처리 중 요청은 대기열에서 강조한다 */
export const REQUEST_TARGET_HOURS = 12;
export const REQUEST_QUEUE_LIMIT = 100;

export const REQUEST_STATUSES = ["new", "contacting", "approved", "rejected", "expired", "cancelled"] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

/**
 * 대기열 보기. open = new + contacting(기본, 오래된 순).
 * notify = 승인 뒤 사용자가 취소한 요청(점포에 알려야 한다, 01 G14).
 */
export const REQUEST_VIEWS = ["open", "approved", "notify", "rejected", "expired", "cancelled", "all"] as const;
export type RequestView = (typeof REQUEST_VIEWS)[number];

export const requestQueueFilter = z.object({ status: z.enum(REQUEST_VIEWS).catch("open") });
export type RequestQueueFilter = z.infer<typeof requestQueueFilter>;

export type PersonRef = { id: string; name: string | null };

export type RequestRow = {
  id: string;
  createdAt: string;
  status: RequestStatus;
  categoryCode: string;
  categoryLabel: { en: string; ko: string } | null;
  placeName: string;
  desiredStart: string;
  partySize: number;
  requester: PersonRef;
  handledBy: PersonRef | null;
  /** 처리 중(new, contacting)인데 접수 후 목표 시간이 지났다 */
  overdue: boolean;
  /** 승인 뒤 취소(점포 통지 필요) */
  cancelledAfterApproval: boolean;
  usedSlotId: string | null;
};

export type CuratedVenueOption = {
  id: string;
  nameKo: string;
  nameEn: string | null;
  areaCode: string;
  address: string;
  venueType: VenueType;
  standingApproval: boolean;
  maxPartySize: number | null;
};

export type RequestDetail = RequestRow & {
  placeAddress: string | null;
  placeLink: string | null;
  note: string | null;
  approvedVenue: { id: string; nameKo: string; nameEn: string | null } | null;
  approvedStart: string | null;
  approvedEnd: string | null;
  approvedPartyMax: number | null;
  rejectReason: RejectReason | null;
  resolvedAt: string | null;
  cancelledAt: string | null;
  /** 이 요청의 카테고리가 허용하는 장소 유형(승인할 장소의 조건) */
  allowedVenueTypes: VenueType[];
  /** 승인에 고를 수 있는 비제휴 장소(활성, 확인됨, 허용 유형) */
  venueOptions: CuratedVenueOption[];
};

export type RequestSummary = { open: number; overdue: number; notify: number };

export class RequestLoadError extends Error {
  constructor(
    readonly step: "requests" | "users" | "categories" | "venues" | "counts",
    readonly code: string,
  ) {
    super(`venue request ${step} failed`);
    this.name = "RequestLoadError";
  }
}

type Admin = ReturnType<typeof createAdminClient>;
const ROW_COLUMNS =
  "id, created_at, status, category_code, place_name, desired_start, party_size, user_id, handled_by, resolved_at, used_slot_id";
type RawRow = {
  id: string;
  created_at: string;
  status: string;
  category_code: string;
  place_name: string;
  desired_start: string;
  party_size: number;
  user_id: string;
  handled_by: string | null;
  resolved_at: string | null;
  used_slot_id: string | null;
};

const TARGET_MS = REQUEST_TARGET_HOURS * 60 * 60 * 1000;

function asStatus(value: string): RequestStatus {
  return (REQUEST_STATUSES as readonly string[]).includes(value) ? (value as RequestStatus) : "new";
}

/** 목표 시간을 넘긴 처리 중 요청인지 */
export function isOverdue(status: RequestStatus, createdAt: string, now: Date): boolean {
  return (status === "new" || status === "contacting") && now.getTime() - Date.parse(createdAt) > TARGET_MS;
}

async function names(admin: Admin, ids: (string | null)[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  const out = new Map<string, string>();
  if (unique.length === 0) return out;
  const { data, error } = await admin.from("users").select("id, display_name").in("id", unique);
  if (error) throw new RequestLoadError("users", error.code || "unknown");
  for (const row of data) out.set(row.id, row.display_name);
  return out;
}

type CategoryInfo = { en: string; ko: string; allowed: VenueType[] };
async function categories(admin: Admin, codes: string[]): Promise<Map<string, CategoryInfo>> {
  const unique = [...new Set(codes)];
  const out = new Map<string, CategoryInfo>();
  if (unique.length === 0) return out;
  const { data, error } = await admin.from("activity_categories").select("code, label_en, label_ko, allowed_venue_types").in("code", unique);
  if (error) throw new RequestLoadError("categories", error.code || "unknown");
  for (const row of data) out.set(row.code, { en: row.label_en, ko: row.label_ko, allowed: row.allowed_venue_types as VenueType[] });
  return out;
}

function toRow(raw: RawRow, people: Map<string, string>, cats: Map<string, CategoryInfo>, now: Date): RequestRow {
  const status = asStatus(raw.status);
  const cat = cats.get(raw.category_code);
  return {
    id: raw.id,
    createdAt: raw.created_at,
    status,
    categoryCode: raw.category_code,
    categoryLabel: cat ? { en: cat.en, ko: cat.ko } : null,
    placeName: raw.place_name,
    desiredStart: raw.desired_start,
    partySize: raw.party_size,
    requester: { id: raw.user_id, name: people.get(raw.user_id) ?? null },
    handledBy: raw.handled_by ? { id: raw.handled_by, name: people.get(raw.handled_by) ?? null } : null,
    overdue: isOverdue(status, raw.created_at, now),
    cancelledAfterApproval: status === "cancelled" && raw.resolved_at !== null,
    usedSlotId: raw.used_slot_id,
  };
}

export type RequestQueue = { rows: RequestRow[]; counts: Record<RequestView, number> };

/** 대기열: 처리할 것(open)은 오래된 순, 나머지는 최근 바뀐 순. 최대 100건 */
export async function loadRequestQueue(filter: RequestQueueFilter, now = new Date()): Promise<RequestQueue> {
  const admin = createAdminClient();
  let query = admin.from("venue_requests").select(ROW_COLUMNS);
  if (filter.status === "open") query = query.in("status", ["new", "contacting"]);
  else if (filter.status === "notify") query = query.eq("status", "cancelled").not("resolved_at", "is", null);
  else if (filter.status !== "all") query = query.eq("status", filter.status);
  query =
    filter.status === "open"
      ? query.order("created_at", { ascending: true })
      : query.order("updated_at", { ascending: false });
  const { data, error } = await query.order("id", { ascending: true }).limit(REQUEST_QUEUE_LIMIT);
  if (error) throw new RequestLoadError("requests", error.code || "unknown");

  const counts = await viewCounts(admin);
  const people = await names(admin, data.flatMap((r) => [r.user_id, r.handled_by]));
  const cats = await categories(admin, data.map((r) => r.category_code));
  return { rows: data.map((raw) => toRow(raw, people, cats, now)), counts };
}

async function viewCounts(admin: Admin): Promise<Record<RequestView, number>> {
  const base = () => admin.from("venue_requests").select("id", { count: "exact", head: true });
  const queries: Record<RequestView, PromiseLike<{ count: number | null; error: { code: string } | null }>> = {
    open: base().in("status", ["new", "contacting"]),
    approved: base().eq("status", "approved"),
    notify: base().eq("status", "cancelled").not("resolved_at", "is", null),
    rejected: base().eq("status", "rejected"),
    expired: base().eq("status", "expired"),
    cancelled: base().eq("status", "cancelled"),
    all: base(),
  };
  const entries = await Promise.all(
    REQUEST_VIEWS.map(async (view) => {
      const { count, error } = await queries[view];
      if (error) throw new RequestLoadError("counts", error.code || "unknown");
      return [view, count ?? 0] as const;
    }),
  );
  return Object.fromEntries(entries) as Record<RequestView, number>;
}

/** 운영자 첫 화면의 요약: 처리할 요청, 그중 목표 시간을 넘긴 것, 점포에 알릴 취소 */
export async function loadRequestSummary(now = new Date()): Promise<RequestSummary> {
  const admin = createAdminClient();
  const cutoff = new Date(now.getTime() - TARGET_MS).toISOString();
  const head = () => admin.from("venue_requests").select("id", { count: "exact", head: true });
  const [open, overdue, notify] = await Promise.all([
    head().in("status", ["new", "contacting"]),
    head().in("status", ["new", "contacting"]).lt("created_at", cutoff),
    head().eq("status", "cancelled").not("resolved_at", "is", null),
  ]);
  for (const result of [open, overdue, notify]) {
    if (result.error) throw new RequestLoadError("counts", result.error.code || "unknown");
  }
  return { open: open.count ?? 0, overdue: overdue.count ?? 0, notify: notify.count ?? 0 };
}

/** 요청 한 건과 승인에 고를 수 있는 장소. 없으면 null */
export async function loadRequest(id: string, now = new Date()): Promise<RequestDetail | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("venue_requests")
    .select(
      `${ROW_COLUMNS}, place_address, place_link, note, approved_venue_id, approved_start, approved_end, approved_party_max, reject_reason, cancelled_at`,
    )
    .eq("id", id)
    .maybeSingle();
  if (error) throw new RequestLoadError("requests", error.code || "unknown");
  if (!data) return null;

  const people = await names(admin, [data.user_id, data.handled_by]);
  const cats = await categories(admin, [data.category_code]);
  const allowed = cats.get(data.category_code)?.allowed ?? [];
  const venueOptions = await curatedVenues(admin, allowed);

  let approvedVenue: RequestDetail["approvedVenue"] = null;
  if (data.approved_venue_id) {
    const { data: venue, error: venueError } = await admin
      .from("venues")
      .select("id, name_ko, name_en")
      .eq("id", data.approved_venue_id)
      .maybeSingle();
    if (venueError) throw new RequestLoadError("venues", venueError.code || "unknown");
    approvedVenue = venue ? { id: venue.id, nameKo: venue.name_ko, nameEn: venue.name_en } : null;
  }

  return {
    ...toRow(data, people, cats, now),
    placeAddress: data.place_address,
    placeLink: data.place_link,
    note: data.note,
    approvedVenue,
    approvedStart: data.approved_start,
    approvedEnd: data.approved_end,
    approvedPartyMax: data.approved_party_max,
    rejectReason: (data.reject_reason as RejectReason | null) ?? null,
    resolvedAt: data.resolved_at,
    cancelledAt: data.cancelled_at,
    allowedVenueTypes: allowed,
    venueOptions,
  };
}

/** 승인에 고를 수 있는 비제휴 장소(활성, 확인됨, 허용 유형). 이름순 */
async function curatedVenues(admin: Admin, allowed: VenueType[]): Promise<CuratedVenueOption[]> {
  if (allowed.length === 0) return [];
  const { data, error } = await admin
    .from("venues")
    .select("id, name_ko, name_en, area_code, address, venue_type, standing_approval, max_party_size")
    .eq("source", "curated")
    .eq("verification_status", "approved")
    .eq("active", true)
    .in("venue_type", allowed)
    .order("name_ko")
    .limit(200);
  if (error) throw new RequestLoadError("venues", error.code || "unknown");
  return data.map((row) => ({
    id: row.id,
    nameKo: row.name_ko,
    nameEn: row.name_en,
    areaCode: row.area_code,
    address: row.address ?? "",
    venueType: row.venue_type as VenueType,
    standingApproval: row.standing_approval,
    maxPartySize: row.max_party_size,
  }));
}

function toActionResult<T>(outcome: RpcOutcome<T>): OperatorActionResult<T> {
  if (outcome.ok) return { ok: true, data: outcome.data };
  return { ok: false, code: outcome.kind === "business" ? outcome.code : "SYSTEM" };
}

/** 처리 시작(new → contacting). 가져간 운영자가 기록된다. 감사 로그: venue_request.contacting */
export async function startContacting(input: unknown): Promise<OperatorActionResult<Record<string, never>>> {
  const parsed = z.object({ requestId: z.uuid() }).safeParse(input);
  if (!parsed.success) return { ok: false, code: "INVALID_INPUT" };
  const { requestId } = parsed.data;
  return runOperatorAction(
    { action: "venue_request.contacting", targetType: "venue_request", targetId: requestId },
    async ({ operatorId, admin }) => {
      const outcome = await setVenueRequestContacting(admin, { p_request_id: requestId, p_operator: operatorId });
      return outcome.ok ? { ok: true, data: {} } : toActionResult(outcome);
    },
  );
}

/**
 * 승인: 점포가 확인해 준 장소·시간대(서울 시각)·최대 인원. 사용자에게 승인 알림이 간다.
 * 감사 로그: venue_request.approve, detail { venue_id, party_max } — 장소 이름·메모는 넣지 않는다
 */
export async function approveRequest(input: unknown): Promise<OperatorActionResult<Record<string, never>>> {
  const parsed = approveRequestInput.safeParse(input);
  if (!parsed.success) return { ok: false, code: "INVALID_INPUT" };
  const { requestId, venueId, start, end, partyMax } = parsed.data;
  return runOperatorAction(
    { action: "venue_request.approve", targetType: "venue_request", targetId: requestId, detail: { venue_id: venueId, party_max: partyMax } },
    async ({ operatorId, admin }) => {
      const outcome = await resolveVenueRequest(admin, {
        p_request_id: requestId,
        p_operator: operatorId,
        p_decision: "approve",
        p_venue_id: venueId,
        p_approved_start: seoulInputToIso(start)!,
        p_approved_end: seoulInputToIso(end)!,
        p_party_max: partyMax,
      });
      return outcome.ok ? { ok: true, data: {} } : toActionResult(outcome);
    },
  );
}

/** 거절: 사유 코드. 사용자에게 사유 문구와 함께 알림이 간다. 감사 로그: venue_request.reject, detail { reason } */
export async function rejectRequest(input: unknown): Promise<OperatorActionResult<Record<string, never>>> {
  const parsed = rejectRequestInput.safeParse(input);
  if (!parsed.success) return { ok: false, code: "INVALID_INPUT" };
  const { requestId, reason } = parsed.data;
  return runOperatorAction(
    { action: "venue_request.reject", targetType: "venue_request", targetId: requestId, detail: { reason } },
    async ({ operatorId, admin }) => {
      const outcome = await resolveVenueRequest(admin, {
        p_request_id: requestId,
        p_operator: operatorId,
        p_decision: "reject",
        p_reject_reason: reason,
      });
      return outcome.ok ? { ok: true, data: {} } : toActionResult(outcome);
    },
  );
}

export type SaveCuratedVenueResult = { venueId: string; created: boolean };

/**
 * 비제휴 장소 만들기·고치기(운영자가 점포에 확인한 장소, 02 3.6).
 * 감사 로그: venue.create_curated / venue.update_curated, 대상 curated_venue, detail { active, standing_approval, request_id? } — 이름·주소는 넣지 않는다
 */
export async function saveCuratedVenue(input: unknown): Promise<OperatorActionResult<SaveCuratedVenueResult>> {
  const parsed = curatedVenueInput.safeParse(input);
  if (!parsed.success) return { ok: false, code: "INVALID_INPUT" };
  const v = parsed.data;
  return runOperatorAction(
    {
      action: v.venueId ? "venue.update_curated" : "venue.create_curated",
      // 비제휴 장소는 제휴 장소 화면(/admin/venues)에 없으므로 대상 종류를 나눈다
      targetType: "curated_venue",
      targetId: v.venueId,
      detail: { active: v.active, standing_approval: v.standingApproval, ...(v.requestId ? { request_id: v.requestId } : {}) },
    },
    async ({ operatorId, admin }) =>
      toActionResult(
        await adminSaveCuratedVenue(admin, {
          p_operator: operatorId,
          p_name_ko: v.nameKo,
          p_name_en: v.nameEn ?? "",
          p_venue_type: v.venueType,
          p_area_code: v.areaCode,
          p_address: v.address,
          p_latitude: v.latitude,
          p_longitude: v.longitude,
          p_official_url: v.officialUrl ?? "",
          p_standing_approval: v.standingApproval,
          // 상시 허용이 아니면 DB가 이 값을 쓰지 않고 NULL로 저장한다(상시 허용이면 zod가 값을 요구한다)
          p_max_party_size: v.maxPartySize ?? 0,
          p_active: v.active,
          p_venue_id: v.venueId,
        }),
      ),
    (data) => ({ targetId: data.venueId }),
  );
}
