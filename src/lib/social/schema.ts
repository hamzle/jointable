import { z } from "zod";

/**
 * SNS 계정 연결 입력(02 2.5). 플랫폼과 계정 ID 형식은 upsert_social_link·social_links CHECK와 같다.
 * URL은 저장하지 않는다. 링크는 앱이 플랫폼별로 만든다(JT-211).
 */
export const SOCIAL_PLATFORMS = [
  "instagram", "facebook", "x", "threads", "tiktok", "line", "kakaotalk", "wechat",
] as const;
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];

/** 앞뒤 공백과 맨 앞 @ 하나를 뗀다(서버와 같은 규칙) */
export function normalizeHandle(raw: string): string {
  return raw.trim().replace(/^@/, "");
}

export const HANDLE_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;

export const socialLinkSchema = z.object({
  platform: z.enum(SOCIAL_PLATFORMS, { error: "UNSUPPORTED_PLATFORM" }),
  handle: z.string().transform(normalizeHandle).pipe(z.string().regex(HANDLE_PATTERN, { error: "INVALID_HANDLE" })),
  consent: z.literal(true, { error: "CONSENT_REQUIRED" }),
});
export type SocialLinkInput = z.infer<typeof socialLinkSchema>;
