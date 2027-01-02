import jsQR from "jsqr";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// JT-807: 제휴 장소·혜택·QR·직원 PIN 관리 Action(권한 → RPC → 감사 기록), PIN 해시, QR 그림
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

import { hashStaffPin, verifyStaffPin } from "@/lib/admin/staff-pin";
import { isWeakPin, PARTNER_VENUE_TYPES, staffPin, VENUE_TYPES, venueInput } from "@/lib/admin/venue-fields";
import { rotateVenueQr, saveBenefit, saveVenue, setStaffPin } from "@/lib/admin/venues";
import { signVenuePayload } from "@/lib/qr/payload";
import { QR_QUIET_ZONE, qrMatrix, qrSvgDocument, type QrMatrix } from "@/lib/qr/print";

const OPERATOR = "00000000-0000-4000-a000-0000000007b1";
const VENUE = "00000000-0000-4000-a000-0000000007c1";
const BENEFIT = "00000000-0000-4000-a000-0000000007d1";

beforeEach(() => {
  state.claims = { sub: OPERATOR, aal: "aal2" };
  state.operator = true;
  state.response = { data: { ok: true }, error: null };
  state.rpc.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const venue = {
  nameKo: "  연남 한상 ",
  nameEn: "",
  venueType: "restaurant",
  areaCode: "hongdae",
  address: "Seoul Mapo-gu",
  latitude: 37.561,
  longitude: 126.924,
  officialUrl: "",
  maxConcurrentSlots: 2,
  active: true,
};

describe("VENUE_TYPES", () => {
  it("matches the venues.venue_type check", () => {
    expect(VENUE_TYPES).toEqual(["restaurant", "bar", "hotel", "guesthouse", "palace", "museum", "trail_start", "concert_hall", "other"]);
  });
  it("partner places use the types admin_save_venue accepts", () => {
    expect(PARTNER_VENUE_TYPES).toEqual(["restaurant", "bar", "palace", "museum", "trail_start", "concert_hall", "other"]);
    expect(venueInput.safeParse({ ...venue, venueType: "hotel" }).success).toBe(false);
  });
});

describe("saveVenue", () => {
  it("creates a partner place and audits the new id without the name", async () => {
    state.response = { data: { ok: true, venue_id: VENUE, created: true, upcoming_tables: 0 }, error: null };
    expect(await saveVenue(venue)).toEqual({ ok: true, data: { venueId: VENUE, created: true, upcomingTables: 0 } });
    expect(state.rpc).toHaveBeenNthCalledWith(1, "admin_save_venue", {
      p_operator: OPERATOR,
      p_name_ko: "연남 한상",
      p_name_en: "",
      p_venue_type: "restaurant",
      p_area_code: "hongdae",
      p_address: "Seoul Mapo-gu",
      p_latitude: 37.561,
      p_longitude: 126.924,
      p_official_url: "",
      p_max_concurrent_slots: 2,
      p_active: true,
      p_venue_id: undefined,
    });
    expect(state.rpc).toHaveBeenNthCalledWith(2, "log_admin_action", {
      p_operator: OPERATOR,
      p_action: "venue.create",
      p_result: "ok",
      p_target_type: "venue",
      p_target_id: VENUE,
      p_detail: { active: true },
    });
    expect(JSON.stringify(state.rpc.mock.calls[1])).not.toContain("연남");
  });

  it("updates an existing place and reports tables that haven't ended", async () => {
    state.response = { data: { ok: true, venue_id: VENUE, created: false, upcoming_tables: 2 }, error: null };
    const result = await saveVenue({ ...venue, venueId: VENUE, active: false, officialUrl: "https://example.com" });
    expect(result).toEqual({ ok: true, data: { venueId: VENUE, created: false, upcomingTables: 2 } });
    expect(state.rpc).toHaveBeenNthCalledWith(1, "admin_save_venue", expect.objectContaining({ p_venue_id: VENUE, p_active: false, p_official_url: "https://example.com" }));
    expect(state.rpc).toHaveBeenLastCalledWith("log_admin_action", expect.objectContaining({ p_action: "venue.update", p_target_id: VENUE }));
  });

  it("audits a failed update with its code and the requested id", async () => {
    state.response = { data: { ok: false, code: "VENUE_NOT_FOUND" }, error: null };
    expect(await saveVenue({ ...venue, venueId: VENUE })).toEqual({ ok: false, code: "VENUE_NOT_FOUND" });
    expect(state.rpc).toHaveBeenLastCalledWith("log_admin_action", expect.objectContaining({ p_result: "VENUE_NOT_FOUND", p_target_id: VENUE }));
  });

  it("rejects bad input before anything else", async () => {
    for (const bad of [
      { ...venue, nameKo: "  " },
      { ...venue, address: "" },
      { ...venue, venueType: "castle" },
      { ...venue, latitude: Number.NaN },
      { ...venue, longitude: 181 },
      { ...venue, officialUrl: "http://example.com" },
      { ...venue, officialUrl: "javascript:alert(1)" },
      { ...venue, maxConcurrentSlots: 0 },
      { ...venue, maxConcurrentSlots: 1.5 },
      { ...venue, venueId: "nope" },
    ]) {
      expect(await saveVenue(bad)).toEqual({ ok: false, code: "INVALID_INPUT" });
    }
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("is FORBIDDEN for members and before two-step verification", async () => {
    state.operator = false;
    expect(await saveVenue(venue)).toEqual({ ok: false, code: "FORBIDDEN" });
    state.operator = true;
    state.claims = { sub: OPERATOR, aal: "aal1" };
    expect(await saveVenue(venue)).toEqual({ ok: false, code: "FORBIDDEN" });
    expect(state.rpc).not.toHaveBeenCalled();
  });
});

describe("rotateVenueQr", () => {
  it("rotates the key and audits it", async () => {
    expect(await rotateVenueQr({ venueId: VENUE })).toEqual({ ok: true, data: {} });
    expect(state.rpc).toHaveBeenNthCalledWith(1, "admin_rotate_venue_qr", { p_venue_id: VENUE, p_operator: OPERATOR });
    expect(state.rpc).toHaveBeenLastCalledWith("log_admin_action", expect.objectContaining({ p_action: "venue.rotate_qr", p_target_id: VENUE }));
  });

  it("rejects a bad id", async () => {
    expect(await rotateVenueQr({ venueId: "x" })).toEqual({ ok: false, code: "INVALID_INPUT" });
    expect(state.rpc).not.toHaveBeenCalled();
  });
});

describe("staff PIN", () => {
  it("rejects anything but 6 digits, and easy guesses", () => {
    for (const pin of ["12345", "1234567", "12a456", "", "111111", "123456", "987654", "012345"]) {
      expect(staffPin.safeParse(pin).success, pin).toBe(false);
    }
    expect(staffPin.safeParse("482915").success).toBe(true);
    expect(isWeakPin("135790")).toBe(false);
  });

  it("hashes with a fresh salt and verifies", async () => {
    const a = await hashStaffPin("482915");
    const b = await hashStaffPin("482915");
    expect(a).toMatch(/^scrypt\$16384\$8\$1\$[A-Za-z0-9_-]{22}\$[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(b);
    expect(await verifyStaffPin("482915", a)).toBe(true);
    expect(await verifyStaffPin("482916", a)).toBe(false);
    expect(await verifyStaffPin("482915", "plain")).toBe(false);
  });

  it("sends only the hash to the DB and keeps the PIN out of the audit log", async () => {
    expect(await setStaffPin({ venueId: VENUE, pin: "482915" })).toEqual({ ok: true, data: {} });
    const [name, args] = state.rpc.mock.calls[0] as [string, { p_pin_hash: string }];
    expect(name).toBe("admin_set_staff_pin");
    expect(args).toEqual({ p_venue_id: VENUE, p_operator: OPERATOR, p_pin_hash: expect.stringMatching(/^scrypt\$/) });
    expect(await verifyStaffPin("482915", args.p_pin_hash)).toBe(true);
    expect(state.rpc).toHaveBeenLastCalledWith("log_admin_action", {
      p_operator: OPERATOR,
      p_action: "venue.set_pin",
      p_result: "ok",
      p_target_type: "venue",
      p_target_id: VENUE,
      p_detail: {},
    });
    expect(JSON.stringify(state.rpc.mock.calls)).not.toContain("482915");
  });

  it("does not call the DB for a weak PIN", async () => {
    expect(await setStaffPin({ venueId: VENUE, pin: "123456" })).toEqual({ ok: false, code: "INVALID_INPUT" });
    expect(state.rpc).not.toHaveBeenCalled();
  });
});

describe("saveBenefit", () => {
  const benefit = {
    venueId: VENUE,
    text: { en: " Free drink ", ko: "음료 무료", ja: "", zh: "  " },
    minCheckedIn: 4,
    validFrom: "2027-01-01",
    validTo: "2027-01-31",
    active: true,
  };

  it("saves text without empty languages and turns Seoul dates into a full-day range", async () => {
    state.response = { data: { ok: true, benefit_id: BENEFIT, created: true }, error: null };
    expect(await saveBenefit(benefit)).toEqual({ ok: true, data: { benefitId: BENEFIT, created: true } });
    expect(state.rpc).toHaveBeenNthCalledWith(1, "admin_save_benefit", {
      p_venue_id: VENUE,
      p_operator: OPERATOR,
      p_text: { en: "Free drink", ko: "음료 무료" },
      p_min_checked_in: 4,
      p_active: true,
      p_valid_from: "2027-01-01T00:00:00+09:00",
      p_valid_to: "2027-01-31T23:59:59.999+09:00",
      p_benefit_id: undefined,
    });
    expect(state.rpc).toHaveBeenLastCalledWith("log_admin_action", expect.objectContaining({
      p_action: "benefit.create",
      p_target_type: "venue",
      p_target_id: VENUE,
      p_detail: { active: true, benefit_id: BENEFIT },
    }));
  });

  it("leaves open-ended dates out", async () => {
    state.response = { data: { ok: true, benefit_id: BENEFIT, created: false }, error: null };
    await saveBenefit({ ...benefit, benefitId: BENEFIT, validFrom: "", validTo: "", active: false });
    expect(state.rpc).toHaveBeenNthCalledWith(1, "admin_save_benefit", expect.objectContaining({ p_valid_from: undefined, p_valid_to: undefined, p_benefit_id: BENEFIT }));
    expect(state.rpc).toHaveBeenLastCalledWith("log_admin_action", expect.objectContaining({ p_action: "benefit.update", p_detail: { active: false, benefit_id: BENEFIT } }));
  });

  it("rejects bad input before anything else", async () => {
    for (const bad of [
      { ...benefit, text: { ...benefit.text, ko: " " } },
      { ...benefit, text: { ...benefit.text, en: "a".repeat(201) } },
      { ...benefit, minCheckedIn: 0 },
      { ...benefit, minCheckedIn: 13 },
      { ...benefit, validFrom: "2027-02-01" },
      { ...benefit, validTo: "31/01/2027" },
      { ...benefit, benefitId: "x" },
    ]) {
      expect(await saveBenefit(bad)).toEqual({ ok: false, code: "INVALID_INPUT" });
    }
    expect(state.rpc).not.toHaveBeenCalled();
  });
});

/** path(M{x} {y}h1v1h-1z 반복)를 흑백 픽셀로 그려 jsQR로 읽는다 */
function decode(matrix: QrMatrix): string | null {
  const scale = 4;
  const width = matrix.size * scale;
  const pixels = new Uint8ClampedArray(width * width * 4).fill(255);
  for (const [, x, y] of matrix.path.matchAll(/M(\d+) (\d+)h1v1h-1z/g)) {
    for (let dy = 0; dy < scale; dy++) {
      for (let dx = 0; dx < scale; dx++) {
        const i = ((Number(y) * scale + dy) * width + Number(x) * scale + dx) * 4;
        pixels[i] = pixels[i + 1] = pixels[i + 2] = 0;
      }
    }
  }
  return jsQR(pixels, width, width)?.data ?? null;
}

describe("table QR image", () => {
  it("encodes the signed check-in payload so the scanner reads it back", () => {
    const payload = signVenuePayload(VENUE, "a".repeat(64));
    const matrix = qrMatrix(payload);
    expect(matrix.path).not.toContain(`M0 0`);
    expect(matrix.path.startsWith(`M${QR_QUIET_ZONE} ${QR_QUIET_ZONE}`)).toBe(true);
    expect(decode(matrix)).toBe(payload);
  });

  it("writes a standalone black-on-white SVG with an escaped title", () => {
    const svg = qrSvgDocument(qrMatrix("v1.test"), `Bar "A" & <B>`);
    expect(svg).toContain(`<title>Bar &#34;A&#34; &#38; &#60;B&#62;</title>`);
    expect(svg).toContain(`fill="white"`);
    expect(svg).not.toContain("<script");
  });
});
