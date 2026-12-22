import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// JT-806(D-12): SNS 수동 인증 처리 Action(권한 → 입력 검증 → RPC → 감사 기록)과 처리 목표 시간(제출 후 24시간)
const state = vi.hoisted(() => ({
  claims: null as Record<string, unknown> | null,
  operator: true,
  rpc: vi.fn(),
  response: { data: { ok: true } as unknown, error: null as unknown },
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getClaims: async () => ({ data: state.claims ? { claims: state.claims } : null, error: null }) },
    rpc: async () => ({ data: state.operator, error: null }),
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: async (name: string, args: unknown) => {
      state.rpc(name, args);
      return name === "log_admin_action" ? { data: { ok: true, id: 1 }, error: null } : state.response;
    },
  }),
}));

import {
  isVerificationOverdue,
  resolveVerification,
  VERIFICATION_TARGET_HOURS,
  verificationQueueFilter,
  verificationStatus,
} from "@/lib/admin/social-verifications";

const OPERATOR = "00000000-0000-4000-a000-0000000009a1";
const REQUEST = "00000000-0000-4000-a000-0000000009c1";

beforeEach(() => {
  state.claims = { sub: OPERATOR, aal: "aal2" };
  state.operator = true;
  state.response = { data: { ok: true }, error: null };
  state.rpc.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("status and D-12 target time", () => {
  const submitted = "2026-12-22T00:00:00.000Z";
  const expires = "2026-12-28T00:00:00.000Z";

  it("treats an open code past its expiry as expired", () => {
    const now = new Date("2026-12-28T00:00:01.000Z");
    expect(verificationStatus("pending", expires, now)).toBe("expired");
    expect(verificationStatus("issued", expires, now)).toBe("expired");
    expect(verificationStatus("approved", expires, now)).toBe("approved");
    expect(verificationStatus("pending", expires, new Date(submitted))).toBe("pending");
  });

  it(`flags waiting requests more than ${VERIFICATION_TARGET_HOURS} hours after they were sent`, () => {
    expect(VERIFICATION_TARGET_HOURS).toBe(24);
    expect(isVerificationOverdue("pending", submitted, new Date("2026-12-22T23:59:00.000Z"))).toBe(false);
    expect(isVerificationOverdue("pending", submitted, new Date("2026-12-23T00:01:00.000Z"))).toBe(true);
    for (const status of ["approved", "rejected", "cancelled", "expired", "issued"] as const) {
      expect(isVerificationOverdue(status, submitted, new Date("2026-12-25T00:00:00.000Z"))).toBe(false);
    }
  });

  it("falls back to the pending view for unknown filters", () => {
    expect(verificationQueueFilter.parse({ status: "bogus" })).toEqual({ status: "pending" });
    expect(verificationQueueFilter.parse({ status: "rejected" })).toEqual({ status: "rejected" });
  });
});

describe("resolveVerification", () => {
  it("approves only after the operator confirms, and audits without the handle or code", async () => {
    expect(await resolveVerification({ requestId: REQUEST, decision: "approve", confirmed: true })).toEqual({ ok: true, data: {} });
    expect(state.rpc).toHaveBeenNthCalledWith(1, "admin_resolve_social_verification", {
      p_request_id: REQUEST,
      p_operator: OPERATOR,
      p_decision: "approve",
    });
    expect(state.rpc).toHaveBeenNthCalledWith(
      2,
      "log_admin_action",
      expect.objectContaining({ p_action: "social_verification.approve", p_target_type: "social_verification", p_target_id: REQUEST, p_detail: {}, p_result: "ok" }),
    );
  });

  it("refuses an approval that isn't confirmed", async () => {
    expect(await resolveVerification({ requestId: REQUEST, decision: "approve", confirmed: false })).toEqual({ ok: false, code: "INVALID_INPUT" });
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("sends the reason code and audits it", async () => {
    expect(await resolveVerification({ requestId: REQUEST, decision: "reject", reason: "private_account" })).toEqual({ ok: true, data: {} });
    expect(state.rpc).toHaveBeenNthCalledWith(1, "admin_resolve_social_verification", {
      p_request_id: REQUEST,
      p_operator: OPERATOR,
      p_decision: "reject",
      p_reject_reason: "private_account",
    });
    expect(state.rpc).toHaveBeenNthCalledWith(2, "log_admin_action", expect.objectContaining({ p_action: "social_verification.reject", p_detail: { reason: "private_account" } }));
  });

  it("refuses unknown reasons and bad ids", async () => {
    expect(await resolveVerification({ requestId: REQUEST, decision: "reject", reason: "spam" })).toEqual({ ok: false, code: "INVALID_INPUT" });
    expect(await resolveVerification({ requestId: "nope", decision: "approve", confirmed: true })).toEqual({ ok: false, code: "INVALID_INPUT" });
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("passes database codes through and hides system errors", async () => {
    state.response = { data: { ok: false, code: "REQUEST_NOT_OPEN" }, error: null };
    expect(await resolveVerification({ requestId: REQUEST, decision: "approve", confirmed: true })).toEqual({ ok: false, code: "REQUEST_NOT_OPEN" });
    state.response = { data: { ok: false, code: "LINK_CHANGED" }, error: null };
    expect(await resolveVerification({ requestId: REQUEST, decision: "approve", confirmed: true })).toEqual({ ok: false, code: "LINK_CHANGED" });
    state.response = { data: null, error: { code: "XX000", message: "boom" } };
    expect(await resolveVerification({ requestId: REQUEST, decision: "approve", confirmed: true })).toEqual({ ok: false, code: "SYSTEM" });
  });

  it("refuses people who are not operators before calling the database", async () => {
    state.operator = false;
    expect(await resolveVerification({ requestId: REQUEST, decision: "approve", confirmed: true })).toEqual({ ok: false, code: "FORBIDDEN" });
    expect(state.rpc).not.toHaveBeenCalledWith("admin_resolve_social_verification", expect.anything());
  });
});
