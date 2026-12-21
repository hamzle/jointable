import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// JT-802: 신고 큐 필터와 상태 변경 Action(권한 → RPC → 감사 기록)
const state = vi.hoisted(() => ({
  claims: null as Record<string, unknown> | null,
  operator: true,
  rpc: vi.fn(),
  response: { data: { ok: true, status: "reviewing" } as unknown, error: null as unknown },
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

import { NEXT_STATUSES, reportQueueFilter, setReportStatus } from "@/lib/admin/reports";

const OPERATOR = "00000000-0000-4000-a000-0000000000d3";
const REPORT = "00000000-0000-4000-a000-0000000000e1";

beforeEach(() => {
  state.claims = { sub: OPERATOR, aal: "aal2" };
  state.operator = true;
  state.response = { data: { ok: true, status: "reviewing" }, error: null };
  state.rpc.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("reportQueueFilter", () => {
  it("defaults to open and drops anything that is not a UUID", () => {
    expect(reportQueueFilter.parse({})).toEqual({ status: "open", user: undefined });
    expect(reportQueueFilter.parse({ status: "nope", user: "x,reporter_id.neq.y" })).toEqual({ status: "open", user: undefined });
    expect(reportQueueFilter.parse({ status: "dismissed", user: REPORT })).toEqual({ status: "dismissed", user: REPORT });
  });
});

describe("NEXT_STATUSES", () => {
  it("matches the DB transitions (skip ahead, reopen closed ones)", () => {
    expect(NEXT_STATUSES).toEqual({
      new: ["reviewing", "resolved", "dismissed"],
      reviewing: ["resolved", "dismissed"],
      resolved: ["reviewing"],
      dismissed: ["reviewing"],
    });
  });
});

describe("setReportStatus", () => {
  const input = { reportId: REPORT, expected: "new", status: "reviewing", note: "  looked at chat  " };

  it("calls the RPC with the operator from the session and audits without the note text", async () => {
    expect(await setReportStatus(input)).toEqual({ ok: true, data: { status: "reviewing" } });
    expect(state.rpc).toHaveBeenNthCalledWith(1, "admin_set_report_status", {
      p_report_id: REPORT,
      p_operator: OPERATOR,
      p_expected: "new",
      p_status: "reviewing",
      p_note: "looked at chat",
    });
    expect(state.rpc).toHaveBeenNthCalledWith(2, "log_admin_action", {
      p_operator: OPERATOR,
      p_action: "report.set_status",
      p_result: "ok",
      p_target_type: "report",
      p_target_id: REPORT,
      p_detail: { from: "new", to: "reviewing", has_note: true },
    });
    expect(JSON.stringify(state.rpc.mock.calls[1])).not.toContain("looked at chat");
  });

  it("audits business failures with their code", async () => {
    state.response = { data: { ok: false, code: "REPORT_STALE", status: "resolved" }, error: null };
    expect(await setReportStatus(input)).toEqual({ ok: false, code: "REPORT_STALE" });
    expect(state.rpc).toHaveBeenLastCalledWith("log_admin_action", expect.objectContaining({ p_result: "REPORT_STALE" }));
  });

  it("maps DB errors to SYSTEM", async () => {
    state.response = { data: null, error: { code: "57014", message: "timeout" } };
    expect(await setReportStatus(input)).toEqual({ ok: false, code: "SYSTEM" });
  });

  it("rejects bad input before anything else", async () => {
    for (const bad of [
      { ...input, reportId: "nope" },
      { ...input, status: "new" },
      { ...input, expected: "open" },
      { ...input, note: "a".repeat(501) },
    ]) {
      expect(await setReportStatus(bad)).toEqual({ ok: false, code: "INVALID_INPUT" });
    }
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("is FORBIDDEN for members and for operators before two-step verification", async () => {
    state.operator = false;
    expect(await setReportStatus(input)).toEqual({ ok: false, code: "FORBIDDEN" });
    state.operator = true;
    state.claims = { sub: OPERATOR, aal: "aal1" };
    expect(await setReportStatus(input)).toEqual({ ok: false, code: "FORBIDDEN" });
    expect(state.rpc).not.toHaveBeenCalled();
  });
});
