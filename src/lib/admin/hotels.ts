import "server-only";
// 숙소 등록·로비 QR 관리(JT-809). 운영자 가드(operatorSession)를 통과한 화면에서만 읽고,
// 쓰기는 runOperatorAction → admin_* RPC(service role). 로비 코드(qr_code)는 공개 값이라 화면에 보여도 된다.
import { updateTag } from "next/cache";
import { z } from "zod";
import { HOTEL_QUERY_PARAM } from "@/lib/entry/context";
import { MASTER_TAGS } from "@/lib/master/cache";
import { qrMatrix, type QrMatrix } from "@/lib/qr/print";
import type { RpcOutcome } from "@/lib/rpc/result";
import { adminRotateHotelCode, adminSaveHotel } from "@/lib/rpc/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { runOperatorAction, type OperatorActionResult } from "./guard";
import { hotelInput } from "./hotel-fields";

export const HOTEL_LIST_LIMIT = 200;

export type AdminHotelRow = {
  id: string;
  name: string;
  areaCode: string;
  active: boolean;
  /** 숙소에서 장소까지 도보 시간이 들어 있는 장소 수(venue_walk_times) */
  walkTimes: number;
};

export type AdminHotel = AdminHotelRow & {
  address: string;
  latitude: number;
  longitude: number;
  /** 로비 QR 코드(공개 값) */
  qrCode: string;
  /** 이 숙소를 현재 숙소로 둔 사용자 수(users.current_hotel_id) */
  guests: number;
};

export class HotelLoadError extends Error {
  constructor(
    readonly step: "hotels" | "walk" | "users",
    readonly code: string,
  ) {
    super(`admin hotel ${step} failed`);
    this.name = "HotelLoadError";
  }
}

/** 숙소 목록. 활성 먼저, 이름순, 최대 200개. 도보 시간 수는 숙소별 개수로 받는다(행을 내려받지 않는다) */
export async function loadHotels(): Promise<AdminHotelRow[]> {
  const { data, error } = await createAdminClient()
    .from("hotels")
    .select("id, name, area_code, active, venue_walk_times(count)")
    .order("active", { ascending: false })
    .order("name", { ascending: true })
    .limit(HOTEL_LIST_LIMIT);
  if (error) throw new HotelLoadError("hotels", error.code || "unknown");
  return data.map((row) => ({
    id: row.id,
    name: row.name,
    areaCode: row.area_code,
    active: row.active,
    walkTimes: row.venue_walk_times[0]?.count ?? 0,
  }));
}

/** 숙소 한 건. 없거나 id 형식이 틀리면 null */
export async function loadAdminHotel(id: string): Promise<AdminHotel | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const admin = createAdminClient();
  const { data: hotel, error } = await admin
    .from("hotels")
    .select("id, name, area_code, active, address, latitude, longitude, qr_code")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new HotelLoadError("hotels", error.code || "unknown");
  if (!hotel) return null;

  const [walk, guests] = await Promise.all([
    admin.from("venue_walk_times").select("venue_id", { count: "exact", head: true }).eq("hotel_id", id),
    admin.from("users").select("id", { count: "exact", head: true }).eq("current_hotel_id", id),
  ]);
  if (walk.error) throw new HotelLoadError("walk", walk.error.code || "unknown");
  if (guests.error) throw new HotelLoadError("users", guests.error.code || "unknown");

  return {
    id: hotel.id,
    name: hotel.name,
    areaCode: hotel.area_code,
    active: hotel.active,
    walkTimes: walk.count ?? 0,
    address: hotel.address,
    latitude: hotel.latitude,
    longitude: hotel.longitude,
    qrCode: hotel.qr_code,
    guests: guests.count ?? 0,
  };
}

/**
 * 로비 QR에 담는 주소: <APP_URL>/?h=<code>. 인쇄물은 배포 주소를 가리켜야 하므로 요청 주소가 아니라
 * 서버 환경변수 APP_URL(.env.example, 이메일 링크와 같은 값)을 쓴다. 없거나 http(s)가 아니면 null.
 */
export function lobbyEntryUrl(code: string): string | null {
  const base = process.env.APP_URL?.trim().replace(/\/+$/, "");
  if (!base) return null;
  let url: URL;
  try {
    url = new URL(`${base}/`);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  url.search = new URLSearchParams({ [HOTEL_QUERY_PARAM]: code }).toString();
  return url.toString();
}

export type LobbyQr = { url: string; matrix: QrMatrix };

/** 로비 QR 행렬. APP_URL이 없으면 null */
export function lobbyQr(code: string): LobbyQr | null {
  const url = lobbyEntryUrl(code);
  return url ? { url, matrix: qrMatrix(url) } : null;
}

/** RPC 결과 → 운영자 Action 결과 */
function toActionResult<T>(outcome: RpcOutcome<T>): OperatorActionResult<T> {
  if (outcome.ok) return { ok: true, data: outcome.data };
  return { ok: false, code: outcome.kind === "business" ? outcome.code : "SYSTEM" };
}

export type SaveHotelResult = { hotelId: string; created: boolean; guests: number };

/**
 * 숙소 만들기·고치기. 만들 때 로비 코드가 함께 생긴다. 피드의 숙소 캐시(master:hotels)를 바로 비운다.
 * 감사 로그: hotel.create / hotel.update, 대상 hotel, detail { active } — 이름·주소는 넣지 않는다
 */
export async function saveHotel(input: unknown): Promise<OperatorActionResult<SaveHotelResult>> {
  const parsed = hotelInput.safeParse(input);
  if (!parsed.success) return { ok: false, code: "INVALID_INPUT" };
  const h = parsed.data;
  const result = await runOperatorAction(
    { action: h.hotelId ? "hotel.update" : "hotel.create", targetType: "hotel", targetId: h.hotelId, detail: { active: h.active } },
    async ({ operatorId, admin }) =>
      toActionResult(
        await adminSaveHotel(admin, {
          p_operator: operatorId,
          p_name: h.name,
          p_area_code: h.areaCode,
          p_address: h.address,
          p_latitude: h.latitude,
          p_longitude: h.longitude,
          p_active: h.active,
          p_hotel_id: h.hotelId,
        }),
      ),
    (data) => ({ targetId: data.hotelId }),
  );
  // 이름·지역·숨김이 피드 머리("Near {hotel}")에 바로 보이도록
  if (result.ok) updateTag(MASTER_TAGS.hotels);
  return result;
}

/** 로비 코드 재발급. 이전에 인쇄한 로비 QR은 더 이상 숙소로 연결되지 않는다. 감사 로그: hotel.rotate_code */
export async function rotateHotelCode(input: unknown): Promise<OperatorActionResult<Record<string, never>>> {
  const parsed = z.object({ hotelId: z.uuid() }).safeParse(input);
  if (!parsed.success) return { ok: false, code: "INVALID_INPUT" };
  const { hotelId } = parsed.data;
  return runOperatorAction({ action: "hotel.rotate_code", targetType: "hotel", targetId: hotelId }, async ({ operatorId, admin }) => {
    const outcome = await adminRotateHotelCode(admin, { p_hotel_id: hotelId, p_operator: operatorId });
    return outcome.ok ? { ok: true, data: {} } : toActionResult(outcome);
  });
}
