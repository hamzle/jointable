/**
 * Supabase Auth 오류를 사용자 문구 키로 바꾼다. 서버 메시지는 문구에 넣지 않는다.
 * 무차별 대입 제한은 Supabase Auth의 기본 rate limit(IP당)을 쓴다. 그래서 OTP 확인은
 * 브라우저에서 직접 부른다(서버에서 부르면 모든 사용자가 서버 IP 하나로 묶인다).
 */
export type AuthErrorKey = "rateLimited" | "invalidCode" | "invalidEmail" | "generic";

export function authErrorKey(error: { status?: number; code?: string } | null | undefined): AuthErrorKey {
  if (!error) return "generic";
  if (error.status === 429 || error.code?.startsWith("over_")) return "rateLimited";
  if (error.code === "otp_expired" || error.code === "otp_disabled" || error.status === 403) return "invalidCode";
  if (error.code === "email_address_invalid" || error.code === "validation_failed") return "invalidEmail";
  return "generic";
}
