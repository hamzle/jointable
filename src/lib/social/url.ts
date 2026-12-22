import { HANDLE_PATTERN, SOCIAL_PLATFORMS, type SocialPlatform } from "./schema";

/**
 * SNS 계정의 열람 방법(04 S3, 02 2.8). URL은 DB에 저장하지 않고 플랫폼과 계정 ID로 여기서 만든다.
 * LINE·KakaoTalk·WeChat은 계정 ID만으로 공개 프로필 URL을 만들 수 없어 ID 복사로 대체한다(06 7절 I-9).
 * 형식이 맞지 않는 계정 ID나 모르는 플랫폼은 null(링크를 만들지 않는다).
 */
export type SocialLinkTarget = { kind: "url"; url: string } | { kind: "copy"; handle: string };

const PROFILE_URL: Record<SocialPlatform, ((handle: string) => string) | null> = {
  instagram: (h) => `https://www.instagram.com/${h}/`,
  facebook: (h) => `https://www.facebook.com/${h}`,
  x: (h) => `https://x.com/${h}`,
  threads: (h) => `https://www.threads.com/@${h}`,
  tiktok: (h) => `https://www.tiktok.com/@${h}`,
  line: null,
  kakaotalk: null,
  wechat: null,
};

export function isSocialPlatform(value: string): value is SocialPlatform {
  return (SOCIAL_PLATFORMS as readonly string[]).includes(value);
}

export function socialLinkTarget(platform: string, handle: string): SocialLinkTarget | null {
  if (!isSocialPlatform(platform) || !HANDLE_PATTERN.test(handle)) return null;
  const build = PROFILE_URL[platform];
  return build ? { kind: "url", url: build(encodeURIComponent(handle)) } : { kind: "copy", handle };
}

/**
 * 운영자가 소개란을 열어 볼 수 있는(공개 프로필 주소가 있는) 플랫폼만 수동 인증할 수 있다(D-12, JT-502).
 * DB의 manual_verification_platforms()와 같은 목록이다(tests/social-url.test.ts가 마이그레이션과 대조한다).
 */
export function canVerifyManually(platform: SocialPlatform): boolean {
  return PROFILE_URL[platform] !== null;
}
