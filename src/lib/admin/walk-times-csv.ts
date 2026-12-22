// 도보 시간 CSV(JT-808, D-7). 운영자가 지도 앱의 도보 경로 시간을 재서 숙소 하나 단위로 올린다.
// 형식: 첫 줄 머리 `hotel_id,venue_id,minutes`(뒤에 다른 열이 있어도 된다. 내려받은 양식의 venue_name·area는 무시),
// 이후 한 줄에 장소 하나. minutes가 비어 있으면 "도보 시간 없음"(저장하지 않음, 있던 값은 지워진다).
// 화면·서버 모두에서 쓰는 순수 함수다. DB 확인(장소가 있는지)은 서버와 RPC가 한다.
import { z } from "zod";

export const WALK_CSV_MAX_BYTES = 100_000;
export const WALK_CSV_MAX_ROWS = 500;
export const WALK_MINUTES_MIN = 1;
export const WALK_MINUTES_MAX = 60;
export const WALK_CSV_HEADER = ["hotel_id", "venue_id", "minutes"] as const;

/** 파일 전체 오류 */
export type WalkCsvFileError = "empty" | "too_large" | "bad_header" | "too_many_rows" | "unclosed_quote";
/** 줄 오류. line은 파일의 줄 번호(머리 포함, 1부터) */
export type WalkCsvRowError = "columns" | "other_hotel" | "invalid_venue" | "invalid_minutes" | "duplicate_venue" | "unknown_venue";
export type WalkCsvLineError = { line: number; code: WalkCsvRowError };

export type WalkRow = { venueId: string; minutes: number; line: number };
export type WalkCsvResult =
  | { ok: true; rows: WalkRow[]; errors: WalkCsvLineError[]; skipped: number }
  | { ok: false; error: WalkCsvFileError };

const guid = z.guid();

/** RFC 4180 CSV를 줄(레코드)과 그 시작 줄 번호로 나눈다. 따옴표 안의 쉼표·줄바꿈·"" 를 처리한다 */
export function splitCsv(text: string): { records: { line: number; fields: string[] }[] } | null {
  const records: { line: number; fields: string[] }[] = [];
  let field = "";
  let fields: string[] = [];
  let quoted = false;
  let line = 1;
  let start = 1;
  let any = false;
  const push = () => {
    fields.push(field);
    if (any || fields.length > 1 || field !== "") records.push({ line: start, fields });
    field = "";
    fields = [];
    any = false;
  };
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else quoted = false;
      } else {
        if (ch === "\n") line += 1;
        field += ch;
      }
      continue;
    }
    if (ch === '"' && field === "") {
      quoted = true;
      any = true;
    } else if (ch === ",") {
      fields.push(field);
      field = "";
      any = true;
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i += 1;
      push();
      line += 1;
      start = line;
    } else {
      field += ch;
    }
  }
  if (quoted) return null;
  push();
  return { records };
}

/**
 * 파일을 읽어 저장할 행과 줄 오류를 돌려준다. 머리가 틀리거나 너무 크면 파일 오류.
 * 줄 오류가 하나라도 있으면 저장하지 않는다(화면이 오류 줄을 모두 보여 준다).
 */
export function parseWalkTimesCsv(text: string, hotelId: string): WalkCsvResult {
  if (new TextEncoder().encode(text).length > WALK_CSV_MAX_BYTES) return { ok: false, error: "too_large" };
  const split = splitCsv(text.replace(/^\uFEFF/, ""));
  if (!split) return { ok: false, error: "unclosed_quote" };
  const records = split.records.filter((r) => r.fields.some((f) => f.trim() !== ""));
  if (records.length === 0) return { ok: false, error: "empty" };

  const [head, ...body] = records;
  const names = head!.fields.map((f) => f.trim().toLowerCase());
  if (WALK_CSV_HEADER.some((name, i) => names[i] !== name)) return { ok: false, error: "bad_header" };
  if (body.length > WALK_CSV_MAX_ROWS) return { ok: false, error: "too_many_rows" };

  const hotel = hotelId.toLowerCase();
  const rows: WalkRow[] = [];
  const errors: WalkCsvLineError[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  for (const { line, fields } of body) {
    if (fields.length < WALK_CSV_HEADER.length) {
      errors.push({ line, code: "columns" });
      continue;
    }
    const [rawHotel, rawVenue, rawMinutes] = fields.map((f) => f.trim());
    if (rawHotel!.toLowerCase() !== hotel) {
      errors.push({ line, code: "other_hotel" });
      continue;
    }
    if (!guid.safeParse(rawVenue).success) {
      errors.push({ line, code: "invalid_venue" });
      continue;
    }
    const venueId = rawVenue!.toLowerCase();
    if (seen.has(venueId)) {
      errors.push({ line, code: "duplicate_venue" });
      continue;
    }
    seen.add(venueId);
    if (rawMinutes === "") {
      skipped += 1;
      continue;
    }
    if (!/^\d{1,2}$/.test(rawMinutes!) || Number(rawMinutes) < WALK_MINUTES_MIN || Number(rawMinutes) > WALK_MINUTES_MAX) {
      errors.push({ line, code: "invalid_minutes" });
      continue;
    }
    rows.push({ venueId, minutes: Number(rawMinutes), line });
  }
  return { ok: true, rows, errors, skipped };
}

/** 스프레드시트가 수식으로 읽지 않도록(=, +, -, @로 시작) 앞에 '를 붙이고 필요하면 따옴표로 감싼다 */
export function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
