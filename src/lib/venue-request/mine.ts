import "server-only";

import type { FeedContext } from "@/lib/entry/context";
import type { Db } from "@/lib/rpc/call";
import { REJECT_REASONS, type RejectReason, type RequestState } from "./format";
import { loadAlternatives, type PartnerAlternative } from "./options";

/**
 * My 상단 "Place requests"(04 S4b 요청 상태 표, JT-702). 사용자 세션으로 본인 행만 읽는다(RLS).
 * - 진행 중(new, contacting, 미사용 approved)은 항상, 끝난 요청(사용됨, 거절, 만료, 취소)은 마지막 변경 후 14일까지
 * - 진행 중 먼저, 그다음 최근 변경 순. 최대 10개
 * - 승인 시간대가 지났는데 아직 만료 처리(크론) 전이면 만료로 보인다
 * - 거절된 요청에는 같은 지역의 제휴 장소 대안을 붙인다(요청 시트와 같은 기준). 카테고리가 꺼져 안 보이면 대안 없음
 */
export const FINISHED_DAYS = 14;
export const REQUESTS_LIMIT = 10;
const DAY_MS = 86_400_000;
const DEFAULT_GROUP = "dining";

export type MyRequest = {
  id: string;
  state: RequestState;
  /** 문구의 table/group 구분(카테고리가 꺼져 안 보이면 dining) */
  group: string;
  placeName: string;
  desiredStart: string;
  partySize: number;
  /** approved: 승인된 장소 이름(읽을 수 없으면 null), 시간대, 최대 인원 */
  venueName: string | null;
  approvedStart: string | null;
  approvedEnd: string | null;
  approvedPartyMax: number | null;
  /** used: 만든 모임 */
  slotId: string | null;
  /** rejected: 사유(모르는 값은 other) */
  rejectReason: RejectReason | null;
  alternatives: PartnerAlternative[];
};

export class MyRequestsError extends Error {
  constructor(readonly step: string, readonly code: string | undefined) {
    super(`my requests ${step} failed`);
  }
}

type Row = {
  id: string;
  status: string;
  category_code: string;
  place_name: string;
  desired_start: string;
  party_size: number;
  approved_venue_id: string | null;
  approved_start: string | null;
  approved_end: string | null;
  approved_party_max: number | null;
  used_slot_id: string | null;
  reject_reason: string | null;
  updated_at: string;
};

export function requestState(row: Pick<Row, "status" | "used_slot_id" | "approved_end">, now: Date): RequestState {
  switch (row.status) {
    case "new":
    case "contacting":
    case "rejected":
    case "cancelled":
      return row.status;
    case "approved":
      if (row.used_slot_id) return "used";
      return row.approved_end && Date.parse(row.approved_end) <= now.getTime() ? "expired" : "approved";
    default:
      return "expired";
  }
}

const ACTIVE: readonly RequestState[] = ["new", "contacting", "approved"];

export async function loadMyRequests(
  db: Db,
  { userId, locale, now, context }: { userId: string; locale: string; now: Date; context: FeedContext | null },
): Promise<MyRequest[]> {
  const since = new Date(now.getTime() - FINISHED_DAYS * DAY_MS).toISOString();
  const res = await db
    .from("venue_requests")
    .select(
      "id, status, category_code, place_name, desired_start, party_size, approved_venue_id, approved_start, approved_end, approved_party_max, used_slot_id, reject_reason, updated_at",
    )
    .eq("user_id", userId)
    .or(`status.in.(new,contacting),and(status.eq.approved,used_slot_id.is.null),updated_at.gte.${since}`)
    .order("updated_at", { ascending: false })
    .limit(50);
  if (res.error) throw new MyRequestsError("requests", res.error.code);

  const rows = res.data
    .map((row) => ({ row, state: requestState(row, now) }))
    .sort((a, b) => Number(ACTIVE.includes(b.state)) - Number(ACTIVE.includes(a.state)))
    .slice(0, REQUESTS_LIMIT);
  if (!rows.length) return [];

  const venueIds = [...new Set(rows.flatMap(({ row }) => (row.approved_venue_id ? [row.approved_venue_id] : [])))];
  const categoryCodes = [...new Set(rows.map(({ row }) => row.category_code))];
  const [venuesRes, categoriesRes] = await Promise.all([
    venueIds.length
      ? db.from("venues").select("id, name_ko, name_en").in("id", venueIds)
      : Promise.resolve({ data: [] as { id: string; name_ko: string; name_en: string | null }[], error: null }),
    db.from("activity_categories").select("code, group_code, allowed_venue_types").in("code", categoryCodes),
  ]);
  if (venuesRes.error) throw new MyRequestsError("venues", venuesRes.error.code);
  if (categoriesRes.error) throw new MyRequestsError("categories", categoriesRes.error.code);

  const venueNames = new Map(venuesRes.data.map((v) => [v.id, locale === "ko" ? v.name_ko : (v.name_en ?? v.name_ko)]));
  // 같은 카테고리의 거절 카드는 같은 대안을 쓴다
  const alternatives = new Map<string, PartnerAlternative[]>();
  const groups = new Map(categoriesRes.data.map((c) => [c.code, c.group_code]));
  const rejectedCodes = new Set(rows.filter((r) => r.state === "rejected").map(({ row }) => row.category_code));
  await Promise.all(
    categoriesRes.data.filter((c) => rejectedCodes.has(c.code)).map(async (c) => {
      alternatives.set(c.code, await loadAlternatives(db, { types: c.allowed_venue_types, locale, context }));
    }),
  ).catch((error: unknown) => {
    const code = error instanceof Error && "code" in error ? String(error.code) : undefined;
    throw new MyRequestsError("alternatives", code);
  });

  return rows.map(({ row, state }) => ({
    id: row.id,
    state,
    group: groups.get(row.category_code) ?? DEFAULT_GROUP,
    placeName: row.place_name,
    desiredStart: row.desired_start,
    partySize: row.party_size,
    venueName: row.approved_venue_id ? (venueNames.get(row.approved_venue_id) ?? null) : null,
    approvedStart: row.approved_start,
    approvedEnd: row.approved_end,
    approvedPartyMax: row.approved_party_max,
    slotId: row.used_slot_id,
    rejectReason:
      state === "rejected"
        ? (REJECT_REASONS.find((reason) => reason === row.reject_reason) ?? "other")
        : null,
    alternatives: state === "rejected" ? (alternatives.get(row.category_code) ?? []) : [],
  }));
}
