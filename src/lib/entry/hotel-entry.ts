import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { hotelCodeSchema } from "./context";
import { log } from "@/lib/log";

export type HotelEntryResult =
  | { kind: "hotel"; hotelId: string; userUpdated: boolean }
  | { kind: "invalid" };

/**
 * 로비 QR 코드로 숙소를 찾는다(RLS: active 호텔만 보인다).
 * 로그인 사용자면 자기 행의 current_hotel_id를 바꾼다(authenticated에 허용된 컬럼 update, RLS로 본인 행만).
 * 사용자 세션 클라이언트로 동작하며 service role을 쓰지 않는다.
 */
export async function applyHotelEntry(
  supabase: SupabaseClient<Database>,
  rawCode: string | null,
): Promise<HotelEntryResult> {
  const code = hotelCodeSchema.safeParse(rawCode);
  if (!code.success) return { kind: "invalid" };

  const { data: hotel, error } = await supabase.from("hotels").select("id").eq("qr_code", code.data).maybeSingle();
  if (error) {
    // 코드 값은 남기지 않는다
    log.error("entry", "hotel lookup failed", { code: error.code });
    return { kind: "invalid" };
  }
  if (!hotel) return { kind: "invalid" };

  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) return { kind: "hotel", hotelId: hotel.id, userUpdated: false };

  const { error: updateError } = await supabase
    .from("users")
    .update({ current_hotel_id: hotel.id })
    .eq("id", userId);
  if (updateError) log.error("entry", "current_hotel_id update failed", { code: updateError.code });
  return { kind: "hotel", hotelId: hotel.id, userUpdated: !updateError };
}
