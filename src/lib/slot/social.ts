import "server-only";

import type { Db } from "@/lib/rpc/call";
import { getSlotHostStore, getSlotSocialLinks } from "@/lib/rpc/user";
import type { SocialPlatform } from "@/lib/social/schema";
import type { StoreUrlKind } from "@/lib/store/url";
import { log } from "@/lib/log";

/**
 * 상세의 SNS 영역(04 S3, 01 BR-16). 타인 계정은 get_slot_social_links 결과만 쓴다(열람 규칙은 서버가 판단).
 * - 비로그인이면 서버 호출 없이 빈 값(계정 없이 배지만 보인다)
 * - hasLink는 내 계정이 하나라도 있는지(본인 행만 보이는 social_links RLS). 없으면 공개 토글을 비활성으로 둔다(G6)
 * - 호스트가 점포 호스트면 점포 이름·주소(get_slot_host_store, JT-312). 같은 시트에 SNS 계정과 함께 보인다
 * 읽기에 실패해도 상세는 보여 주고 SNS 영역만 비운다.
 */
export type SocialAccount = { platform: SocialPlatform; handle: string; verified: boolean };
export type HostStore = { name: string; url: string; kind: StoreUrlKind };
export type SlotSocial = {
  /** 참가자 user_id → 열람 가능한 계정 */
  accounts: Record<string, SocialAccount[]>;
  hasLink: boolean;
  /** 호스트 user_id → 점포(호스트가 점포 호스트일 때만) */
  stores?: Record<string, HostStore>;
};

const VERIFIED: readonly string[] = ["verified_oauth", "verified_manual"];
const EMPTY: SlotSocial = { accounts: {}, hasLink: false };

export async function loadSlotSocial(db: Db, slotId: string): Promise<SlotSocial> {
  const { data: claims } = await db.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) return EMPTY;

  const [links, store, own] = await Promise.all([
    getSlotSocialLinks(db, { p_slot_id: slotId }),
    getSlotHostStore(db, { p_slot_id: slotId }),
    db.from("social_links").select("platform", { count: "exact", head: true }).eq("user_id", userId),
  ]);
  if (own.error) log.error("slot", "own social lookup failed", { code: own.error.code });

  const accounts: Record<string, SocialAccount[]> = {};
  if (links.ok) {
    for (const row of links.data) {
      (accounts[row.out_user_id] ??= []).push({
        platform: row.out_platform,
        handle: row.out_handle,
        verified: VERIFIED.includes(row.out_verification),
      });
    }
  }
  const stores: Record<string, HostStore> = {};
  if (store.ok) {
    for (const row of store.data) stores[row.out_user_id] = { name: row.out_name, url: row.out_url, kind: row.out_kind };
  }
  return { accounts, hasLink: (own.count ?? 0) > 0, stores };
}
