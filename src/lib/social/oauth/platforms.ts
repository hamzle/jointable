import type { SocialPlatform } from "@/lib/social/schema";

/**
 * OAuth로 인증할 수 있는 SNS 플랫폼(D-6, JT-503). DB의 oauth_verification_platforms()와 같은 목록이다
 * (tests/social-oauth.test.ts가 마이그레이션과 대조한다). 나머지 플랫폼은 운영자 수동 확인(JT-502)만 있다.
 */
export const OAUTH_PLATFORMS = ["x"] as const satisfies readonly SocialPlatform[];
export type OAuthPlatform = (typeof OAUTH_PLATFORMS)[number];

export function isOAuthPlatform(value: string): value is OAuthPlatform {
  return (OAUTH_PLATFORMS as readonly string[]).includes(value);
}

/** 인증을 마친 뒤 /me/trust?oauth=<결과>로 돌아온다. 화면은 이 값으로 안내 문구를 고른다 */
export const OAUTH_RESULTS = ["verified", "mismatch", "cancelled", "failed"] as const;
export type OAuthResult = (typeof OAUTH_RESULTS)[number];

export function parseOAuthResult(value: string | string[] | undefined): OAuthResult | null {
  return typeof value === "string" && (OAUTH_RESULTS as readonly string[]).includes(value) ? (value as OAuthResult) : null;
}
