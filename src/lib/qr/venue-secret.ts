import "server-only";
// venue_secrets.qr_secret 조회. 비밀 테이블이므로 service role로만 읽는다(CLAUDE.md 6·9절).
// 값은 로그에 남기지 않는다.
import { createAdminClient } from "@/lib/supabase/admin";
import { verifyVenuePayload, type VenueQrResult } from "./payload";

export class VenueSecretError extends Error {
  constructor() {
    super("Failed to load venue QR secret");
    this.name = "VenueSecretError";
  }
}

export async function loadVenueQrSecret(venueId: string): Promise<string | null> {
  const { data, error } = await createAdminClient()
    .from("venue_secrets")
    .select("qr_secret")
    .eq("venue_id", venueId)
    .maybeSingle();
  // DB 오류 원문(쿼리·값)은 바깥으로 내보내지 않는다.
  if (error) throw new VenueSecretError();
  return data?.qr_secret ?? null;
}

/** 스캔한 QR 문자열을 검증한다. 성공하면 장소 ID. JT-403 Route Handler에서 쓴다. */
export function verifyVenueQr(payload: string): Promise<VenueQrResult> {
  return verifyVenuePayload(payload, loadVenueQrSecret);
}

/**
 * 직원 PIN을 설정한 장소 id(운영자 화면, JT-807). 해시 값은 읽지 않고 있는지만 본다.
 * venue_secrets를 읽는 곳을 이 파일 하나로 모은다(tests/supabase-boundary).
 */
export async function loadStaffPinVenueIds(venueIds: string[]): Promise<Set<string>> {
  if (venueIds.length === 0) return new Set();
  const { data, error } = await createAdminClient()
    .from("venue_secrets")
    .select("venue_id")
    .in("venue_id", venueIds)
    .not("staff_pin_hash", "is", null);
  if (error) throw new VenueSecretError();
  return new Set(data.map((row) => row.venue_id));
}
