import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const db = vi.hoisted(() => ({
  result: { data: null as { qr_secret: string } | null, error: null as { message: string } | null },
  eq: vi.fn(),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => ({
      select: (columns: string) => ({
        eq: (column: string, value: string) => {
          db.eq(table, columns, column, value);
          return { maybeSingle: async () => db.result };
        },
      }),
    }),
  }),
}));

import { parseVenuePayload, signVenuePayload, verifyVenuePayload } from "@/lib/qr/payload";
import { VenueSecretError, verifyVenueQr } from "@/lib/qr/venue-secret";

const VENUE_A = "11111111-1111-4111-8111-111111111111";
const VENUE_B = "22222222-2222-4222-8222-222222222222";
const SECRET_A = "a".repeat(64);
const SECRET_B = "b".repeat(64);
const secrets: Record<string, string> = { [VENUE_A]: SECRET_A, [VENUE_B]: SECRET_B };
const lookup = async (id: string) => secrets[id] ?? null;

/** i번째 글자를 다른 base64url 글자로 바꾼다. */
function tamper(payload: string, index: number): string {
  const ch = payload[index];
  const replacement = ch === "A" ? "B" : "A";
  return payload.slice(0, index) + replacement + payload.slice(index + 1);
}

describe("signVenuePayload", () => {
  it("produces v1.<venue_id>.<43-char base64url signature>", () => {
    const payload = signVenuePayload(VENUE_A, SECRET_A);
    expect(payload).toMatch(/^v1\.11111111-1111-4111-8111-111111111111\.[A-Za-z0-9_-]{43}$/);
    expect(signVenuePayload(VENUE_A, SECRET_A)).toBe(payload);
  });

  it("normalises an upper-case venue id", () => {
    expect(signVenuePayload(VENUE_A.toUpperCase(), SECRET_A)).toBe(signVenuePayload(VENUE_A, SECRET_A));
  });

  it("rejects a non-UUID venue id or an empty secret", () => {
    expect(() => signVenuePayload("venue-1", SECRET_A)).toThrow();
    expect(() => signVenuePayload(VENUE_A, "")).toThrow();
  });
});

describe("verifyVenuePayload", () => {
  it("returns the venue id for a correct payload", async () => {
    const payload = signVenuePayload(VENUE_A, SECRET_A);
    expect(await verifyVenuePayload(payload, lookup)).toEqual({ ok: true, venueId: VENUE_A });
  });

  it("accepts surrounding whitespace from a scanner", async () => {
    const payload = signVenuePayload(VENUE_A, SECRET_A);
    expect(await verifyVenuePayload(` ${payload}\n`, lookup)).toEqual({ ok: true, venueId: VENUE_A });
  });

  it("fails when any single signature character is changed (including the last one)", async () => {
    const payload = signVenuePayload(VENUE_A, SECRET_A);
    const start = payload.lastIndexOf(".") + 1;
    for (let i = start; i < payload.length; i += 1) {
      expect(await verifyVenuePayload(tamper(payload, i), lookup)).toEqual({ ok: false });
    }
  });

  it("fails when the signature was made with another venue's key", async () => {
    const forged = signVenuePayload(VENUE_A, SECRET_B);
    expect(await verifyVenuePayload(forged, lookup)).toEqual({ ok: false });
  });

  it("fails when another venue's signature is moved onto this venue id", async () => {
    const signatureOfB = signVenuePayload(VENUE_B, SECRET_B).split(".")[2];
    expect(await verifyVenuePayload(`v1.${VENUE_A}.${signatureOfB}`, lookup)).toEqual({ ok: false });
  });

  it("fails for an unknown venue without a secret", async () => {
    const unknown = "33333333-3333-4333-8333-333333333333";
    expect(await verifyVenuePayload(signVenuePayload(unknown, SECRET_A), lookup)).toEqual({ ok: false });
  });

  it.each([
    "",
    "v1",
    `v1.${VENUE_A}`,
    `v2.${VENUE_A}.${"A".repeat(43)}`,
    `v1.not-a-uuid.${"A".repeat(43)}`,
    `v1.${VENUE_A}.${"A".repeat(42)}`,
    `v1.${VENUE_A}.${"A".repeat(42)}=`,
    `v1.${VENUE_A}.${"A".repeat(43)}.extra`,
    "x".repeat(10_000),
  ])("rejects a malformed payload without looking up a secret (%#)", async (payload) => {
    const spy = vi.fn(lookup);
    expect(await verifyVenuePayload(payload, spy)).toEqual({ ok: false });
    expect(spy).not.toHaveBeenCalled();
  });

  it("parses but does not verify", () => {
    expect(parseVenuePayload(signVenuePayload(VENUE_A, SECRET_B))).toMatchObject({ venueId: VENUE_A });
  });
});

describe("verifyVenueQr (venue_secrets via service role)", () => {
  beforeEach(() => {
    db.eq.mockReset();
    db.result = { data: null, error: null };
  });

  it("reads qr_secret for the payload's venue and returns the venue id", async () => {
    db.result = { data: { qr_secret: SECRET_A }, error: null };
    expect(await verifyVenueQr(signVenuePayload(VENUE_A, SECRET_A))).toEqual({ ok: true, venueId: VENUE_A });
    expect(db.eq).toHaveBeenCalledWith("venue_secrets", "qr_secret", "venue_id", VENUE_A);
  });

  it("fails when the venue has no secret row", async () => {
    expect(await verifyVenueQr(signVenuePayload(VENUE_A, SECRET_A))).toEqual({ ok: false });
  });

  it("throws a generic error without the database message on a query error", async () => {
    db.result = { data: null, error: { message: "relation venue_secrets secret detail" } };
    const promise = verifyVenueQr(signVenuePayload(VENUE_A, SECRET_A));
    await expect(promise).rejects.toBeInstanceOf(VenueSecretError);
    await expect(promise).rejects.not.toThrow(/secret detail/);
  });
});
