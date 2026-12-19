import "server-only";

import type { Db } from "@/lib/rpc/call";
import { toTrustSummary, type TrustSummary } from "./status";

export class TrustLoadError extends Error {
  constructor(readonly code: string | undefined) {
    super("trust load failed");
  }
}

/** 내 SNS 연결과 본인 인증 결과(본인 행만, RLS). 필요한 칸만 읽는다 */
export async function loadTrust(db: Db, userId: string): Promise<TrustSummary> {
  const [links, identities] = await Promise.all([
    db.from("social_links").select("platform, handle, verification").eq("user_id", userId),
    db.from("identity_verifications").select("method").eq("user_id", userId),
  ]);
  if (links.error) throw new TrustLoadError(links.error.code);
  if (identities.error) throw new TrustLoadError(identities.error.code);
  return toTrustSummary(links.data, identities.data);
}
