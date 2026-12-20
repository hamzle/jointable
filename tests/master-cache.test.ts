import { beforeEach, describe, expect, it, vi } from "vitest";

// JT-905 마스터 데이터 캐시: 공개(anon) 클라이언트로 읽고, 실패는 캐시하지 않도록 던지며, 태그·수명을 붙인다.
const cacheLife = vi.fn();
const cacheTag = vi.fn();
vi.mock("next/cache", () => ({ cacheLife: (...a: unknown[]) => cacheLife(...a), cacheTag: (...a: unknown[]) => cacheTag(...a) }));
vi.mock("server-only", () => ({}));

type Result = { data: unknown; error: { code: string } | null };
let result: Result;
const calls: { table: string; ops: unknown[][] }[] = [];
function builder(table: string) {
  const entry = { table, ops: [] as unknown[][] };
  calls.push(entry);
  const b: Record<string, unknown> = {};
  for (const op of ["select", "eq", "order"]) b[op] = (...args: unknown[]) => (entry.ops.push([op, ...args]), b);
  b.maybeSingle = () => Promise.resolve(result);
  b.then = (resolve: (r: Result) => unknown) => Promise.resolve(result).then(resolve);
  return b;
}
vi.mock("@/lib/supabase/public", () => ({ createPublicClient: () => ({ from: builder }) }));

const { cachedAreas, cachedHotel, cachedWalkTimes, MasterDataError, MASTER_TAGS } = await import("@/lib/master/cache");

beforeEach(() => {
  calls.length = 0;
  cacheLife.mockClear();
  cacheTag.mockClear();
});

describe("master data cache", () => {
  it("areas: minutes, tagged, ordered by code", async () => {
    result = { data: [{ code: "hongdae", label_ko: "홍대", label_en: "Hongdae" }], error: null };
    await expect(cachedAreas()).resolves.toEqual(result.data);
    expect(cacheLife).toHaveBeenCalledWith("minutes");
    expect(cacheTag).toHaveBeenCalledWith(MASTER_TAGS.areas);
    expect(calls[0]).toEqual({ table: "areas", ops: [["select", "code, label_ko, label_en"], ["order", "code"]] });
  });

  it("hotel: name and area, or null when inactive", async () => {
    result = { data: { name: "Hotel Mono", area_code: "hongdae", areas: { label_ko: "홍대", label_en: "Hongdae" } }, error: null };
    await expect(cachedHotel("h1")).resolves.toEqual({
      name: "Hotel Mono",
      area_code: "hongdae",
      area: { label_ko: "홍대", label_en: "Hongdae" },
    });
    expect(calls[0].ops).toContainEqual(["eq", "id", "h1"]);
    result = { data: null, error: null };
    await expect(cachedHotel("gone")).resolves.toBeNull();
  });

  it("walk times: hours, a venue → minutes map for the hotel", async () => {
    result = { data: [{ venue_id: "v1", walk_minutes: 6 }, { venue_id: "v2", walk_minutes: 12 }], error: null };
    await expect(cachedWalkTimes("h1")).resolves.toEqual({ v1: 6, v2: 12 });
    expect(cacheLife).toHaveBeenCalledWith("hours");
    expect(cacheTag).toHaveBeenCalledWith(MASTER_TAGS.walk);
    expect(calls[0].ops).toContainEqual(["eq", "hotel_id", "h1"]);
  });

  it("throws (so nothing is cached) with only the step and code", async () => {
    result = { data: null, error: { code: "PGRST301" } };
    const error = await cachedWalkTimes("h1").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(MasterDataError);
    expect(error).toMatchObject({ step: "walk", code: "PGRST301" });
  });
});
