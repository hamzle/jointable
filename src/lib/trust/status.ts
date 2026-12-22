import { canVerifyManually, isSocialPlatform } from "@/lib/social/url";
import { SOCIAL_PLATFORMS, type SocialPlatform } from "@/lib/social/schema";

/**
 * 신뢰 인증 화면(04 S6, JT-501)의 내 인증 상태.
 * 호스트 자격(BR, CLAUDE.md 8절): 인증된 SNS(verified_oauth/verified_manual) 또는 본인 인증(휴대폰·ID) 중 하나.
 * 주소만 입력한 계정(unverified)은 자격이 아니다. 최종 판단은 create_slot(is_trust_verified)이 한다.
 *
 * 수동 인증(JT-502, D-12): 계정마다 가장 최근 요청의 상태. 계정 ID가 요청 때와 다르면 그 요청은 보지 않는다.
 * 코드는 발급 후 7일 유효하고, 지나면 만료(expired)로 보여 주고 새 코드를 받게 한다.
 */
export const VERIFICATION_REJECT_REASONS = ["code_not_found", "account_not_found", "private_account", "other"] as const;
export type VerificationRejectReason = (typeof VERIFICATION_REJECT_REASONS)[number];

export type ManualVerification =
  /** 이 플랫폼은 운영자가 프로필을 열 수 없어 수동 인증이 없다(LINE, KakaoTalk, WeChat) */
  | { kind: "unavailable" }
  /** 요청한 적이 없거나 끝난 요청뿐(취소 등) */
  | { kind: "none" }
  /** 코드 발급됨(submitted=false) 또는 확인 요청함(submitted=true) */
  | { kind: "open"; requestId: string; code: string; expiresAt: string; submitted: boolean }
  | { kind: "rejected"; reason: VerificationRejectReason }
  | { kind: "expired" };

export type TrustAccount = { platform: SocialPlatform; handle: string; verified: boolean; manual: ManualVerification };
export type TrustSummary = { accounts: TrustAccount[]; phone: boolean; idDocument: boolean };

export type SocialLinkRow = { platform: string; handle: string; verification: string };
export type IdentityRow = { method: string };
export type VerificationRequestRow = {
  id: string;
  platform: string;
  handle: string;
  code: string;
  status: string;
  expires_at: string;
  reject_reason: string | null;
  created_at: string;
};

const VERIFIED: ReadonlySet<string> = new Set(["verified_oauth", "verified_manual"]);

function isRejectReason(value: string | null): value is VerificationRejectReason {
  return value !== null && (VERIFICATION_REJECT_REASONS as readonly string[]).includes(value);
}

function manualState(
  platform: SocialPlatform,
  handle: string,
  requests: readonly VerificationRequestRow[],
  now: Date,
): ManualVerification {
  if (!canVerifyManually(platform)) return { kind: "unavailable" };
  const latest = requests
    .filter((r) => r.platform === platform && r.handle === handle)
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0];
  if (!latest) return { kind: "none" };
  if (latest.status === "issued" || latest.status === "pending") {
    if (Date.parse(latest.expires_at) <= now.getTime()) return { kind: "expired" };
    return { kind: "open", requestId: latest.id, code: latest.code, expiresAt: latest.expires_at, submitted: latest.status === "pending" };
  }
  if (latest.status === "rejected" && isRejectReason(latest.reject_reason)) return { kind: "rejected", reason: latest.reject_reason };
  return { kind: "none" };
}

export function toTrustSummary(
  links: readonly SocialLinkRow[],
  identities: readonly IdentityRow[],
  requests: readonly VerificationRequestRow[] = [],
  now: Date = new Date(),
): TrustSummary {
  const accounts = links
    .flatMap((row): TrustAccount[] => {
      if (!isSocialPlatform(row.platform)) return [];
      const verified = VERIFIED.has(row.verification);
      return [
        {
          platform: row.platform,
          handle: row.handle,
          verified,
          manual: verified ? { kind: "none" } : manualState(row.platform, row.handle, requests, now),
        },
      ];
    })
    .sort((a, b) => SOCIAL_PLATFORMS.indexOf(a.platform) - SOCIAL_PLATFORMS.indexOf(b.platform));
  const methods = new Set(identities.map((row) => row.method));
  return { accounts, phone: methods.has("phone"), idDocument: methods.has("id_document") };
}

export function canHost(summary: Pick<TrustSummary, "accounts" | "phone" | "idDocument">): boolean {
  return summary.phone || summary.idDocument || summary.accounts.some((account) => account.verified);
}
