import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { areaLabel, hotelCodeSchema, parseFeedContext, serializeFeedContext } from "@/lib/entry/context";
import { applyHotelEntry } from "@/lib/entry/hotel-entry";

const HOTEL_ID = "00000000-0000-4000-8000-000000000101";
const USER_ID = "00000000-0000-4000-a000-00000000000a";

describe("feed context cookie", () => {
  it("round-trips hotel and area contexts", () => {
    for (const context of [
      { kind: "hotel", hotelId: HOTEL_ID },
      { kind: "area", areaCode: "jongno_euljiro" },
    ] as const) {
      expect(parseFeedContext(serializeFeedContext(context))).toEqual(context);
      // document.cookie로 쓴 값(한 번 인코딩)도 읽는다
      expect(parseFeedContext(encodeURIComponent(serializeFeedContext(context)))).toEqual(context);
    }
  });

  it("ignores tampered values", () => {
    expect(parseFeedContext(undefined)).toBeNull();
    expect(parseFeedContext("not json")).toBeNull();
    expect(parseFeedContext('{"kind":"hotel","hotelId":"1 OR 1=1"}')).toBeNull();
    expect(parseFeedContext('{"kind":"area","areaCode":"../x"}')).toBeNull();
  });

  it("validates hotel codes before any lookup", () => {
    expect(hotelCodeSchema.safeParse("h-mono-hongdae").success).toBe(true);
    expect(hotelCodeSchema.safeParse("").success).toBe(false);
    expect(hotelCodeSchema.safeParse("<script>").success).toBe(false);
    expect(hotelCodeSchema.safeParse("a".repeat(65)).success).toBe(false);
  });

  it("uses the Korean area label only for ko", () => {
    const area = { label_ko: "홍대", label_en: "Hongdae" };
    expect(areaLabel(area, "ko")).toBe("홍대");
    expect(areaLabel(area, "ja")).toBe("Hongdae");
  });
});

function fakeSupabase({ hotel, userId }: { hotel: { id: string } | null; userId: string | null }) {
  const updates: { table: string; values: unknown; id: unknown }[] = [];
  const lookups: unknown[] = [];
  const client = {
    from(table: string) {
      return {
        select: () => ({
          eq: (_col: string, value: unknown) => {
            lookups.push(value);
            return { maybeSingle: async () => ({ data: hotel, error: null }) };
          },
        }),
        update: (values: unknown) => ({
          eq: async (_col: string, id: unknown) => {
            updates.push({ table, values, id });
            return { error: null };
          },
        }),
      };
    },
    auth: {
      getClaims: vi.fn(async () => ({ data: userId ? { claims: { sub: userId } } : null })),
    },
  };
  return { client: client as unknown as SupabaseClient<Database>, updates, lookups };
}

describe("applyHotelEntry", () => {
  it("does not query for malformed codes", async () => {
    const fake = fakeSupabase({ hotel: { id: HOTEL_ID }, userId: USER_ID });
    expect(await applyHotelEntry(fake.client, "<bad>")).toEqual({ kind: "invalid" });
    expect(await applyHotelEntry(fake.client, null)).toEqual({ kind: "invalid" });
    expect(fake.lookups).toEqual([]);
  });

  it("returns invalid for unknown codes", async () => {
    const fake = fakeSupabase({ hotel: null, userId: USER_ID });
    expect(await applyHotelEntry(fake.client, "nope")).toEqual({ kind: "invalid" });
    expect(fake.updates).toEqual([]);
  });

  it("signed out: sets the context without touching users", async () => {
    const fake = fakeSupabase({ hotel: { id: HOTEL_ID }, userId: null });
    expect(await applyHotelEntry(fake.client, "h-mono-hongdae")).toEqual({
      kind: "hotel",
      hotelId: HOTEL_ID,
      userUpdated: false,
    });
    expect(fake.updates).toEqual([]);
  });

  it("signed in: updates only current_hotel_id on the user's own row", async () => {
    const fake = fakeSupabase({ hotel: { id: HOTEL_ID }, userId: USER_ID });
    expect(await applyHotelEntry(fake.client, "h-mono-hongdae")).toMatchObject({ userUpdated: true });
    expect(fake.updates).toEqual([{ table: "users", values: { current_hotel_id: HOTEL_ID }, id: USER_ID }]);
  });
});
