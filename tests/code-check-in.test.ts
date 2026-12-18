import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({ limit: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ admin: true }) }));
vi.mock("@/lib/rate-limit", async (orig) => ({
  ...(await orig<typeof import("@/lib/rate-limit")>()),
  consumeRateLimit: m.limit,
}));

import { runCodeCheckIn } from "@/lib/check-in/code-flow";
import type { Db } from "@/lib/rpc/call";

const SLOT = "00000000-0000-4000-8000-00000000c001";
const USER = "00000000-0000-4000-a000-00000000000a";

function db(result: unknown, userId: string | null = USER) {
  const rpc = vi.fn(async () => ({ data: result, error: null }));
  const client = {
    rpc,
    auth: { getClaims: async () => ({ data: userId ? { claims: { sub: userId } } : null }) },
  } as unknown as Db;
  return { client, rpc };
}
const run = (fake: ReturnType<typeof db>, code = "012345") => runCodeCheckIn(fake.client, { slotId: SLOT, code, locale: "en" });
const failed = (key: string) => ({ kind: "failed", message: { kind: "message", key, values: {} } });

beforeEach(() => {
  m.limit.mockReset().mockResolvedValue({ allowed: true });
});

describe("runCodeCheckIn", () => {
  it("checks the rate limit for this user and table, then calls check_in_with_code", async () => {
    const fake = db({ ok: true, checked_in_count: 2 });
    expect(await run(fake)).toEqual({ kind: "checkedIn", already: false, checkedInCount: 2 });
    expect(m.limit).toHaveBeenCalledWith({ admin: true }, expect.objectContaining({ name: "checkin:code", max: 5, windowSeconds: 60 }), [
      USER,
      SLOT,
    ]);
    expect(fake.rpc).toHaveBeenCalledWith("check_in_with_code", { p_slot_id: SLOT, p_code: "012345" });
  });

  it("does not call the RPC once the limit is reached", async () => {
    m.limit.mockResolvedValue({ allowed: false, retryAfterSeconds: 30 });
    const fake = db({ ok: true, checked_in_count: 2 });
    expect(await run(fake)).toEqual(failed("RATE_LIMITED"));
    expect(fake.rpc).not.toHaveBeenCalled();
  });

  it("refuses when the rate limit store is down", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    m.limit.mockResolvedValue({ error: true });
    const fake = db({ ok: true, checked_in_count: 2 });
    expect(await run(fake)).toEqual(failed("DEFAULT"));
    expect(fake.rpc).not.toHaveBeenCalled();
  });

  it("needs a session", async () => {
    const fake = db(null, null);
    expect(await run(fake)).toEqual(failed("AUTH_REQUIRED"));
    expect(m.limit).not.toHaveBeenCalled();
  });

  it.each(["12345", "1234567", "12a456", ""])("rejects %j without counting an attempt", async (code) => {
    const fake = db(null);
    expect(await run(fake, code)).toEqual(failed("INVALID_CODE"));
    expect(m.limit).not.toHaveBeenCalled();
    expect(fake.rpc).not.toHaveBeenCalled();
  });

  it("treats ALREADY_CHECKED_IN as success", async () => {
    expect(await run(db({ ok: false, code: "ALREADY_CHECKED_IN" }))).toEqual({
      kind: "checkedIn",
      already: true,
      checkedInCount: null,
    });
  });

  it.each(["INVALID_CODE", "CHECKIN_METHOD_MISMATCH", "OUT_OF_WINDOW", "SLOT_NOT_CONFIRMED", "NOT_JOINED"])(
    "maps %s to its message",
    async (code) => {
      expect(await run(db({ ok: false, code }))).toEqual(failed(code));
    },
  );
});
