import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { LEGAL_VERSION } from "@/lib/legal/version";
import type { Db } from "@/lib/rpc/call";
import { runRequestFlow } from "@/lib/venue-request/flow";
import { loadRequestEntry } from "@/lib/venue-request/options";
import { requestErrors, toRequestArgs, requestInputSchema } from "@/lib/venue-request/schema";

const valid = {
  category: "dining_meal",
  placeName: "  Hanok Bapsang ",
  place: "12 Insadong-gil, Jongno-gu",
  start: "2026-12-24T10:00:00.000Z",
  partySize: 4,
  note: "",
};

describe("place request input (JT-701)", () => {
  it("blocks over-long input before the server, field by field", () => {
    expect(requestErrors(valid)).toEqual({});
    expect(
      requestErrors({
        ...valid,
        placeName: "x".repeat(121),
        place: "y".repeat(301),
        note: "z".repeat(501),
      }),
    ).toEqual({ placeName: "nameTooLong", place: "placeTooLong", note: "noteTooLong" });
    expect(requestErrors({ ...valid, placeName: "   ", start: "" })).toEqual({
      placeName: "nameRequired",
      start: "startRequired",
    });
    expect(requestErrors({ ...valid, partySize: 13 })).toEqual({ partySize: "partyRange" });
    expect(requestErrors({ ...valid, partySize: 1 })).toEqual({ partySize: "partyRange" });
  });

  it("allows a longer map link than an address", () => {
    const link = `https://maps.example.com/${"a".repeat(400)}`;
    expect(requestErrors({ ...valid, place: link })).toEqual({});
    expect(requestErrors({ ...valid, place: `https://maps.example.com/${"a".repeat(480)}` })).toEqual({
      place: "placeTooLong",
    });
  });

  it("sends a link as p_place_link and text as p_place_address", () => {
    const address = toRequestArgs(requestInputSchema.parse(valid));
    expect(address).toEqual({
      p_category: "dining_meal",
      p_place_name: "Hanok Bapsang",
      p_place_address: "12 Insadong-gil, Jongno-gu",
      p_place_link: "",
      p_desired_start: "2026-12-24T10:00:00.000Z",
      p_party_size: 4,
      p_note: undefined,
    });
    const link = toRequestArgs(requestInputSchema.parse({ ...valid, place: "https://naver.me/abc", note: " Window seats " }));
    expect(link.p_place_address).toBe("");
    expect(link.p_place_link).toBe("https://naver.me/abc");
    expect(link.p_note).toBe("Window seats");
  });
});

function rpcDb(result: unknown, error: unknown = null) {
  const rpc = vi.fn(async () => ({ data: result, error }));
  return { db: { rpc } as unknown as Db, rpc };
}

describe("runRequestFlow", () => {
  it("calls request_venue_slot once and returns the request id", async () => {
    const fake = rpcDb({ ok: true, request_id: "00000000-0000-4000-8000-00000000e001" });
    expect(await runRequestFlow(fake.db, valid, "en")).toEqual({
      kind: "sent",
      requestId: "00000000-0000-4000-8000-00000000e001",
    });
    expect(fake.rpc).toHaveBeenCalledTimes(1);
    expect(fake.rpc).toHaveBeenCalledWith("request_venue_slot", expect.objectContaining({ p_place_name: "Hanok Bapsang" }));
  });

  it("does not call the server for invalid input", async () => {
    const fake = rpcDb({ ok: true });
    expect(await runRequestFlow(fake.db, { ...valid, placeName: "x".repeat(121) }, "en")).toEqual({
      kind: "invalid",
      errors: { placeName: "nameTooLong" },
    });
    expect(await runRequestFlow(fake.db, { ...valid, category: "../x" }, "en")).toEqual({
      kind: "notAllowed",
      message: { key: "NON_PARTNER_NOT_ALLOWED", values: {} },
    });
    expect(fake.rpc).not.toHaveBeenCalled();
  });

  it("puts each server code where the screen shows it", async () => {
    const run = (result: unknown) => runRequestFlow(rpcDb(result).db, valid, "en");
    expect(await run({ ok: false, code: "REQUEST_TOO_SOON", min_lead_hours: 24 })).toEqual({
      kind: "failed",
      field: "start",
      message: { key: "REQUEST_TOO_SOON", values: { hours: 24 } },
    });
    expect(await run({ ok: false, code: "START_TOO_FAR", max_lead_hours: 72 })).toEqual({
      kind: "failed",
      field: "start",
      message: { key: "START_TOO_FAR", values: { days: 3 } },
    });
    expect(await run({ ok: false, code: "TOO_MANY_REQUESTS" })).toEqual({
      kind: "failed",
      field: "tooMany",
      message: { key: "TOO_MANY_REQUESTS", values: {} },
    });
    expect(await run({ ok: false, code: "INVALID_INPUT" })).toEqual({
      kind: "failed",
      field: "form",
      message: { key: "INVALID_INPUT", values: {} },
    });
    expect(await run({ ok: false, code: "NON_PARTNER_NOT_ALLOWED" })).toEqual({
      kind: "notAllowed",
      message: { key: "NON_PARTNER_NOT_ALLOWED", values: {} },
    });
    expect(await run({ ok: false, code: "HOST_VERIFICATION_REQUIRED" })).toEqual({ kind: "hostGate" });
    expect(await run({ ok: false, code: "AUTH_REQUIRED" })).toEqual({ kind: "signedOut" });
  });

  it("never shows database errors", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await runRequestFlow(rpcDb(null, { code: "XX000", message: "secret detail" }).db, valid, "en")).toEqual({
      kind: "failed",
      field: "form",
      message: { key: "DEFAULT", values: {} },
    });
    log.mockRestore();
  });
});

// loadRequestEntry: 테이블별 응답을 정해 두는 가짜 클라이언트
const USER = "00000000-0000-4000-a000-00000000000a";
type Rows = Record<string, { data: unknown; error?: null | { code: string }; count?: number }>;

const MEAL = {
  code: "dining_meal",
  label_ko: "한식 백반",
  label_en: "Korean Meal",
  group_code: "dining",
  default_min: 4,
  allowed_venue_types: ["restaurant"],
  allow_non_partner_venue: true,
  host_trust_required: true,
  rules: { max_lead_hours: 72 },
  non_partner_rules: { request_lead_hours: 24 },
  default_duration_min: 120,
};

function entryDb(rows: Rows, userId: string | null = USER) {
  const calls: { table: string; filters: [string, string, unknown][] }[] = [];
  const from = (table: string) => {
    const call = { table, filters: [] as [string, string, unknown][] };
    calls.push(call);
    const result = rows[table] ?? { data: [] };
    const builder: Record<string, unknown> = {};
    for (const op of ["select", "order"]) builder[op] = () => builder;
    for (const op of ["eq", "neq", "in"]) {
      builder[op] = (column: string, value: unknown) => {
        call.filters.push([op, column, value]);
        return builder;
      };
    }
    builder.maybeSingle = async () => ({ data: result.data, error: result.error ?? null });
    builder.then = (resolve: (v: unknown) => void) =>
      resolve({ data: result.data, error: result.error ?? null, count: result.count ?? null });
    return builder;
  };
  const db = {
    from,
    auth: { getClaims: async () => ({ data: userId ? { claims: { sub: userId } } : null }) },
  } as unknown as Db;
  return { db, calls };
}

const ready: Rows = {
  users: { data: { is_onboarded: true, is_suspended: false, legal_version: LEGAL_VERSION } },
  social_links: { data: null, count: 1 },
  identity_verifications: { data: null, count: 0 },
  activity_categories: { data: [MEAL] },
  venues: {
    data: [
      { id: "v3", name_ko: "다", name_en: "Cafe C", area_code: "jongno", areas: { label_ko: "종로", label_en: "Jongno" } },
      { id: "v1", name_ko: "가", name_en: "Alpha", area_code: "jongno", areas: { label_ko: "종로", label_en: "Jongno" } },
      { id: "v2", name_ko: "나", name_en: "Bravo", area_code: "jongno", areas: { label_ko: "종로", label_en: "Jongno" } },
      { id: "v4", name_ko: "라", name_en: "Delta", area_code: "jongno", areas: { label_ko: "종로", label_en: "Jongno" } },
    ],
  },
  hotels: { data: { area_code: "jongno" } },
  venue_walk_times: { data: [{ venue_id: "v4", walk_minutes: 3 }] },
};

describe("loadRequestEntry", () => {
  it("opens the form for a category that takes place requests, with 3 nearby partner places", async () => {
    const fake = entryDb(ready);
    const entry = await loadRequestEntry(fake.db, {
      categoryParam: "dining_meal",
      locale: "en",
      context: { kind: "hotel", hotelId: "00000000-0000-4000-8000-000000000301" },
    });
    expect(entry.kind).toBe("ready");
    if (entry.kind !== "ready") return;
    expect(entry.category).toMatchObject({ code: "dining_meal", label: "Korean Meal", group: "dining", defaultMin: 4 });
    expect(entry.category.time.requestLeadHours).toBe(24);
    expect(entry.alternatives.map((v) => v.name)).toEqual(["Delta", "Alpha", "Bravo"]);
    expect(entry.alternatives[0]?.walkMinutes).toBe(3);
    const venues = fake.calls.find((c) => c.table === "venues");
    expect(venues?.filters).toEqual([
      ["eq", "source", "partner"],
      ["in", "venue_type", ["restaurant"]],
      ["eq", "area_code", "jongno"],
    ]);
    // 비제휴 요청을 받는 활성 카테고리만 읽는다(카테고리 이름 분기 없음)
    expect(fake.calls.filter((c) => c.table === "activity_categories").at(-1)?.filters).toEqual([
      ["eq", "enabled", true],
      ["eq", "allow_non_partner_venue", true],
    ]);
  });

  it("refuses a category that doesn't take place requests (dining_drink), or an unknown one", async () => {
    for (const categoryParam of ["dining_drink", "nope", "../x"]) {
      expect(await loadRequestEntry(entryDb(ready).db, { categoryParam, locale: "en", context: null })).toEqual({
        kind: "notAllowed",
      });
    }
    const two = entryDb({ ...ready, activity_categories: { data: [MEAL, { ...MEAL, code: "tour_walk" }] } });
    expect(await loadRequestEntry(two.db, { categoryParam: null, locale: "en", context: null })).toEqual({
      kind: "notAllowed",
    });
  });

  it("uses the only allowed category when none is given", async () => {
    const entry = await loadRequestEntry(entryDb(ready).db, { categoryParam: null, locale: "ko", context: null });
    expect(entry.kind === "ready" && entry.category.label).toBe("한식 백반");
  });

  it("signed out, onboarding and the host gate", async () => {
    expect(await loadRequestEntry(entryDb(ready, null).db, { categoryParam: "dining_meal", locale: "en", context: null })).toEqual({
      kind: "signedOut",
    });
    const fresh = entryDb({ ...ready, users: { data: { is_onboarded: false } } });
    expect(await loadRequestEntry(fresh.db, { categoryParam: "dining_meal", locale: "en", context: null })).toEqual({
      kind: "onboarding",
    });
    const outdated = entryDb({ ...ready, users: { data: { is_onboarded: true, is_suspended: false, legal_version: "old" } } });
    expect(await loadRequestEntry(outdated.db, { categoryParam: "dining_meal", locale: "en", context: null })).toEqual({
      kind: "consent",
    });
    const untrusted = entryDb({ ...ready, social_links: { data: null, count: 0 } });
    expect(await loadRequestEntry(untrusted.db, { categoryParam: "dining_meal", locale: "en", context: null })).toEqual({
      kind: "gate",
    });
  });
});
