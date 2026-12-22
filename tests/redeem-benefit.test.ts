import { beforeEach, describe, expect, it, vi } from "vitest";

// JT-407: 혜택 사용 처리(직원 PIN → redeem_benefit). D-14: 참가자 화면에 직원이 PIN을 넣는다
vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({
  limit: vi.fn(),
  target: vi.fn(),
  hash: vi.fn(),
  adminRpc: vi.fn(),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc: m.adminRpc }) }));
vi.mock("@/lib/rate-limit", async (orig) => ({
  ...(await orig<typeof import("@/lib/rate-limit")>()),
  consumeRateLimit: m.limit,
}));
vi.mock("@/lib/check-in/load", () => ({ loadCheckInTarget: m.target }));
vi.mock("@/lib/qr/venue-secret", () => ({ loadStaffPinHash: m.hash }));

import { hashStaffPin } from "@/lib/admin/staff-pin";
import { runRedeemBenefit } from "@/lib/check-in/redeem";
import { RATE_LIMITS } from "@/lib/rate-limit";
import type { Db } from "@/lib/rpc/call";

const SLOT = "00000000-0000-4000-8000-00000000c001";
const USER = "00000000-0000-4000-a000-00000000000a";
const VENUE = "00000000-0000-4000-8000-000000000201";
const BENEFIT = "00000000-0000-4000-a000-0000000004b1";
const REDEMPTION = "00000000-0000-4000-a000-0000000004c1";
const PARTICIPANT = "00000000-0000-4000-a000-0000000004d1";
const PIN = "482915";
let HASH = "";

function userDb(redemption: { id: string; redeemed_at: string | null } | null, userId: string | null = USER) {
  const query = vi.fn();
  const chain = {
    select: () => chain,
    eq: (column: string, value: string) => {
      query(column, value);
      return chain;
    },
    maybeSingle: async () => ({ data: redemption, error: null }),
  };
  const client = {
    from: (table: string) => {
      query("from", table);
      return chain;
    },
    auth: { getClaims: async () => ({ data: userId ? { claims: { sub: userId } } : null }) },
  } as unknown as Db;
  return { client, query };
}

const run = (fake: ReturnType<typeof userDb>, pin = PIN) => runRedeemBenefit(fake.client, { slotId: SLOT, benefitId: BENEFIT, pin });
const failed = (reason: string) => ({ kind: "failed", reason });
const unused = { id: REDEMPTION, redeemed_at: null };

beforeEach(async () => {
  HASH ||= await hashStaffPin(PIN);
  m.limit.mockReset().mockResolvedValue({ allowed: true });
  m.target.mockReset().mockResolvedValue({ participantStatus: "checked_in", venueId: VENUE, participantId: PARTICIPANT });
  m.hash.mockReset().mockResolvedValue(HASH);
  m.adminRpc.mockReset().mockResolvedValue({ data: { ok: true }, error: null });
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("runRedeemBenefit", () => {
  it("checks my issued benefit, both rate limits and the PIN, then calls redeem_benefit", async () => {
    const fake = userDb(unused);
    expect(await run(fake)).toEqual({ kind: "redeemed" });
    expect(m.target).toHaveBeenCalledWith(fake.client, expect.objectContaining({ userId: USER, slotId: SLOT }));
    expect(fake.query.mock.calls).toEqual([
      ["from", "benefit_redemptions"],
      ["participant_id", PARTICIPANT],
      ["benefit_id", BENEFIT],
    ]);
    expect(m.limit).toHaveBeenNthCalledWith(1, expect.anything(), RATE_LIMITS.staffPin, [USER, VENUE]);
    expect(m.limit).toHaveBeenNthCalledWith(2, expect.anything(), RATE_LIMITS.staffPinVenue, [VENUE]);
    expect(m.hash).toHaveBeenCalledWith(VENUE);
    expect(m.adminRpc).toHaveBeenCalledWith("redeem_benefit", { p_redemption_id: REDEMPTION });
  });

  it("rejects a wrong PIN without redeeming and keeps the PIN out of the logs", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await run(userDb(unused), "482916")).toEqual(failed("WRONG_PIN"));
    expect(m.adminRpc).not.toHaveBeenCalled();
    expect(JSON.stringify(warn.mock.calls)).not.toContain("48291");
    expect(JSON.stringify(warn.mock.calls)).not.toContain(USER);
  });

  it("locks after the limit without checking the PIN", async () => {
    m.limit.mockResolvedValueOnce({ allowed: false, retryAfterSeconds: 120 });
    expect(await run(userDb(unused))).toEqual(failed("RATE_LIMITED"));
    expect(m.hash).not.toHaveBeenCalled();
    expect(m.adminRpc).not.toHaveBeenCalled();
  });

  it("also locks when the place-wide limit is reached", async () => {
    m.limit.mockResolvedValueOnce({ allowed: true }).mockResolvedValueOnce({ allowed: false, retryAfterSeconds: 300 });
    expect(await run(userDb(unused))).toEqual(failed("RATE_LIMITED"));
    expect(m.hash).not.toHaveBeenCalled();
  });

  it("refuses when the rate limit store is down", async () => {
    m.limit.mockResolvedValue({ error: true });
    expect(await run(userDb(unused))).toEqual(failed("DEFAULT"));
    expect(m.hash).not.toHaveBeenCalled();
  });

  it("tells staff when the place has no PIN yet", async () => {
    m.hash.mockResolvedValue(null);
    expect(await run(userDb(unused))).toEqual(failed("PIN_NOT_SET"));
    expect(m.adminRpc).not.toHaveBeenCalled();
  });

  it("does not count an attempt for a used or someone else's benefit", async () => {
    expect(await run(userDb({ id: REDEMPTION, redeemed_at: "2027-01-01T10:00:00Z" }))).toEqual(failed("ALREADY_REDEEMED_OR_INVALID"));
    expect(await run(userDb(null))).toEqual(failed("ALREADY_REDEEMED_OR_INVALID"));
    expect(m.limit).not.toHaveBeenCalled();
  });

  it("needs a checked-in participant at a place", async () => {
    m.target.mockResolvedValueOnce(null);
    expect(await run(userDb(unused))).toEqual(failed("ALREADY_REDEEMED_OR_INVALID"));
    m.target.mockResolvedValueOnce({ participantStatus: "joined", venueId: VENUE, participantId: PARTICIPANT });
    expect(await run(userDb(unused))).toEqual(failed("ALREADY_REDEEMED_OR_INVALID"));
    expect(m.limit).not.toHaveBeenCalled();
  });

  it("maps a concurrent redemption to already used", async () => {
    m.adminRpc.mockResolvedValue({ data: { ok: false, code: "ALREADY_REDEEMED_OR_INVALID" }, error: null });
    expect(await run(userDb(unused))).toEqual(failed("ALREADY_REDEEMED_OR_INVALID"));
  });

  it("needs a session", async () => {
    expect(await run(userDb(unused, null))).toEqual(failed("AUTH_REQUIRED"));
    expect(m.target).not.toHaveBeenCalled();
  });

  it.each(["12345", "1234567", "12a456", ""])("rejects %j without counting an attempt", async (pin) => {
    expect(await run(userDb(unused), pin)).toEqual(failed("PIN_FORMAT"));
    expect(m.limit).not.toHaveBeenCalled();
  });
});
