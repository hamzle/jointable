import "server-only";

import type { Db } from "@/lib/rpc/call";
import { toTrustStore, toTrustSummary, type TrustSummary } from "./status";

export class TrustLoadError extends Error {
  constructor(readonly code: string | undefined) {
    super("trust load failed");
  }
}

/** 최근 수동 인증 요청만 본다(계정마다 가장 최근 것을 쓴다) */
const REQUESTS_LIMIT = 50;

/** 내 SNS 연결, 본인 인증 결과, 수동 인증 요청(JT-502), 최근 신분증 인증 시도(JT-504), 점포(JT-312)(본인 행만, RLS). 필요한 칸만 읽는다 */
export async function loadTrust(db: Db, userId: string): Promise<TrustSummary> {
  const [links, identities, requests, idSessions, store] = await Promise.all([
    db.from("social_links").select("platform, handle, verification").eq("user_id", userId),
    db.from("identity_verifications").select("method").eq("user_id", userId),
    db
      .from("social_verification_requests")
      .select("id, platform, handle, code, status, expires_at, reject_reason, created_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(REQUESTS_LIMIT),
    db
      .from("identity_verification_sessions")
      .select("status")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(1),
    db
      .from("store_hosts")
      .select(
        "store_url, url_kind, venues!store_hosts_venue_id_fkey(name_ko, venue_type, area_code, address), partner:venues!store_hosts_partner_venue_id_fkey(name_ko, name_en)",
      )
      .eq("user_id", userId)
      .maybeSingle(),
  ]);
  if (links.error) throw new TrustLoadError(links.error.code);
  if (identities.error) throw new TrustLoadError(identities.error.code);
  if (requests.error) throw new TrustLoadError(requests.error.code);
  if (idSessions.error) throw new TrustLoadError(idSessions.error.code);
  if (store.error) throw new TrustLoadError(store.error.code);
  return toTrustSummary(
    links.data,
    identities.data,
    requests.data,
    new Date(),
    idSessions.data[0]?.status ?? null,
    toTrustStore(store.data),
  );
}
