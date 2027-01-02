import "server-only";

import { needsLegalConsent } from "@/lib/legal/version";
import type { Db } from "@/lib/rpc/call";

/**
 * "Host a table" 진입 판단(04 S4 게이트, 01 BR-15). 화면 표시용이며 최종 판단은 create_slot이 한다.
 * - 호스트 자격(D-21, JT-310·312): social_links 행(미인증 포함), identity_verifications 본인 행, store_hosts 본인 행(모두 본인 행만 보이는 RLS).
 *   DB의 can_host와 같은 기준이다. 인증 여부는 배지로만 쓴다
 * - 게이트는 카테고리 값으로 정한다: 활성 카테고리 중 host_trust_required=false가 하나라도 있으면 막지 않는다
 *   (그 카테고리는 인증 없이 개설할 수 있으므로). 카테고리 이름으로 분기하지 않는다
 * - 정지된 사용자(users.is_suspended, JT-803)는 restricted: 온보딩 시트 대신 일반 안내를 보인다(정지라는 말은 쓰지 않는다).
 *   서버는 같은 경우를 PROFILE_INCOMPLETE로 막는다(01 2.5)
 * 조회에 실패하면 HostAccessError를 던지고 화면은 오류 상태(다시 시도)를 보인다.
 */
export type HostAccess =
  | { kind: "signedOut" }
  | { kind: "onboarding" }
  | { kind: "consent" }
  | { kind: "restricted" }
  | { kind: "gate" }
  | { kind: "ready"; userId: string };

export class HostAccessError extends Error {
  constructor(readonly step: string, readonly code: string | undefined) {
    super(`host access ${step} failed`);
  }
}

export async function loadHostAccess(db: Db): Promise<HostAccess> {
  const { data: claims } = await db.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) return { kind: "signedOut" };

  const [profile, links, identities, store, openCategories] = await Promise.all([
    db.from("users").select("is_onboarded, is_suspended, legal_version").eq("id", userId).maybeSingle(),
    db
      .from("social_links")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId),
    db.from("identity_verifications").select("id", { count: "exact", head: true }).eq("user_id", userId),
    db.from("store_hosts").select("user_id", { count: "exact", head: true }).eq("user_id", userId),
    db
      .from("activity_categories")
      .select("code", { count: "exact", head: true })
      .eq("enabled", true)
      .eq("host_trust_required", false),
  ]);
  if (profile.error) throw new HostAccessError("profile", profile.error.code);
  if (links.error) throw new HostAccessError("social", links.error.code);
  if (identities.error) throw new HostAccessError("identity", identities.error.code);
  if (store.error) throw new HostAccessError("store", store.error.code);
  if (openCategories.error) throw new HostAccessError("categories", openCategories.error.code);

  if (!profile.data?.is_onboarded) return { kind: "onboarding" };
  if (profile.data.is_suspended) return { kind: "restricted" };
  // 바뀐 약관에 다시 동의해야 한다(create_slot·request_venue_slot은 TERMS_UPDATED로 막는다)
  if (needsLegalConsent(profile.data)) return { kind: "consent" };
  const qualified = (links.count ?? 0) > 0 || (identities.count ?? 0) > 0 || (store.count ?? 0) > 0;
  return qualified || (openCategories.count ?? 0) > 0 ? { kind: "ready", userId } : { kind: "gate" };
}
