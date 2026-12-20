import "server-only";

import type { Db } from "@/lib/rpc/call";
import { getSlotSocialLinks } from "@/lib/rpc/user";
import type { SocialPlatform } from "@/lib/social/schema";
import { log } from "@/lib/log";

/**
 * 상세의 SNS 영역(04 S3, 01 BR-16). 타인 계정은 get_slot_social_links 결과만 쓴다(열람 규칙은 서버가 판단).
 * - 비로그인이면 서버 호출 없이 빈 값(계정 없이 배지만 보인다)
 * - hasLink는 내 계정이 하나라도 있는지(본인 행만 보이는 social_links RLS). 없으면 공개 토글을 비활성으로 둔다(G6)
 * 읽기에 실패해도 상세는 보여 주고 SNS 영역만 비운다.
 */
export type SocialAccount = { platform: SocialPlatform; handle: string; verified: boolean };
export type SlotSocial = {
  /** 참가자 user_id → 열람 가능한 계정 */
  accounts: Record<string, SocialAccount[]>;
  hasLink: boolean;
};

const VERIFIED: readonly string[] = ["verified_oauth", "verified_manual"];
const EMPTY: SlotSocial = { accounts: {}, hasLink: false };

export async function loadSlotSocial(db: Db, slotId: string): Promise<SlotSocial> {
  const { data: claims } = await db.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) return EMPTY;

  const [links, own] = await Promise.all([
    getSlotSocialLinks(db, { p_slot_id: slotId }),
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
  return { accounts, hasLink: (own.count ?? 0) > 0 };
}
