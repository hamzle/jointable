import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));

const SLOT = "00000000-0000-4000-8000-00000000c001";
const VENUE = "00000000-0000-4000-8000-000000000201";
const OTHER = "00000000-0000-4000-8000-000000000204";
const USER = "00000000-0000-4000-a000-00000000000a";

const m = vi.hoisted(() => ({
  userId: "00000000-0000-4000-a000-00000000000a" as string | null,
  slot: { data: null as { venue_id: string; checkin_method: string } | null, error: null as { code: string } | null },
  limit: vi.fn(),
  verify: vi.fn(),
  perform: vi.fn(),
  slotQuery: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getClaims: async () => ({ data: m.userId ? { claims: { sub: m.userId } } : null }) },
    from: (table: string) => ({
      select: () => ({
        eq: (column: string, value: string) => {
          m.slotQuery(table, column, value);
          return { maybeSingle: async () => m.slot };
        },
      }),
    }),
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ admin: true }) }));
vi.mock("@/lib/rate-limit", async (orig) => ({
  ...(await orig<typeof import("@/lib/rate-limit")>()),
  consumeRateLimit: m.limit,
}));
vi.mock("@/lib/qr", () => ({ verifyVenueQr: m.verify }));
vi.mock("@/lib/rpc/server", () => ({ performCheckIn: m.perform }));

import { runQrCheckIn } from "@/lib/check-in/qr-flow";
import { POST } from "@/app/api/slots/[id]/check-in/qr/route";

const run = () => runQrCheckIn({ slotId: SLOT, payload: "v1.payload" });

beforeEach(() => {
  vi.clearAllMocks();
  m.userId = USER;
  m.slot = { data: { venue_id: VENUE, checkin_method: "venue_qr" }, error: null };
  m.limit.mockResolvedValue({ allowed: true });
  m.verify.mockResolvedValue({ ok: true, venueId: VENUE });
  m.perform.mockResolvedValue({ ok: true, data: { checked_in_count: 3 } });
});

describe("runQrCheckIn", () => {
  it("checks in after rate limit, slot, method, signature and venue checks", async () => {
    expect(await run()).toEqual({ status: 200, body: { ok: true, already: false, checkedInCount: 3 } });
    expect(m.limit).toHaveBeenCalledWith({ admin: true }, expect.objectContaining({ max: 5, windowSeconds: 60 }), [USER, SLOT]);
    expect(m.slotQuery).toHaveBeenCalledWith("slots", "id", SLOT);
    expect(m.verify).toHaveBeenCalledWith("v1.payload");
    expect(m.perform).toHaveBeenCalledWith({ admin: true }, { p_user_id: USER, p_slot_id: SLOT });
  });

  it("needs a session and touches nothing else without one", async () => {
    m.userId = null;
    expect(await run()).toEqual({ status: 401, body: { ok: false, code: "AUTH_REQUIRED" } });
    expect(m.limit).not.toHaveBeenCalled();
  });

  it("stops at the rate limit before reading the QR", async () => {
    m.limit.mockResolvedValue({ allowed: false, retryAfterSeconds: 42 });
    expect(await run()).toEqual({ status: 429, body: { ok: false, code: "RATE_LIMITED", retryAfterSeconds: 42 } });
    expect(m.verify).not.toHaveBeenCalled();
    expect(m.perform).not.toHaveBeenCalled();
  });

  it("refuses when the rate limit store is down (fails closed)", async () => {
    m.limit.mockResolvedValue({ error: true });
    expect((await run()).body).toEqual({ ok: false, code: "DEFAULT" });
    expect(m.perform).not.toHaveBeenCalled();
  });

  it("sends host_code tables to the code flow without checking the QR", async () => {
    m.slot = { data: { venue_id: VENUE, checkin_method: "host_code" }, error: null };
    expect((await run()).body).toEqual({ ok: false, code: "USE_HOST_CODE" });
    expect(m.verify).not.toHaveBeenCalled();
    expect(m.perform).not.toHaveBeenCalled();
  });

  it("answers SLOT_NOT_FOUND for a slot the user can't see or a malformed id", async () => {
    m.slot = { data: null, error: null };
    expect((await run()).body).toEqual({ ok: false, code: "SLOT_NOT_FOUND" });
    expect((await runQrCheckIn({ slotId: "nope", payload: "x" })).body).toEqual({ ok: false, code: "SLOT_NOT_FOUND" });
    expect(m.perform).not.toHaveBeenCalled();
  });

  it("rejects a bad signature", async () => {
    m.verify.mockResolvedValue({ ok: false });
    expect((await run()).body).toEqual({ ok: false, code: "INVALID_QR" });
    expect(m.perform).not.toHaveBeenCalled();
  });

  it("rejects a valid QR from another venue", async () => {
    m.verify.mockResolvedValue({ ok: true, venueId: OTHER });
    expect((await run()).body).toEqual({ ok: false, code: "VENUE_MISMATCH" });
    expect(m.perform).not.toHaveBeenCalled();
  });

  it("treats ALREADY_CHECKED_IN as success", async () => {
    m.perform.mockResolvedValue({ ok: false, kind: "business", code: "ALREADY_CHECKED_IN", details: {} });
    expect(await run()).toEqual({ status: 200, body: { ok: true, already: true, checkedInCount: null } });
  });

  it("passes perform_check_in business codes through and hides system errors", async () => {
    m.perform.mockResolvedValue({ ok: false, kind: "business", code: "OUT_OF_WINDOW", details: {} });
    expect((await run()).body).toEqual({ ok: false, code: "OUT_OF_WINDOW" });
    m.perform.mockResolvedValue({ ok: false, kind: "system" });
    expect(await run()).toEqual({ status: 500, body: { ok: false, code: "DEFAULT" } });
  });

  it("hides a secret lookup failure", async () => {
    m.verify.mockRejectedValue(new Error("db"));
    expect(await run()).toEqual({ status: 500, body: { ok: false, code: "DEFAULT" } });
  });
});

describe("POST /api/slots/[id]/check-in/qr", () => {
  const ctx = { params: Promise.resolve({ id: SLOT }) };
  const request = (body: unknown, headers: Record<string, string> = {}) =>
    new NextRequest(`http://localhost:3000/api/slots/${SLOT}/check-in/qr`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });

  it("runs the flow and returns its body without caching", async () => {
    const response = await POST(request({ payload: "v1.payload" }), ctx);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ ok: true, already: false, checkedInCount: 3 });
  });

  it("refuses another origin", async () => {
    const response = await POST(request({ payload: "x" }, { origin: "https://evil.example" }), ctx);
    expect(response.status).toBe(403);
    expect(m.limit).not.toHaveBeenCalled();
  });

  it("accepts the same origin", async () => {
    expect((await POST(request({ payload: "x" }, { origin: "http://localhost:3000" }), ctx)).status).toBe(200);
  });

  it("needs a JSON body with a payload", async () => {
    const form = new NextRequest(`http://localhost:3000/api/slots/${SLOT}/check-in/qr`, { method: "POST", body: "payload=x" });
    expect((await POST(form, ctx)).status).toBe(415);
    for (const body of ["not json", {}, { payload: "" }, { payload: "x".repeat(513) }, { payload: "x", extra: 1 }]) {
      const response = await POST(request(body), ctx);
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ ok: false, code: "INVALID_QR" });
    }
    expect(m.limit).not.toHaveBeenCalled();
  });

  it("sets Retry-After when rate limited", async () => {
    m.limit.mockResolvedValue({ allowed: false, retryAfterSeconds: 42 });
    const response = await POST(request({ payload: "x" }), ctx);
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("42");
  });
});
