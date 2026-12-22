import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// JT-803: 사용자 정지·해제 Action(권한 → RPC → 감사 기록)과 주소 매개변수
const state = vi.hoisted(() => ({
  claims: null as Record<string, unknown> | null,
  operator: true,
  rpc: vi.fn(),
  response: { data: { ok: true, suspended: true, left_tables: 2, cancelled_tables: 1 } as unknown, error: null as unknown },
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

import { reportParam, setUserSuspension } from "@/lib/admin/users";

const OPERATOR = "00000000-0000-4000-a000-0000000005b7";
const USER = "00000000-0000-4000-a000-0000000005b1";
const REPORT = "00000000-0000-4000-a000-0000000005e1";

beforeEach(() => {
  state.claims = { sub: OPERATOR, aal: "aal2" };
  state.operator = true;
  state.response = { data: { ok: true, suspended: true, left_tables: 2, cancelled_tables: 1 }, error: null };
  state.rpc.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("reportParam", () => {
  it("keeps only a UUID", () => {
    expect(reportParam.parse(REPORT)).toBe(REPORT);
    expect(reportParam.parse("x")).toBeUndefined();
    expect(reportParam.parse(undefined)).toBeUndefined();
  });
});

describe("setUserSuspension", () => {
  const input = { userId: USER, suspend: true, note: "  repeated harassment  ", reportId: REPORT };

  it("suspends with the operator from the session and audits without the reason text", async () => {
    expect(await setUserSuspension(input)).toEqual({ ok: true, data: { suspended: true, leftTables: 2, cancelledTables: 1 } });
    expect(state.rpc).toHaveBeenNthCalledWith(1, "admin_set_user_suspension", {
      p_user_id: USER,
      p_operator: OPERATOR,
      p_suspend: true,
      p_note: "repeated harassment",
      p_report_id: REPORT,
    });
    expect(state.rpc).toHaveBeenNthCalledWith(2, "log_admin_action", {
      p_operator: OPERATOR,
      p_action: "user.suspend",
      p_result: "ok",
      p_target_type: "user",
      p_target_id: USER,
      p_detail: { has_report: true },
    });
    expect(JSON.stringify(state.rpc.mock.calls[1])).not.toContain("harassment");
  });

  it("lifts a suspension under its own audit action", async () => {
    state.response = { data: { ok: true, suspended: false, left_tables: 0, cancelled_tables: 0 }, error: null };
    expect(await setUserSuspension({ userId: USER, suspend: false, note: "appeal" })).toEqual({
      ok: true,
      data: { suspended: false, leftTables: 0, cancelledTables: 0 },
    });
    expect(state.rpc).toHaveBeenLastCalledWith(
      "log_admin_action",
      expect.objectContaining({ p_action: "user.unsuspend", p_detail: { has_report: false } }),
    );
  });

  it("audits business failures with their code", async () => {
    state.response = { data: { ok: false, code: "ALREADY_SUSPENDED" }, error: null };
    expect(await setUserSuspension(input)).toEqual({ ok: false, code: "ALREADY_SUSPENDED" });
    expect(state.rpc).toHaveBeenLastCalledWith("log_admin_action", expect.objectContaining({ p_result: "ALREADY_SUSPENDED" }));

    // 탈퇴한 계정(D-19): DB가 막고 그 코드를 그대로 돌려준다
    state.response = { data: { ok: false, code: "ACCOUNT_DELETED" }, error: null };
    expect(await setUserSuspension(input)).toEqual({ ok: false, code: "ACCOUNT_DELETED" });
    expect(state.rpc).toHaveBeenLastCalledWith("log_admin_action", expect.objectContaining({ p_result: "ACCOUNT_DELETED" }));
  });

  it("maps DB errors to SYSTEM", async () => {
    state.response = { data: null, error: { code: "57014", message: "timeout" } };
    expect(await setUserSuspension(input)).toEqual({ ok: false, code: "SYSTEM" });
  });

  it("rejects bad input before anything else (a reason is required)", async () => {
    for (const bad of [
      { ...input, userId: "nope" },
      { ...input, suspend: "yes" },
      { ...input, note: "   " },
      { ...input, note: "a".repeat(501) },
      { ...input, reportId: "x" },
    ]) {
      expect(await setUserSuspension(bad)).toEqual({ ok: false, code: "INVALID_INPUT" });
    }
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("is FORBIDDEN for members and for operators before two-step verification", async () => {
    state.operator = false;
    expect(await setUserSuspension(input)).toEqual({ ok: false, code: "FORBIDDEN" });
    state.operator = true;
    state.claims = { sub: OPERATOR, aal: "aal1" };
    expect(await setUserSuspension(input)).toEqual({ ok: false, code: "FORBIDDEN" });
    expect(state.rpc).not.toHaveBeenCalled();
  });
});
