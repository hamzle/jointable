import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// JT-312b: 점포와 제휴 장소 연결·해제 Action(권한 → RPC → 감사 기록)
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

import { linkStore, unlinkStore } from "@/lib/admin/stores";

const OPERATOR = "00000000-0000-4000-a000-0000000008a1";
const STORE = "00000000-0000-4000-a000-0000000008c1";
const VENUE = "00000000-0000-4000-8000-000000000204";

beforeEach(() => {
  state.claims = { sub: OPERATOR, aal: "aal2" };
  state.operator = true;
  state.response = { data: { ok: true }, error: null };
  state.rpc.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("linkStore", () => {
  it("links the store and audits the store account and place", async () => {
    state.response = { data: { ok: true, venue_id: VENUE }, error: null };
    expect(await linkStore({ userId: STORE, venueId: VENUE })).toEqual({ ok: true, data: { venueId: VENUE } });
    expect(state.rpc).toHaveBeenNthCalledWith(1, "admin_link_store", { p_operator: OPERATOR, p_user_id: STORE, p_venue_id: VENUE });
    expect(state.rpc).toHaveBeenNthCalledWith(2, "log_admin_action", {
      p_operator: OPERATOR,
      p_action: "store.link",
      p_result: "ok",
      p_target_type: "user",
      p_target_id: STORE,
      p_detail: { venue_id: VENUE },
    });
  });

  it("returns the business code and still audits it", async () => {
    state.response = { data: { ok: false, code: "VENUE_ALREADY_LINKED" }, error: null };
    expect(await linkStore({ userId: STORE, venueId: VENUE })).toEqual({ ok: false, code: "VENUE_ALREADY_LINKED" });
    expect(state.rpc).toHaveBeenNthCalledWith(2, "log_admin_action", expect.objectContaining({ p_action: "store.link", p_result: "VENUE_ALREADY_LINKED" }));
  });

  it("rejects bad input without calling the server", async () => {
    expect(await linkStore({ userId: STORE, venueId: "" })).toEqual({ ok: false, code: "INVALID_INPUT" });
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("does nothing for non-operators", async () => {
    state.operator = false;
    expect(await linkStore({ userId: STORE, venueId: VENUE })).toEqual({ ok: false, code: "FORBIDDEN" });
    expect(state.rpc).not.toHaveBeenCalled();
  });
});

describe("unlinkStore", () => {
  it("unlinks the store and audits it", async () => {
    expect(await unlinkStore({ userId: STORE })).toEqual({ ok: true, data: {} });
    expect(state.rpc).toHaveBeenNthCalledWith(1, "admin_unlink_store", { p_operator: OPERATOR, p_user_id: STORE });
    expect(state.rpc).toHaveBeenNthCalledWith(2, "log_admin_action", expect.objectContaining({ p_action: "store.unlink", p_target_type: "user", p_target_id: STORE }));
  });

  it("maps a store that isn't linked", async () => {
    state.response = { data: { ok: false, code: "STORE_NOT_LINKED" }, error: null };
    expect(await unlinkStore({ userId: STORE })).toEqual({ ok: false, code: "STORE_NOT_LINKED" });
  });
});
