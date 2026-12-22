import "server-only";
// 숙소→장소 도보 시간 입력(JT-808, D-7). 운영자가 지도 앱으로 잰 값을 숙소 하나 단위 CSV로 올리면,
// 미리 보기(추가·변경·삭제)를 보여 준 뒤 그 숙소의 도보 시간을 파일 내용으로 바꾼다(admin_replace_walk_times).
// 읽기는 운영자 가드를 통과한 뒤 service role로, 쓰기는 runOperatorAction으로만 한다.
import { updateTag } from "next/cache";
import { z } from "zod";
import { MASTER_TAGS } from "@/lib/master/cache";
import { adminReplaceWalkTimes } from "@/lib/rpc/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { operatorSession, runOperatorAction, type OperatorActionResult } from "./guard";
import {
  csvCell,
  parseWalkTimesCsv,
  WALK_CSV_HEADER,
  WALK_CSV_MAX_BYTES,
  type WalkCsvFileError,
  type WalkCsvLineError,
} from "./walk-times-csv";

export class WalkTimeLoadError extends Error {
  constructor(
    readonly step: "walk" | "venues" | "hotel",
    readonly code: string,
  ) {
    super(`walk time ${step} failed`);
    this.name = "WalkTimeLoadError";
  }
}

export type WalkTimeRow = { venueId: string; name: string; areaCode: string; active: boolean; minutes: number };

type Admin = ReturnType<typeof createAdminClient>;
type VenueInfo = { name: string; areaCode: string; active: boolean };

function venueName(row: { name_en: string | null; name_ko: string }): string {
  return row.name_en?.trim() ? row.name_en : row.name_ko;
}

async function currentWalkTimes(admin: Admin, hotelId: string): Promise<WalkTimeRow[]> {
  const { data, error } = await admin
    .from("venue_walk_times")
    .select("venue_id, walk_minutes, venues(name_en, name_ko, area_code, active)")
    .eq("hotel_id", hotelId);
  if (error) throw new WalkTimeLoadError("walk", error.code || "unknown");
  return data
    .map((row) => ({
      venueId: row.venue_id,
      name: row.venues ? venueName(row.venues) : row.venue_id,
      areaCode: row.venues?.area_code ?? "",
      active: row.venues?.active ?? false,
      minutes: row.walk_minutes,
    }))
    .sort((a, b) => a.minutes - b.minutes || a.name.localeCompare(b.name));
}

/** 숙소 상세 화면: 지금 들어 있는 도보 시간(가까운 순) */
export async function loadWalkTimes(hotelId: string): Promise<WalkTimeRow[]> {
  return currentWalkTimes(createAdminClient(), hotelId);
}

/**
 * 내려받는 양식: 지금 값이 있는 장소 + 숙소와 같은 지역의 표시 중인 확인된 장소(값은 비움).
 * 열: hotel_id, venue_id, minutes, venue_name, area(뒤의 두 열은 올릴 때 무시). 장소 이름은 수식이 되지 않게 처리한다.
 * 숙소가 없으면 null
 */
export async function walkTimesTemplate(hotelId: string): Promise<string | null> {
  if (!z.uuid().safeParse(hotelId).success) return null;
  const admin = createAdminClient();
  const { data: hotel, error } = await admin.from("hotels").select("id, area_code").eq("id", hotelId).maybeSingle();
  if (error) throw new WalkTimeLoadError("hotel", error.code || "unknown");
  if (!hotel) return null;

  const [current, nearby] = await Promise.all([
    currentWalkTimes(admin, hotelId),
    admin
      .from("venues")
      .select("id, name_en, name_ko, area_code")
      .eq("area_code", hotel.area_code)
      .eq("active", true)
      .eq("verification_status", "approved")
      .order("name_ko", { ascending: true })
      .limit(500),
  ]);
  if (nearby.error) throw new WalkTimeLoadError("venues", nearby.error.code || "unknown");

  const has = new Set(current.map((row) => row.venueId));
  const lines = [
    [...WALK_CSV_HEADER, "venue_name", "area"].join(","),
    ...current.map((row) => [hotel.id, row.venueId, String(row.minutes), csvCell(row.name), row.areaCode].join(",")),
    ...nearby.data
      .filter((venue) => !has.has(venue.id))
      .map((venue) => [hotel.id, venue.id, "", csvCell(venueName(venue)), venue.area_code].join(",")),
  ];
  return `${lines.join("\r\n")}\r\n`;
}

const walkInput = z.object({ hotelId: z.uuid(), csv: z.string().max(WALK_CSV_MAX_BYTES * 2) });
export type WalkTimesInput = z.input<typeof walkInput>;

export type WalkChange = { venueId: string; name: string; before: number | null; after: number | null };
export type WalkPreview =
  | { kind: "file_error"; error: WalkCsvFileError }
  | { kind: "line_errors"; errors: WalkCsvLineError[] }
  | { kind: "changes"; added: WalkChange[]; updated: WalkChange[]; removed: WalkChange[]; unchanged: number; total: number };

/** 파일 → 저장할 행 + 바뀌는 내용. 없는 장소는 줄 오류(unknown_venue) */
type Planned = { preview: WalkPreview; rows: { venue_id: string; minutes: number }[] | null };

async function plan(admin: Admin, hotelId: string, csv: string): Promise<Planned> {
  const parsed = parseWalkTimesCsv(csv, hotelId);
  if (!parsed.ok) return { preview: { kind: "file_error", error: parsed.error }, rows: null };

  const ids = parsed.rows.map((row) => row.venueId);
  const known = new Map<string, VenueInfo>();
  if (ids.length > 0) {
    const { data, error } = await admin.from("venues").select("id, name_en, name_ko, area_code, active").in("id", ids);
    if (error) throw new WalkTimeLoadError("venues", error.code || "unknown");
    for (const venue of data) known.set(venue.id, { name: venueName(venue), areaCode: venue.area_code, active: venue.active });
  }
  const errors = [
    ...parsed.errors,
    ...parsed.rows.filter((row) => !known.has(row.venueId)).map((row) => ({ line: row.line, code: "unknown_venue" as const })),
  ].sort((a, b) => a.line - b.line);
  if (errors.length > 0) return { preview: { kind: "line_errors", errors }, rows: null };

  const current = new Map((await currentWalkTimes(admin, hotelId)).map((row) => [row.venueId, row]));
  const next = new Map(parsed.rows.map((row) => [row.venueId, row.minutes]));
  const added: WalkChange[] = [];
  const updated: WalkChange[] = [];
  let unchanged = 0;
  for (const [venueId, minutes] of next) {
    const before = current.get(venueId)?.minutes ?? null;
    const change = { venueId, name: known.get(venueId)!.name, before, after: minutes };
    if (before === null) added.push(change);
    else if (before !== minutes) updated.push(change);
    else unchanged += 1;
  }
  const removed = [...current.values()]
    .filter((row) => !next.has(row.venueId))
    .map((row) => ({ venueId: row.venueId, name: row.name, before: row.minutes, after: null }));
  const byName = (a: WalkChange, b: WalkChange) => a.name.localeCompare(b.name);
  return {
    preview: { kind: "changes", added: added.sort(byName), updated: updated.sort(byName), removed: removed.sort(byName), unchanged, total: next.size },
    rows: parsed.rows.map((row) => ({ venue_id: row.venueId, minutes: row.minutes })),
  };
}

/** 미리 보기(읽기만, 감사 기록 없음). 운영자가 아니면 FORBIDDEN */
export async function previewWalkTimes(input: unknown): Promise<OperatorActionResult<WalkPreview>> {
  const parsed = walkInput.safeParse(input);
  if (!parsed.success) return { ok: false, code: "INVALID_INPUT" };
  const session = await operatorSession();
  if (session.access !== "ok") return { ok: false, code: "FORBIDDEN" };
  const admin = createAdminClient();
  const { data: hotel, error } = await admin.from("hotels").select("id").eq("id", parsed.data.hotelId).maybeSingle();
  if (error) return { ok: false, code: "SYSTEM" };
  if (!hotel) return { ok: false, code: "HOTEL_NOT_FOUND" };
  try {
    return { ok: true, data: (await plan(admin, parsed.data.hotelId, parsed.data.csv)).preview };
  } catch {
    return { ok: false, code: "SYSTEM" };
  }
}

export type WalkSaveResult = { added: number; updated: number; removed: number; unchanged: number; total: number };

/**
 * 저장: 같은 파일을 다시 확인한 뒤 그 숙소의 도보 시간을 바꾼다. 오류가 있는 파일은 INVALID_INPUT.
 * 피드의 도보 시간 캐시(master:walk)를 바로 비운다.
 * 감사 로그: hotel.walk_times, 대상 hotel, detail { added, updated, removed, total } — 장소 이름은 넣지 않는다
 */
export async function replaceWalkTimes(input: unknown): Promise<OperatorActionResult<WalkSaveResult>> {
  const parsed = walkInput.safeParse(input);
  if (!parsed.success) return { ok: false, code: "INVALID_INPUT" };
  const { hotelId, csv } = parsed.data;
  const result = await runOperatorAction(
    { action: "hotel.walk_times", targetType: "hotel", targetId: hotelId },
    async ({ operatorId, admin }): Promise<OperatorActionResult<WalkSaveResult>> => {
      const planned = await plan(admin, hotelId, csv);
      if (!planned.rows) return { ok: false, code: "INVALID_INPUT" };
      const outcome = await adminReplaceWalkTimes(admin, { p_hotel_id: hotelId, p_operator: operatorId, p_rows: planned.rows });
      if (outcome.ok) return { ok: true, data: outcome.data };
      return { ok: false, code: outcome.kind === "business" ? outcome.code : "SYSTEM" };
    },
    (data) => ({ detail: { added: data.added, updated: data.updated, removed: data.removed, total: data.total } }),
  );
  if (result.ok) updateTag(MASTER_TAGS.walk);
  return result;
}
