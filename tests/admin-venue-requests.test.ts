import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// JT-805: 장소 요청 처리 Action(권한 → 입력 검증 → RPC → 감사 기록)과 처리 목표 시간(D-13), 서울 시각 변환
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

import { approveRequestInput, curatedVenueInput, isoToSeoulInput, seoulInputToIso } from "@/lib/admin/request-fields";
import {
  approveRequest,
  isOverdue,
  rejectRequest,
  REQUEST_TARGET_HOURS,
  requestQueueFilter,
  saveCuratedVenue,
  startContacting,
} from "@/lib/admin/venue-requests";

const OPERATOR = "00000000-0000-4000-a000-0000000009a1";
const REQUEST = "00000000-0000-4000-a000-0000000009b1";
const VENUE = "00000000-0000-4000-8000-000000000301";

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

describe("Seoul time input", () => {
  it("converts datetime-local values as Seoul time and back", () => {
    expect(seoulInputToIso("2026-12-24T19:30")).toBe("2026-12-24T10:30:00.000Z");
    expect(isoToSeoulInput("2026-12-24T10:30:00.000Z")).toBe("2026-12-24T19:30");
    expect(isoToSeoulInput("2026-12-24T15:05:00.000Z")).toBe("2026-12-25T00:05");
  });

  it("rejects other formats", () => {
    expect(seoulInputToIso("2026-12-24 19:30")).toBeNull();
    expect(seoulInputToIso("2026-12-24T19:30:00Z")).toBeNull();
    expect(seoulInputToIso("2026-13-40T19:30")).toBeNull();
  });
});

describe("D-13 target time", () => {
  const created = "2026-12-22T00:00:00.000Z";
  it(`flags open requests older than ${REQUEST_TARGET_HOURS} hours`, () => {
    expect(REQUEST_TARGET_HOURS).toBe(12);
    expect(isOverdue("new", created, new Date("2026-12-22T11:59:00.000Z"))).toBe(false);
    expect(isOverdue("new", created, new Date("2026-12-22T12:01:00.000Z"))).toBe(true);
    expect(isOverdue("contacting", created, new Date("2026-12-22T12:01:00.000Z"))).toBe(true);
  });

  it("never flags closed requests", () => {
    for (const status of ["approved", "rejected", "expired", "cancelled"] as const) {
      expect(isOverdue(status, created, new Date("2026-12-25T00:00:00.000Z"))).toBe(false);
    }
  });

  it("falls back to the open view for unknown filters", () => {
    expect(requestQueueFilter.parse({ status: "bogus" })).toEqual({ status: "open" });
    expect(requestQueueFilter.parse({ status: "notify" })).toEqual({ status: "notify" });
  });
});

describe("startContacting", () => {
  it("records the operator and audits", async () => {
    expect(await startContacting({ requestId: REQUEST })).toEqual({ ok: true, data: {} });
    expect(state.rpc).toHaveBeenNthCalledWith(1, "set_venue_request_contacting", { p_request_id: REQUEST, p_operator: OPERATOR });
    expect(state.rpc).toHaveBeenNthCalledWith(2, "log_admin_action", expect.objectContaining({ p_action: "venue_request.contacting", p_target_type: "venue_request", p_target_id: REQUEST, p_result: "ok" }));
  });

  it("passes REQUEST_NOT_OPEN through when another operator got there first", async () => {
    state.response = { data: { ok: false, code: "REQUEST_NOT_OPEN" }, error: null };
    expect(await startContacting({ requestId: REQUEST })).toEqual({ ok: false, code: "REQUEST_NOT_OPEN" });
  });

  it("refuses people who are not operators before calling the database", async () => {
    state.operator = false;
    expect(await startContacting({ requestId: REQUEST })).toEqual({ ok: false, code: "FORBIDDEN" });
    expect(state.rpc).not.toHaveBeenCalledWith("set_venue_request_contacting", expect.anything());
  });

  it("rejects a bad id without calling anything", async () => {
    expect(await startContacting({ requestId: "nope" })).toEqual({ ok: false, code: "INVALID_INPUT" });
    expect(state.rpc).not.toHaveBeenCalled();
  });
});

describe("approveRequest", () => {
  const input = { requestId: REQUEST, venueId: VENUE, start: "2026-12-24T18:00", end: "2026-12-24T21:00", partyMax: 6 };

  it("sends Seoul times as ISO and audits the venue and size, not names", async () => {
    expect(await approveRequest(input)).toEqual({ ok: true, data: {} });
    expect(state.rpc).toHaveBeenNthCalledWith(1, "resolve_venue_request", {
      p_request_id: REQUEST,
      p_operator: OPERATOR,
      p_decision: "approve",
      p_venue_id: VENUE,
      p_approved_start: "2026-12-24T09:00:00.000Z",
      p_approved_end: "2026-12-24T12:00:00.000Z",
      p_party_max: 6,
    });
    expect(state.rpc).toHaveBeenNthCalledWith(2, "log_admin_action", expect.objectContaining({
      p_action: "venue_request.approve",
      p_target_id: REQUEST,
      p_detail: { venue_id: VENUE, party_max: 6 },
    }));
  });

  it.each([
    ["end before start", { ...input, end: "2026-12-24T17:00" }],
    ["one person", { ...input, partyMax: 1 }],
    ["13 people", { ...input, partyMax: 13 }],
    ["no venue", { ...input, venueId: "" }],
    ["bad time", { ...input, start: "tomorrow" }],
  ])("refuses %s before calling the database", async (_label, bad) => {
    expect(approveRequestInput.safeParse(bad).success).toBe(false);
    expect(await approveRequest(bad)).toEqual({ ok: false, code: "INVALID_INPUT" });
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("maps database codes and hides system errors", async () => {
    state.response = { data: { ok: false, code: "VENUE_INVALID" }, error: null };
    expect(await approveRequest(input)).toEqual({ ok: false, code: "VENUE_INVALID" });
    state.response = { data: null, error: { code: "XX000", message: "boom" } };
    expect(await approveRequest(input)).toEqual({ ok: false, code: "SYSTEM" });
  });
});

describe("rejectRequest", () => {
  it("sends the reason code and audits it", async () => {
    expect(await rejectRequest({ requestId: REQUEST, reason: "no_answer" })).toEqual({ ok: true, data: {} });
    expect(state.rpc).toHaveBeenNthCalledWith(1, "resolve_venue_request", {
      p_request_id: REQUEST,
      p_operator: OPERATOR,
      p_decision: "reject",
      p_reject_reason: "no_answer",
    });
    expect(state.rpc).toHaveBeenNthCalledWith(2, "log_admin_action", expect.objectContaining({ p_action: "venue_request.reject", p_detail: { reason: "no_answer" } }));
  });

  it("refuses unknown reasons", async () => {
    expect(await rejectRequest({ requestId: REQUEST, reason: "rude" })).toEqual({ ok: false, code: "INVALID_INPUT" });
    expect(state.rpc).not.toHaveBeenCalled();
  });
});

describe("saveCuratedVenue", () => {
  const venue = {
    requestId: REQUEST,
    nameKo: "  망원 국수집 ",
    nameEn: "",
    venueType: "restaurant",
    areaCode: "hongdae",
    address: "Seoul Mapo-gu",
    latitude: 37.556,
    longitude: 126.91,
    officialUrl: "",
    standingApproval: false,
    maxPartySize: null,
    active: true,
  } as const;

  it("creates a confirmed place and audits without the name or address", async () => {
    state.response = { data: { ok: true, venue_id: VENUE, created: true }, error: null };
    expect(await saveCuratedVenue(venue)).toEqual({ ok: true, data: { venueId: VENUE, created: true } });
    expect(state.rpc).toHaveBeenNthCalledWith(1, "admin_save_curated_venue", {
      p_operator: OPERATOR,
      p_name_ko: "망원 국수집",
      p_name_en: "",
      p_venue_type: "restaurant",
      p_area_code: "hongdae",
      p_address: "Seoul Mapo-gu",
      p_latitude: 37.556,
      p_longitude: 126.91,
      p_official_url: "",
      p_standing_approval: false,
      p_max_party_size: 0,
      p_active: true,
      p_venue_id: undefined,
    });
    expect(state.rpc).toHaveBeenNthCalledWith(2, "log_admin_action", expect.objectContaining({
      p_action: "venue.create_curated",
      p_target_type: "curated_venue",
      p_target_id: VENUE,
      p_detail: { active: true, standing_approval: false, request_id: REQUEST },
    }));
    const audit = JSON.stringify(state.rpc.mock.calls[1]);
    expect(audit).not.toContain("국수");
    expect(audit).not.toContain("Mapo");
  });

  it("needs a party size for a standing approval", () => {
    expect(curatedVenueInput.safeParse({ ...venue, standingApproval: true }).success).toBe(false);
    expect(curatedVenueInput.safeParse({ ...venue, standingApproval: true, maxPartySize: 6 }).success).toBe(true);
  });

  it("refuses an http website", async () => {
    expect(await saveCuratedVenue({ ...venue, officialUrl: "http://x.test" })).toEqual({ ok: false, code: "INVALID_INPUT" });
  });

  it("updates with the update action", async () => {
    state.response = { data: { ok: true, venue_id: VENUE, created: false }, error: null };
    await saveCuratedVenue({ ...venue, venueId: VENUE, requestId: undefined, standingApproval: true, maxPartySize: 8 });
    expect(state.rpc).toHaveBeenNthCalledWith(1, "admin_save_curated_venue", expect.objectContaining({ p_venue_id: VENUE, p_max_party_size: 8, p_standing_approval: true }));
    expect(state.rpc).toHaveBeenLastCalledWith("log_admin_action", expect.objectContaining({ p_action: "venue.update_curated", p_detail: { active: true, standing_approval: true } }));
  });
});
