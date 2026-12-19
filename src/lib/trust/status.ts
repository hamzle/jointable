import { isSocialPlatform } from "@/lib/social/url";
import { SOCIAL_PLATFORMS, type SocialPlatform } from "@/lib/social/schema";

/**
 * 신뢰 인증 화면(04 S6, JT-501)의 내 인증 상태.
 * 호스트 자격(BR, CLAUDE.md 8절): 인증된 SNS(verified_oauth/verified_manual) 또는 본인 인증(휴대폰·ID) 중 하나.
 * 주소만 입력한 계정(unverified)은 자격이 아니다. 최종 판단은 create_slot(is_trust_verified)이 한다.
 */
export type TrustAccount = { platform: SocialPlatform; handle: string; verified: boolean };
export type TrustSummary = { accounts: TrustAccount[]; phone: boolean; idDocument: boolean };

export type SocialLinkRow = { platform: string; handle: string; verification: string };
export type IdentityRow = { method: string };

const VERIFIED: ReadonlySet<string> = new Set(["verified_oauth", "verified_manual"]);

export function toTrustSummary(links: readonly SocialLinkRow[], identities: readonly IdentityRow[]): TrustSummary {
  const accounts = links
    .flatMap((row): TrustAccount[] =>
      isSocialPlatform(row.platform)
        ? [{ platform: row.platform, handle: row.handle, verified: VERIFIED.has(row.verification) }]
        : [],
    )
    .sort((a, b) => SOCIAL_PLATFORMS.indexOf(a.platform) - SOCIAL_PLATFORMS.indexOf(b.platform));
  const methods = new Set(identities.map((row) => row.method));
  return { accounts, phone: methods.has("phone"), idDocument: methods.has("id_document") };
}

export function canHost(summary: TrustSummary): boolean {
  return summary.phone || summary.idDocument || summary.accounts.some((account) => account.verified);
}
