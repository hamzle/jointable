import { describe, expect, it, vi } from "vitest";

import type { Db } from "@/lib/rpc/call";
import { runCreateFlow } from "@/lib/slot/create";
import type { CreateInput } from "@/lib/slot/create-form";
import { createInputSchema } from "@/lib/slot/create-form";

vi.mock("server-only", () => ({}));

const VENUE = "00000000-0000-4000-8000-000000000201";
const input: CreateInput = {
  category: "dining_meal",
  venueId: VENUE,
  place: null,
  start: "2026-12-19T10:00:00.000Z",
  min: 4,
  max: 6,
  womenOnly: false,
  similarAge: true,
  language: "EN",
  title: "Bibimbap night",
  note: "",
  details: {},
};

function db(result: unknown, error: unknown = null) {
  const rpc = vi.fn(async () => ({ data: result, error }));
  return { db: { rpc } as unknown as Db, rpc };
}
const run = (result: unknown, error: unknown = null) => runCreateFlow(db(result, error).db, { input, locale: "en" });

describe("runCreateFlow", () => {
  it("calls create_slot once with the inputs, defaults left to the category", async () => {
    const fake = db({ ok: true, slot_id: "00000000-0000-4000-8000-00000000c001" });
    expect(await runCreateFlow(fake.db, { input, locale: "en" })).toEqual({
      kind: "created",
      slotId: "00000000-0000-4000-8000-00000000c001",
    });
    expect(fake.rpc).toHaveBeenCalledTimes(1);
    expect(fake.rpc).toHaveBeenCalledWith("create_slot", {
      p_category: "dining_meal",
      p_venue_id: VENUE,
      p_title: "Bibimbap night",
      p_description: null,
      p_start: "2026-12-19T10:00:00.000Z",
      p_duration_min: null,
      p_min: 4,
      p_max: 6,
      p_women_only: false,
      p_similar_age: true,
      p_main_language: "EN",
      p_details: {},
      p_share_social: true,
    });
  });

  it("sends time errors back to step 3 with their values", async () => {
    expect(await run({ ok: false, code: "START_TOO_SOON", min_lead_hours: 3 })).toEqual({
      kind: "failed",
      step: 3,
      field: "start",
      message: { kind: "message", key: "START_TOO_SOON", values: { hours: 3 } },
    });
    for (const [code, extra] of [
      ["START_TOO_FAR", { max_lead_hours: 72 }],
      ["END_TOO_LATE", { latest_end_local: "17:30" }],
      ["VENUE_BUSY", {}],
    ] as const)
      expect(await run({ ok: false, code, ...extra })).toMatchObject({ kind: "failed", step: 3, field: "start" });
    expect(await run({ ok: false, code: "TIME_CONFLICT", conflict_slot_id: VENUE })).toEqual({
      kind: "failed",
      step: 3,
      field: "start",
      message: { kind: "create", key: "timeConflict" },
    });
  });

  it("splits APPROVAL_OUT_OF_RANGE into the time window or the party size", async () => {
    expect(
      await run({
        ok: false,
        code: "APPROVAL_OUT_OF_RANGE",
        approved_start: "2026-12-19T09:00:00Z",
        approved_end: "2026-12-19T12:00:00Z",
        party_max: 4,
      }),
    ).toMatchObject({ step: 3, field: "start" });
    expect(await run({ ok: false, code: "APPROVAL_OUT_OF_RANGE", party_max: 4 })).toMatchObject({ step: 4, field: "max" });
  });

  it("routes the other codes to their step", async () => {
    expect(await run({ ok: false, code: "WOMEN_ONLY_HOST_REQUIRED" })).toMatchObject({ step: 4, field: "womenOnly" });
    expect(await run({ ok: false, code: "VENUE_INVALID" })).toMatchObject({ step: 2, field: "venue" });
    expect(await run({ ok: false, code: "VENUE_NOT_PARTNER" })).toMatchObject({ step: 2, field: "venue" });
    expect(await run({ ok: false, code: "CATEGORY_DISABLED" })).toMatchObject({ step: 1, field: "category" });
    expect(await run({ ok: false, code: "AUTH_REQUIRED" })).toEqual({ kind: "signedOut" });
    expect(await run({ ok: false, code: "HOST_VERIFICATION_REQUIRED" })).toEqual({ kind: "hostGate" });
    expect(await run({ ok: false, code: "VENUE_APPROVAL_REQUIRED" })).toEqual({ kind: "requestPlace" });
    expect(await run({ ok: false, code: "TERMS_UPDATED" })).toEqual({ kind: "consent" });
    expect(await run({ ok: false, code: "ADULT_REQUIRED" })).toEqual({
      kind: "failed",
      step: 5,
      field: "form",
      message: { kind: "message", key: "ADULT_REQUIRED", values: {} },
    });
  });

  it("never shows a DB error", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await run(null, { code: "23514", message: "violates check constraint on Alice" })).toEqual({
      kind: "failed",
      step: 5,
      field: "form",
      message: { kind: "message", key: "DEFAULT", values: {} },
    });
    expect(JSON.stringify(spy.mock.calls)).not.toContain("Alice");
    spy.mockRestore();
  });
});

describe("createInputSchema", () => {
  it("rejects shapes that would raise DB exceptions", () => {
    expect(createInputSchema.safeParse(input).success).toBe(true);
    expect(createInputSchema.safeParse({ ...input, min: 5, max: 4 }).success).toBe(false);
    expect(createInputSchema.safeParse({ ...input, max: 13 }).success).toBe(false);
    expect(createInputSchema.safeParse({ ...input, title: " " }).success).toBe(false);
    expect(createInputSchema.safeParse({ ...input, details: { x: 1 } }).success).toBe(false);
    expect(createInputSchema.safeParse({ ...input, category: "unknown" }).success).toBe(false);
  });

  it("calls create_free_venue_slot for a place entered by the host and sends its errors to step 2 (JT-313)", async () => {
    const place = { name: "Home Kitchen", address: "Seoul Mapo-gu 9", areaCode: "hongdae" };
    const fake = db({ ok: true, slot_id: "00000000-0000-4000-8000-00000000c002" });
    expect(await runCreateFlow(fake.db, { input: { ...input, venueId: null, place }, locale: "en" })).toEqual({
      kind: "created",
      slotId: "00000000-0000-4000-8000-00000000c002",
    });
    expect(fake.rpc).toHaveBeenCalledWith(
      "create_free_venue_slot",
      expect.objectContaining({ p_place_name: "Home Kitchen", p_place_address: "Seoul Mapo-gu 9", p_area_code: "hongdae" }),
    );
    expect((fake.rpc.mock.calls[0] as unknown[])[1]).not.toHaveProperty("p_venue_id");

    for (const code of ["FREE_VENUE_NOT_ALLOWED", "INVALID_INPUT"]) {
      const failed = db({ ok: false, code });
      const result = await runCreateFlow(failed.db, { input: { ...input, venueId: null, place }, locale: "en" });
      expect(result).toMatchObject({ kind: "failed", step: 2, field: "venue" });
    }
  });

  it("accepts exactly one of a listed place or an entered place", () => {
    const place = { name: "Home Kitchen", address: "Seoul Mapo-gu 9", areaCode: "hongdae" };
    expect(createInputSchema.safeParse({ ...input, venueId: null, place }).success).toBe(true);
    expect(createInputSchema.safeParse({ ...input, place }).success).toBe(false);
    expect(createInputSchema.safeParse({ ...input, venueId: null }).success).toBe(false);
    expect(createInputSchema.safeParse({ ...input, venueId: null, place: { ...place, name: " " } }).success).toBe(false);
  });
});
