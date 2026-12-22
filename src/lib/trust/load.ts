import "server-only";

import type { Db } from "@/lib/rpc/call";
import { toTrustSummary, type TrustSummary } from "./status";

export class TrustLoadError extends Error {
  constructor(readonly code: string | undefined) {
    super("trust load failed");
  }
}

/** 최근 수동 인증 요청만 본다(계정마다 가장 최근 것을 쓴다) */
const REQUESTS_LIMIT = 50;

/** 내 SNS 연결, 본인 인증 결과, 수동 인증 요청(JT-502)(본인 행만, RLS). 필요한 칸만 읽는다 */
export async function loadTrust(db: Db, userId: string): Promise<TrustSummary> {
  const [links, identities, requests] = await Promise.all([
    db.from("social_links").select("platform, handle, verification").eq("user_id", userId),
    db.from("identity_verifications").select("method").eq("user_id", userId),
    db
      .from("social_verification_requests")
      .select("id, platform, handle, code, status, expires_at, reject_reason, created_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(REQUESTS_LIMIT),
  ]);
  if (links.error) throw new TrustLoadError(links.error.code);
  if (identities.error) throw new TrustLoadError(identities.error.code);
  if (requests.error) throw new TrustLoadError(requests.error.code);
  return toTrustSummary(links.data, identities.data, requests.data);
}
