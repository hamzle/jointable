import jsQR from "jsqr";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// JT-809: 숙소 등록·로비 코드 Action(권한 → RPC → 감사 기록 → 숙소 캐시 비우기), 로비 주소와 QR 그림
const state = vi.hoisted(() => ({
  claims: null as Record<string, unknown> | null,
  operator: true,
  rpc: vi.fn(),
  updateTag: vi.fn(),
  response: { data: { ok: true } as unknown, error: null as unknown },
}));

vi.mock("next/cache", () => ({ updateTag: state.updateTag, cacheLife: () => {}, cacheTag: () => {} }));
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

import { lobbyEntryUrl, lobbyQr, rotateHotelCode, saveHotel } from "@/lib/admin/hotels";
import { hotelCodeSchema } from "@/lib/entry/context";
import { MASTER_TAGS } from "@/lib/master/cache";
import type { QrMatrix } from "@/lib/qr/print";

const OPERATOR = "00000000-0000-4000-a000-0000000008a1";
const HOTEL = "00000000-0000-4000-a000-0000000008b1";

beforeEach(() => {
  state.claims = { sub: OPERATOR, aal: "aal2" };
  state.operator = true;
  state.response = { data: { ok: true }, error: null };
  state.rpc.mockReset();
  state.updateTag.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const hotel = {
  name: "  Hotel Mono Hongdae ",
  areaCode: "hongdae",
  address: "Seoul Mapo-gu",
  latitude: 37.5563,
  longitude: 126.9236,
  active: true,
};

describe("saveHotel", () => {
  it("creates a hotel, audits the new id without the name and clears the feed's hotel cache", async () => {
    state.response = { data: { ok: true, hotel_id: HOTEL, created: true, guests: 0 }, error: null };
    expect(await saveHotel(hotel)).toEqual({ ok: true, data: { hotelId: HOTEL, created: true, guests: 0 } });
    expect(state.rpc).toHaveBeenNthCalledWith(1, "admin_save_hotel", {
      p_operator: OPERATOR,
      p_name: "Hotel Mono Hongdae",
      p_area_code: "hongdae",
      p_address: "Seoul Mapo-gu",
      p_latitude: 37.5563,
      p_longitude: 126.9236,
      p_active: true,
      p_hotel_id: undefined,
    });
    expect(state.rpc).toHaveBeenNthCalledWith(2, "log_admin_action", {
      p_operator: OPERATOR,
      p_action: "hotel.create",
      p_result: "ok",
      p_target_type: "hotel",
      p_target_id: HOTEL,
      p_detail: { active: true },
    });
    expect(JSON.stringify(state.rpc.mock.calls[1])).not.toContain("Mono");
    expect(state.updateTag).toHaveBeenCalledWith(MASTER_TAGS.hotels);
  });

  it("updates a hotel and reports people who have it as their hotel", async () => {
    state.response = { data: { ok: true, hotel_id: HOTEL, created: false, guests: 3 }, error: null };
    expect(await saveHotel({ ...hotel, hotelId: HOTEL, active: false })).toEqual({ ok: true, data: { hotelId: HOTEL, created: false, guests: 3 } });
    expect(state.rpc).toHaveBeenNthCalledWith(1, "admin_save_hotel", expect.objectContaining({ p_hotel_id: HOTEL, p_active: false }));
    expect(state.rpc).toHaveBeenLastCalledWith("log_admin_action", expect.objectContaining({ p_action: "hotel.update", p_target_id: HOTEL, p_detail: { active: false } }));
    expect(state.updateTag).toHaveBeenCalledTimes(1);
  });

  it("audits a failed update and keeps the cache", async () => {
    state.response = { data: { ok: false, code: "HOTEL_NOT_FOUND" }, error: null };
    expect(await saveHotel({ ...hotel, hotelId: HOTEL })).toEqual({ ok: false, code: "HOTEL_NOT_FOUND" });
    expect(state.rpc).toHaveBeenLastCalledWith("log_admin_action", expect.objectContaining({ p_result: "HOTEL_NOT_FOUND", p_target_id: HOTEL }));
    expect(state.updateTag).not.toHaveBeenCalled();
  });

  it("rejects bad input before anything else", async () => {
    for (const bad of [
      { ...hotel, name: "  " },
      { ...hotel, name: "a".repeat(101) },
      { ...hotel, address: "" },
      { ...hotel, areaCode: "" },
      { ...hotel, latitude: Number.NaN },
      { ...hotel, longitude: 181 },
      { ...hotel, active: "yes" },
      { ...hotel, hotelId: "nope" },
    ]) {
      expect(await saveHotel(bad)).toEqual({ ok: false, code: "INVALID_INPUT" });
    }
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("is FORBIDDEN for members and before two-step verification", async () => {
    state.operator = false;
    expect(await saveHotel(hotel)).toEqual({ ok: false, code: "FORBIDDEN" });
    state.operator = true;
    state.claims = { sub: OPERATOR, aal: "aal1" };
    expect(await saveHotel(hotel)).toEqual({ ok: false, code: "FORBIDDEN" });
    expect(state.rpc).not.toHaveBeenCalled();
    expect(state.updateTag).not.toHaveBeenCalled();
  });
});

describe("rotateHotelCode", () => {
  it("reissues the code and audits it", async () => {
    expect(await rotateHotelCode({ hotelId: HOTEL })).toEqual({ ok: true, data: {} });
    expect(state.rpc).toHaveBeenNthCalledWith(1, "admin_rotate_hotel_code", { p_hotel_id: HOTEL, p_operator: OPERATOR });
    expect(state.rpc).toHaveBeenLastCalledWith("log_admin_action", expect.objectContaining({ p_action: "hotel.rotate_code", p_target_type: "hotel", p_target_id: HOTEL }));
  });

  it("rejects a bad id", async () => {
    expect(await rotateHotelCode({ hotelId: "x" })).toEqual({ ok: false, code: "INVALID_INPUT" });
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

describe("lobby link", () => {
  it("points at the root of APP_URL with the h query", () => {
    vi.stubEnv("APP_URL", "https://jointable.example/");
    expect(lobbyEntryUrl("h-AbC_12-xyz")).toBe("https://jointable.example/?h=h-AbC_12-xyz");
    vi.stubEnv("APP_URL", "http://localhost:3200");
    expect(lobbyEntryUrl("h-mono-hongdae")).toBe("http://localhost:3200/?h=h-mono-hongdae");
  });

  it("is missing without a usable APP_URL", () => {
    vi.stubEnv("APP_URL", "");
    expect(lobbyEntryUrl("h-mono-hongdae")).toBeNull();
    expect(lobbyQr("h-mono-hongdae")).toBeNull();
    vi.stubEnv("APP_URL", "javascript:alert(1)");
    expect(lobbyEntryUrl("h-mono-hongdae")).toBeNull();
    vi.stubEnv("APP_URL", "not a url");
    expect(lobbyEntryUrl("h-mono-hongdae")).toBeNull();
  });

  it("draws a QR code that reads back as the lobby link", () => {
    vi.stubEnv("APP_URL", "https://jointable.example");
    const qr = lobbyQr("h-Q2xhdWRlQ29kZTEy");
    expect(qr?.url).toBe("https://jointable.example/?h=h-Q2xhdWRlQ29kZTEy");
    expect(decode(qr!.matrix)).toBe(qr?.url);
  });

  it("generated codes fit the entry code format", () => {
    // DB: 'h-' || base64url(12바이트) = 18자
    expect(hotelCodeSchema.safeParse("h-Q2xhdWRl_29kZ-Ey").success).toBe(true);
  });
});
