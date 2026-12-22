import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// JT-808(D-7): 도보 시간 미리 보기·저장 Action(권한 → 파일 확인 → RPC → 감사 기록, 캐시 비우기)
const state = vi.hoisted(() => ({
  claims: null as Record<string, unknown> | null,
  operator: true,
  rpc: vi.fn(),
  updateTag: vi.fn(),
  tables: {} as Record<string, unknown[]>,
  response: { data: { ok: true, added: 1, updated: 1, removed: 1, unchanged: 0, total: 2 } as unknown, error: null as unknown },
}));

vi.mock("next/cache", () => ({ updateTag: state.updateTag }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getClaims: async () => ({ data: state.claims ? { claims: state.claims } : null, error: null }) },
    rpc: async () => ({ data: state.operator, error: null }),
  }),
}));
// from(table)는 거르는 조건을 무시하고 표의 행을 그대로 돌려준다(테스트 데이터는 이 숙소 것만 둔다)
function query(rows: unknown[]) {
  const result = { data: rows, error: null };
  const chain: Record<string, unknown> = {
    then: (resolve: (value: typeof result) => unknown) => Promise.resolve(result).then(resolve),
    maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
  };
  for (const name of ["select", "eq", "in", "order", "limit"]) chain[name] = () => chain;
  return chain;
}
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => query(state.tables[table] ?? []),
    rpc: async (name: string, args: unknown) => {
      state.rpc(name, args);
      return name === "log_admin_action" ? { data: { ok: true, id: 1 }, error: null } : state.response;
    },
  }),
}));

import { previewWalkTimes, replaceWalkTimes } from "@/lib/admin/walk-times";

const OPERATOR = "00000000-0000-4000-a000-0000000009a1";
const HOTEL = "00000000-0000-4000-8000-000000000101";
const V1 = "00000000-0000-4000-8000-000000000201";
const V2 = "00000000-0000-4000-8000-000000000202";
const V3 = "00000000-0000-4000-8000-000000000203";
const venue = (id: string, name: string) => ({ id, name_en: name, name_ko: name, area_code: "hongdae", active: true });
const walk = (venueId: string, minutes: number, name: string) => ({
  venue_id: venueId,
  walk_minutes: minutes,
  venues: { name_en: name, name_ko: name, area_code: "hongdae", active: true },
});
// 지금: V1 5분, V3 9분. 파일: V1 5분(그대로), V2 8분(새로), V3 없음(삭제)
const CSV = `hotel_id,venue_id,minutes\n${HOTEL},${V1},5\n${HOTEL},${V2},8\n${HOTEL},${V3},\n`;

beforeEach(() => {
  state.claims = { sub: OPERATOR, aal: "aal2" };
  state.operator = true;
  state.rpc.mockReset();
  state.updateTag.mockReset();
  state.tables = {
    hotels: [{ id: HOTEL }],
    venues: [venue(V1, "Alpha"), venue(V2, "Bravo")],
    venue_walk_times: [walk(V1, 5, "Alpha"), walk(V3, 9, "Charlie")],
  };
  state.response = { data: { ok: true, added: 1, updated: 0, removed: 1, unchanged: 1, total: 2 }, error: null };
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("previewWalkTimes", () => {
  it("shows new, changed and removed places without saving or auditing", async () => {
    expect(await previewWalkTimes({ hotelId: HOTEL, csv: CSV })).toEqual({
      ok: true,
      data: {
        kind: "changes",
        added: [{ venueId: V2, name: "Bravo", before: null, after: 8 }],
        updated: [],
        removed: [{ venueId: V3, name: "Charlie", before: 9, after: null }],
        unchanged: 1,
        total: 2,
      },
    });
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("reports rows whose place doesn't exist", async () => {
    state.tables.venues = [venue(V1, "Alpha")];
    expect(await previewWalkTimes({ hotelId: HOTEL, csv: CSV })).toEqual({ ok: true, data: { kind: "line_errors", errors: [{ line: 3, code: "unknown_venue" }] } });
  });

  it("reports file problems and a missing hotel", async () => {
    expect(await previewWalkTimes({ hotelId: HOTEL, csv: "nope\n" })).toEqual({ ok: true, data: { kind: "file_error", error: "bad_header" } });
    state.tables.hotels = [];
    expect(await previewWalkTimes({ hotelId: HOTEL, csv: CSV })).toEqual({ ok: false, code: "HOTEL_NOT_FOUND" });
  });

  it("refuses people who are not operators and bad input", async () => {
    state.operator = false;
    expect(await previewWalkTimes({ hotelId: HOTEL, csv: CSV })).toEqual({ ok: false, code: "FORBIDDEN" });
    expect(await previewWalkTimes({ hotelId: "nope", csv: CSV })).toEqual({ ok: false, code: "INVALID_INPUT" });
  });
});

describe("replaceWalkTimes", () => {
  it("sends the rows, audits only the counts and clears the feed's walk time cache", async () => {
    expect(await replaceWalkTimes({ hotelId: HOTEL, csv: CSV })).toEqual({
      ok: true,
      data: { added: 1, updated: 0, removed: 1, unchanged: 1, total: 2 },
    });
    expect(state.rpc).toHaveBeenNthCalledWith(1, "admin_replace_walk_times", {
      p_hotel_id: HOTEL,
      p_operator: OPERATOR,
      p_rows: [
        { venue_id: V1, minutes: 5 },
        { venue_id: V2, minutes: 8 },
      ],
    });
    expect(state.rpc).toHaveBeenNthCalledWith(
      2,
      "log_admin_action",
      expect.objectContaining({
        p_action: "hotel.walk_times",
        p_target_type: "hotel",
        p_target_id: HOTEL,
        p_detail: { added: 1, updated: 0, removed: 1, total: 2 },
        p_result: "ok",
      }),
    );
    expect(state.updateTag).toHaveBeenCalledWith("master:walk");
  });

  it("doesn't save a file with bad rows", async () => {
    const result = await replaceWalkTimes({ hotelId: HOTEL, csv: `${CSV}${HOTEL},${V1},99\n` });
    expect(result).toEqual({ ok: false, code: "INVALID_INPUT" });
    expect(state.rpc).not.toHaveBeenCalledWith("admin_replace_walk_times", expect.anything());
    expect(state.updateTag).not.toHaveBeenCalled();
  });

  it("passes database codes through", async () => {
    state.response = { data: { ok: false, code: "HOTEL_NOT_FOUND" }, error: null };
    expect(await replaceWalkTimes({ hotelId: HOTEL, csv: CSV })).toEqual({ ok: false, code: "HOTEL_NOT_FOUND" });
    expect(state.updateTag).not.toHaveBeenCalled();
  });

  it("refuses people who are not operators before reading anything", async () => {
    state.operator = false;
    expect(await replaceWalkTimes({ hotelId: HOTEL, csv: CSV })).toEqual({ ok: false, code: "FORBIDDEN" });
    expect(state.rpc).not.toHaveBeenCalled();
  });
});
