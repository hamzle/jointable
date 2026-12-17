import { describe, expect, it, vi } from "vitest";
import { authErrorKey } from "@/lib/auth/errors";
import { resumeIntent } from "@/lib/auth/resume";
import type { Db } from "@/lib/rpc/call";
import { serializeIntent } from "@/lib/intent";

const USER_ID = "00000000-0000-4000-a000-00000000000a";
const SLOT_ID = "00000000-0000-4000-c000-000000000001";

describe("authErrorKey", () => {
  it("maps Supabase Auth errors without exposing server text", () => {
    expect(authErrorKey({ status: 429, code: "over_request_rate_limit" })).toBe("rateLimited");
    expect(authErrorKey({ status: 429 })).toBe("rateLimited");
    expect(authErrorKey({ code: "over_email_send_rate_limit" })).toBe("rateLimited");
    expect(authErrorKey({ status: 403, code: "otp_expired" })).toBe("invalidCode");
    expect(authErrorKey({ status: 400, code: "email_address_invalid" })).toBe("invalidEmail");
    expect(authErrorKey({ status: 500, code: "unexpected_failure" })).toBe("generic");
    expect(authErrorKey(null)).toBe("generic");
  });
});

function fakeDb({
  userId = USER_ID as string | null,
  onboarded = true,
  rpcResult = { ok: true, slot_id: SLOT_ID, swapped: false } as unknown,
} = {}) {
  const rpc = vi.fn(async () => ({ data: rpcResult, error: null }));
  const db = {
    auth: { getClaims: async () => ({ data: userId ? { claims: { sub: userId } } : null }) },
    rpc,
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () =>
            table === "users"
              ? { data: { is_onboarded: onboarded }, error: null }
              : { data: { activity_categories: { group_code: "dining" } }, error: null },
        }),
      }),
    }),
  };
  return { db: db as unknown as Db, rpc };
}

const join = serializeIntent({ kind: "join", slotId: SLOT_ID });

describe("resumeIntent", () => {
  it("does nothing without an intent", async () => {
    const consume = vi.fn();
    const { db, rpc } = fakeDb();
    expect(await resumeIntent(db, undefined, "en", consume)).toEqual({ kind: "none" });
    expect(consume).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("drops a tampered intent without calling anything", async () => {
    const consume = vi.fn();
    const { db, rpc } = fakeDb();
    const tampered = encodeURIComponent(JSON.stringify({ kind: "join", slotId: "x' OR 1=1" }));
    expect(await resumeIntent(db, tampered, "en", consume)).toEqual({ kind: "none" });
    expect(consume).toHaveBeenCalledTimes(1);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("keeps the intent for users who still need onboarding", async () => {
    const consume = vi.fn();
    const { db, rpc } = fakeDb({ onboarded: false });
    expect(await resumeIntent(db, join, "en", consume)).toEqual({ kind: "onboarding" });
    expect(consume).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("keeps the intent when the session is missing", async () => {
    const consume = vi.fn();
    const { db } = fakeDb({ userId: null });
    expect(await resumeIntent(db, join, "en", consume)).toEqual({ kind: "signedOut" });
    expect(consume).not.toHaveBeenCalled();
  });

  it("consumes before calling join_slot once, with social sharing off", async () => {
    const order: string[] = [];
    const consume = vi.fn(() => void order.push("consume"));
    const { db, rpc } = fakeDb();
    rpc.mockImplementation(async () => {
      order.push("rpc");
      return { data: { ok: true, slot_id: SLOT_ID, swapped: false }, error: null };
    });
    expect(await resumeIntent(db, join, "en", consume)).toEqual({ kind: "joined", slotId: SLOT_ID, group: "dining" });
    expect(order).toEqual(["consume", "rpc"]);
    expect(rpc).toHaveBeenCalledWith("join_slot", { p_slot_id: SLOT_ID, p_swap: false, p_share_social: false });
  });

  it("returns the error message for business failures (no retry)", async () => {
    const consume = vi.fn();
    const { db, rpc } = fakeDb({ rpcResult: { ok: false, code: "SLOT_FULL" } });
    expect(await resumeIntent(db, join, "en", consume)).toEqual({
      kind: "joinFailed",
      message: { kind: "message", key: "SLOT_FULL", values: {} },
    });
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(consume).toHaveBeenCalledTimes(1);
  });

  it("maps navigate and create intents to routes", async () => {
    const { db } = fakeDb();
    expect(await resumeIntent(db, serializeIntent({ kind: "navigate", to: "/me" }), "en", vi.fn())).toEqual({
      kind: "navigate",
      to: "/me",
    });
    expect(await resumeIntent(db, serializeIntent({ kind: "create" }), "en", vi.fn())).toEqual({
      kind: "navigate",
      to: "/slots/new",
    });
  });
});
