import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// JT-804: 모임 강제 취소 Action(권한 → RPC → 감사 기록)과 주소 매개변수
const state = vi.hoisted(() => ({
  claims: null as Record<string, unknown> | null,
  operator: true,
  rpc: vi.fn(),
  response: { data: { ok: true, cancelled_participants: 3, checked_in_kept: 1, notified: 4 } as unknown, error: null as unknown },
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

import { CANCEL_REASONS, cancelSlot, tableReportParam } from "@/lib/admin/tables";

const OPERATOR = "00000000-0000-4000-a000-0000000006b7";
const SLOT = "00000000-0000-4000-a000-0000000006a1";
const REPORT = "00000000-0000-4000-a000-0000000006e1";

beforeEach(() => {
  state.claims = { sub: OPERATOR, aal: "aal2" };
  state.operator = true;
  state.response = { data: { ok: true, cancelled_participants: 3, checked_in_kept: 1, notified: 4 }, error: null };
  state.rpc.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("tableReportParam", () => {
  it("keeps only a UUID", () => {
    expect(tableReportParam.parse(REPORT)).toBe(REPORT);
    expect(tableReportParam.parse("1 or 1=1")).toBeUndefined();
  });
});

describe("CANCEL_REASONS", () => {
  it("matches the DB check (venue_unavailable, safety, host_request, other)", () => {
    expect(CANCEL_REASONS).toEqual(["venue_unavailable", "safety", "host_request", "other"]);
  });
});

describe("cancelSlot", () => {
  const input = { slotId: SLOT, reason: "venue_unavailable", note: "  Restaurant closed for a private event  ", reportId: REPORT };

  it("cancels with the operator from the session and audits the reason code without the note", async () => {
    expect(await cancelSlot(input)).toEqual({ ok: true, data: { cancelledParticipants: 3, checkedInKept: 1, notified: 4 } });
    expect(state.rpc).toHaveBeenNthCalledWith(1, "admin_cancel_slot", {
      p_slot_id: SLOT,
      p_operator: OPERATOR,
      p_reason: "venue_unavailable",
      p_note: "Restaurant closed for a private event",
      p_report_id: REPORT,
    });
    expect(state.rpc).toHaveBeenNthCalledWith(2, "log_admin_action", {
      p_operator: OPERATOR,
      p_action: "slot.cancel",
      p_result: "ok",
      p_target_type: "slot",
      p_target_id: SLOT,
      p_detail: { reason: "venue_unavailable", has_report: true },
    });
    expect(JSON.stringify(state.rpc.mock.calls[1])).not.toContain("private event");
  });

  it("audits business failures with their code", async () => {
    state.response = { data: { ok: false, code: "SLOT_CLOSED" }, error: null };
    expect(await cancelSlot(input)).toEqual({ ok: false, code: "SLOT_CLOSED" });
    expect(state.rpc).toHaveBeenLastCalledWith("log_admin_action", expect.objectContaining({ p_result: "SLOT_CLOSED" }));
  });

  it("maps DB errors to SYSTEM", async () => {
    state.response = { data: null, error: { code: "57014", message: "timeout" } };
    expect(await cancelSlot(input)).toEqual({ ok: false, code: "SYSTEM" });
  });

  it("rejects bad input before anything else (reason and note are required)", async () => {
    for (const bad of [
      { ...input, slotId: "nope" },
      { ...input, reason: "weather" },
      { ...input, reason: undefined },
      { ...input, note: "  " },
      { ...input, note: "a".repeat(501) },
      { ...input, reportId: "x" },
    ]) {
      expect(await cancelSlot(bad)).toEqual({ ok: false, code: "INVALID_INPUT" });
    }
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("is FORBIDDEN for members and for operators before two-step verification", async () => {
    state.operator = false;
    expect(await cancelSlot(input)).toEqual({ ok: false, code: "FORBIDDEN" });
    state.operator = true;
    state.claims = { sub: OPERATOR, aal: "aal1" };
    expect(await cancelSlot(input)).toEqual({ ok: false, code: "FORBIDDEN" });
    expect(state.rpc).not.toHaveBeenCalled();
  });
});
