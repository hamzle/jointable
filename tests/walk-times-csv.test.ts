import { describe, expect, it } from "vitest";

import { csvCell, parseWalkTimesCsv, splitCsv, WALK_CSV_MAX_ROWS } from "@/lib/admin/walk-times-csv";

// JT-808(D-7): 숙소 하나 단위 도보 시간 CSV. 머리 hotel_id,venue_id,minutes, 값은 1~60분, 빈 값은 "도보 시간 없음"
const HOTEL = "00000000-0000-4000-8000-000000000101";
const V1 = "00000000-0000-4000-8000-000000000201";
const V2 = "00000000-0000-4000-8000-000000000202";
const V3 = "00000000-0000-4000-8000-000000000203";
const HEAD = "hotel_id,venue_id,minutes";

describe("splitCsv", () => {
  it("handles quotes, escaped quotes, commas, CRLF and newlines inside quotes", () => {
    expect(splitCsv('a,"b,c","say ""hi"""\r\n1,"two\nlines",3\n\n')!.records).toEqual([
      { line: 1, fields: ["a", "b,c", 'say "hi"'] },
      { line: 2, fields: ["1", "two\nlines", "3"] },
    ]);
  });

  it("reports an unclosed quote", () => {
    expect(splitCsv('a,"b\n1,2')).toBeNull();
  });
});

describe("parseWalkTimesCsv", () => {
  it("reads rows, ignores extra columns and a BOM, and skips blank minutes", () => {
    const csv = `\uFEFF${HEAD},venue_name,area\r\n${HOTEL},${V1},7,"Jeon's Grill, Mapo",hongdae\r\n${HOTEL},${V2},,Bar,hongdae\r\n\r\n${HOTEL.toUpperCase()},${V3.toUpperCase()}, 60 ,X,hongdae\r\n`;
    expect(parseWalkTimesCsv(csv, HOTEL)).toEqual({
      ok: true,
      rows: [
        { venueId: V1, minutes: 7, line: 2 },
        { venueId: V3, minutes: 60, line: 5 },
      ],
      errors: [],
      skipped: 1,
    });
  });

  it("lists every bad row with its line number", () => {
    const other = "00000000-0000-4000-8000-000000000102";
    const csv = [HEAD, `${HOTEL},${V1},0`, `${HOTEL},${V2},61`, `${HOTEL},${V3},7.5`, `${other},${V1},5`, `${HOTEL},nope,5`, `${HOTEL},${V2}`, `${HOTEL},${V1},5`, `${HOTEL},${V1},6`].join("\n");
    const result = parseWalkTimesCsv(csv, HOTEL);
    expect(result.ok && result.errors).toEqual([
      { line: 2, code: "invalid_minutes" },
      { line: 3, code: "invalid_minutes" },
      { line: 4, code: "invalid_minutes" },
      { line: 5, code: "other_hotel" },
      { line: 6, code: "invalid_venue" },
      { line: 7, code: "columns" },
      // 2번째 줄(값 오류)과 같은 장소도 중복이다
      { line: 8, code: "duplicate_venue" },
      { line: 9, code: "duplicate_venue" },
    ]);
  });

  it("rejects the whole file for a wrong header, no rows, too many rows or a broken quote", () => {
    expect(parseWalkTimesCsv("", HOTEL)).toEqual({ ok: false, error: "empty" });
    expect(parseWalkTimesCsv(" \n\n", HOTEL)).toEqual({ ok: false, error: "empty" });
    expect(parseWalkTimesCsv("venue_id,hotel_id,minutes\n", HOTEL)).toEqual({ ok: false, error: "bad_header" });
    const many = [HEAD, ...Array.from({ length: WALK_CSV_MAX_ROWS + 1 }, () => `${HOTEL},${V1},5`)].join("\n");
    expect(parseWalkTimesCsv(many, HOTEL)).toEqual({ ok: false, error: "too_many_rows" });
    expect(parseWalkTimesCsv(`${HEAD}\n"${HOTEL},${V1},5`, HOTEL)).toEqual({ ok: false, error: "unclosed_quote" });
    expect(parseWalkTimesCsv(`${HEAD}\n${"x".repeat(100_001)}`, HOTEL)).toEqual({ ok: false, error: "too_large" });
  });

  it("accepts a header-only file as 'no walk times'", () => {
    expect(parseWalkTimesCsv(`${HEAD}\n`, HOTEL)).toEqual({ ok: true, rows: [], errors: [], skipped: 0 });
  });
});

describe("csvCell", () => {
  it("quotes commas and quotes and stops spreadsheet formulas", () => {
    expect(csvCell("Plain")).toBe("Plain");
    expect(csvCell('Jeon\'s "Grill", Mapo')).toBe('"Jeon\'s ""Grill"", Mapo"');
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell("+1,2")).toBe("\"'+1,2\"");
    expect(csvCell("@x")).toBe("'@x");
  });
});
