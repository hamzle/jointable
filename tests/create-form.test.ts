import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { DETAILS_SCHEMAS, detailsSchemaFor } from "@/lib/slot/create-details";
import { SEATS_MAX, defaultWho, seatCap, whoErrors, type WhoContext, type WhoInput } from "@/lib/slot/create-form";
import { parseTimeRules } from "@/lib/slot/create-time";
import type { CreateCategory, CreateVenue } from "@/lib/slot/create-venues";

const meal: CreateCategory = {
  code: "dining_meal",
  label: "Korean Meal",
  allowedVenueTypes: ["restaurant"],
  requiresPartnerVenue: true,
  allowNonPartnerVenue: true,
  group: "dining",
  defaultMin: 4,
  defaultMax: 6,
  time: parseTimeRules({ min_lead_hours: 3, max_lead_hours: 72 }, { min_lead_hours: 6 }, 90),
};
const place = (extra: Partial<CreateVenue> = {}): CreateVenue => ({
  id: "v",
  name: "v",
  venueType: "restaurant",
  source: "partner",
  standingApproval: false,
  maxPartySize: null,
  walkMinutes: null,
  areaLabel: null,
  ...extra,
});
const approval = (partyMax: number) => ({ requestId: "r", categoryCode: "dining_meal", venueId: "v", start: "", end: "", partyMax });

const ctx: WhoContext = { categoryCode: "dining_meal", seatCap: SEATS_MAX, canWomenOnly: true, canShareSocial: true };
const valid: WhoInput = { ...defaultWho(meal, SEATS_MAX, ["KO"]), title: "Bibimbap night" };

describe("details schema map", () => {
  it("has a schema for every category code in the migrations", () => {
    const dir = join(process.cwd(), "supabase/migrations");
    const sql = readdirSync(dir)
      .filter((f) => f.endsWith(".sql"))
      .map((f) => readFileSync(join(dir, f), "utf8"))
      .join("\n");
    const codes = new Set<string>();
    for (const block of sql.matchAll(/INSERT INTO activity_categories[\s\S]*?;/g))
      for (const row of block[0].matchAll(/^\s*\('([a-z_]+)'/gm)) codes.add(row[1]!);
    expect(codes.size).toBeGreaterThan(0);
    expect(Object.keys(DETAILS_SCHEMAS).sort()).toEqual([...codes].sort());
  });

  it("accepts empty details in Phase 1 and rejects unknown keys", () => {
    expect(detailsSchemaFor("dining_meal")!.safeParse({}).success).toBe(true);
    expect(detailsSchemaFor("dining_meal")!.safeParse({ pin: 1 }).success).toBe(false);
    expect(detailsSchemaFor("toString")).toBeNull();
  });

  it("blocks a category without a schema", () => {
    expect(whoErrors(valid, { ...ctx, categoryCode: "unknown" })).toEqual({ details: "details" });
  });
});

describe("whoErrors", () => {
  it("passes the defaults with a title", () => {
    expect(whoErrors(valid, ctx)).toEqual({});
    expect(valid).toMatchObject({ min: 4, max: 6, language: "KO", womenOnly: false, shareSocial: false });
  });

  it("stops min=5, max=4 at max", () => {
    expect(whoErrors({ ...valid, min: 5, max: 4 }, ctx)).toEqual({ max: "maxBelowMin" });
  });

  it("keeps seats within 2 to 12 and the place's cap", () => {
    expect(whoErrors({ ...valid, min: 1 }, ctx)).toEqual({ min: "seatsRange" });
    expect(whoErrors({ ...valid, max: 13 }, ctx)).toEqual({ max: "seatsRange" });
    expect(whoErrors({ ...valid, min: Number.NaN }, ctx).min).toBe("seatsRange");
    expect(whoErrors({ ...valid, max: 5 }, { ...ctx, seatCap: 4 })).toEqual({ max: "seatCap" });
  });

  it("refuses women only and sharing when the host can't use them", () => {
    expect(whoErrors({ ...valid, womenOnly: true }, { ...ctx, canWomenOnly: false })).toEqual({ womenOnly: "womenOnly" });
    expect(whoErrors({ ...valid, shareSocial: true }, { ...ctx, canShareSocial: false })).toEqual({
      shareSocial: "shareSocial",
    });
  });

  it("checks title, note and language", () => {
    expect(whoErrors({ ...valid, title: "   " }, ctx)).toEqual({ title: "titleRequired" });
    expect(whoErrors({ ...valid, title: "x".repeat(61) }, ctx)).toEqual({ title: "titleTooLong" });
    expect(whoErrors({ ...valid, note: "x".repeat(501) }, ctx)).toEqual({ note: "noteTooLong" });
    expect(whoErrors({ ...valid, language: "XX" }, ctx)).toEqual({ language: "language" });
  });
});

describe("seatCap and defaults", () => {
  it("caps by the approved request or the standing approval of a non-partner place", () => {
    expect(seatCap(meal, place(), [])).toBe(SEATS_MAX);
    expect(seatCap(meal, place({ source: "curated" }), [approval(4)])).toBe(4);
    expect(seatCap(meal, place({ source: "curated", standingApproval: true, maxPartySize: 5 }), [])).toBe(5);
    expect(seatCap(meal, place({ source: "curated", standingApproval: true, maxPartySize: 5 }), [approval(8)])).toBe(8);
  });

  it("fits the category defaults under the cap and falls back to the first language", () => {
    expect(defaultWho(meal, 3, ["XX"])).toMatchObject({ min: 3, max: 3, language: "EN" });
  });
});
