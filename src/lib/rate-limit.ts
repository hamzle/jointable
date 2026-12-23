import "server-only";
// 서버 rate limit (06-backlog D-16: Postgres rate_limits 테이블 + hit_rate_limit, service role).
// 무차별 대입 가능 경로(QR 체크인, 체크인 코드, 직원 PIN, 운영자 2단계 인증)에서 RPC를 부르기 전에 확인한다(CLAUDE.md 9절, 01 G10).
// 키에는 개인정보를 넣지 않는다(UUID만).
import type { Db } from "@/lib/rpc/call";
import { hitRateLimit } from "@/lib/rpc/server";

export type RateLimitRule = { name: string; max: number; windowSeconds: number };

/** 규칙 값. 수치는 시작값이며 운영하며 조정한다(JT-405 예시: 1분 5회). */
export const RATE_LIMITS = {
  qrCheckIn: { name: "checkin:qr", max: 5, windowSeconds: 60 },
  codeCheckIn: { name: "checkin:code", max: 5, windowSeconds: 60 },
  // 운영자 2단계 인증 코드(JT-801). 6자리 TOTP라 5분에 5회로 묶는다
  adminMfa: { name: "admin:mfa", max: 5, windowSeconds: 300 },
  // 혜택 사용 처리의 직원 PIN(JT-407). 6자리라 사용자·장소별 5분 5회, 여러 계정을 막으려고 장소별 10분 30회를 함께 본다
  staffPin: { name: "benefit:pin", max: 5, windowSeconds: 300 },
  staffPinVenue: { name: "benefit:pin-venue", max: 30, windowSeconds: 600 },
  // 본인 인증 시작(JT-504). 세션마다 사업자 비용이 들 수 있어 사용자별 1시간 5회
  identityStart: { name: "identity:start", max: 5, windowSeconds: 3600 },
} as const satisfies Record<string, RateLimitRule>;

export type RateLimitDecision = { allowed: true } | { allowed: false; retryAfterSeconds: number } | { error: true };

/** 시도 한 번을 기록한다. 저장소 오류면 error(호출한 쪽이 막는다: 실패 시 거부). */
export async function consumeRateLimit(admin: Db, rule: RateLimitRule, ids: readonly string[]): Promise<RateLimitDecision> {
  const outcome = await hitRateLimit(admin, {
    p_key: [rule.name, ...ids].join(":"),
    p_max: rule.max,
    p_window_seconds: rule.windowSeconds,
  });
  if (!outcome.ok) return { error: true };
  return outcome.data.allowed ? { allowed: true } : { allowed: false, retryAfterSeconds: outcome.data.retry_after_seconds };
}
