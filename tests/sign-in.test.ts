import { describe, expect, it, vi } from "vitest";
import { authErrorKey } from "@/lib/auth/errors";
import { resumeIntent } from "@/lib/auth/resume";
import type { Db } from "@/lib/rpc/call";
import { serializeIntent } from "@/lib/intent";
import { LEGAL_VERSION } from "@/lib/legal/version";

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
  legalVersion = LEGAL_VERSION as string | null,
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
              ? { data: { is_onboarded: onboarded, is_suspended: false, legal_version: legalVersion }, error: null }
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

  it("keeps the intent and asks for consent when the Terms changed", async () => {
    const consume = vi.fn();
    for (const legalVersion of ["2025-01", null]) {
      const { db } = fakeDb({ legalVersion });
      expect(await resumeIntent(db, join, "en", consume)).toEqual({ kind: "consent" });
    }
    expect(consume).not.toHaveBeenCalled();
  });

  it("keeps the intent when the session is missing", async () => {
    const consume = vi.fn();
    const { db } = fakeDb({ userId: null });
    expect(await resumeIntent(db, join, "en", consume)).toEqual({ kind: "signedOut" });
    expect(consume).not.toHaveBeenCalled();
  });

  it("consumes the join intent and hands it to the client join flow without calling join_slot", async () => {
    const consume = vi.fn();
    const { db, rpc } = fakeDb();
    expect(await resumeIntent(db, join, "en", consume)).toEqual({ kind: "join", slotId: SLOT_ID });
    expect(consume).toHaveBeenCalledTimes(1);
    // 참여는 공통 클라이언트 흐름(첫 참여 안전 시트 → join_slot)이 맡는다(JT-208)
    expect(rpc).not.toHaveBeenCalled();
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
