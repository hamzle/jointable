import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import type { Db } from "@/lib/rpc/call";
import { consumeRateLimit, RATE_LIMITS } from "@/lib/rate-limit";

function admin(data: unknown, error: unknown = null) {
  const rpc = vi.fn(async () => ({ data, error }));
  return { db: { rpc } as unknown as Db, rpc };
}

describe("consumeRateLimit", () => {
  it("calls hit_rate_limit with a key built from the rule name and ids only", async () => {
    const fake = admin({ ok: true, allowed: true, retry_after_seconds: 0 });
    expect(await consumeRateLimit(fake.db, RATE_LIMITS.qrCheckIn, ["u1", "s1"])).toEqual({ allowed: true });
    expect(fake.rpc).toHaveBeenCalledWith("hit_rate_limit", { p_key: "checkin:qr:u1:s1", p_max: 5, p_window_seconds: 60 });
  });

  it("returns the wait time when refused", async () => {
    const fake = admin({ ok: true, allowed: false, retry_after_seconds: 17 });
    expect(await consumeRateLimit(fake.db, RATE_LIMITS.qrCheckIn, ["u1", "s1"])).toEqual({
      allowed: false,
      retryAfterSeconds: 17,
    });
  });

  it("reports an error when the store fails or answers oddly", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await consumeRateLimit(admin(null, { code: "42501" }).db, RATE_LIMITS.qrCheckIn, ["u"])).toEqual({ error: true });
    expect(await consumeRateLimit(admin({ ok: true }).db, RATE_LIMITS.qrCheckIn, ["u"])).toEqual({ error: true });
    expect(await consumeRateLimit(admin({ ok: false, code: "INVALID_INPUT" }).db, RATE_LIMITS.qrCheckIn, ["u"])).toEqual({
      error: true,
    });
  });
});
