import { z } from "zod";

/**
 * 로그인·온보딩 왕복 동안 보존하는 "원래 하려던 동작"(04 1절).
 * 클라이언트가 쿠키에 쓰고, 로그인 후 서버가 읽어 **다시 검증한 뒤** 실행한다(JT-102).
 * 쿠키 값은 사용자가 바꿀 수 있으므로 권한 판단에 쓰지 않는다.
 */
export const INTENT_COOKIE = "jt_intent";
const INTENT_MAX_AGE_SECONDS = 30 * 60;

// 로그인 후 돌아갈 수 있는 보호 화면(탭 + 신뢰 인증 화면 JT-501)
export const PROTECTED_TAB_PATHS = ["/my", "/notifications", "/me", "/me/trust", "/me/blocks"] as const;

export const intentSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("navigate"), to: z.enum(PROTECTED_TAB_PATHS) }),
  z.object({ kind: z.literal("join"), slotId: z.guid() }),
  z.object({ kind: z.literal("create") }),
]);
export type Intent = z.infer<typeof intentSchema>;

export function serializeIntent(intent: Intent): string {
  return encodeURIComponent(JSON.stringify(intentSchema.parse(intent)));
}

export function parseIntent(raw: string | undefined | null): Intent | null {
  if (!raw) return null;
  try {
    const parsed = intentSchema.safeParse(JSON.parse(decodeURIComponent(raw)));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** 브라우저에서 의도를 저장한다. 30분 뒤 사라진다. */
export function saveIntent(intent: Intent): void {
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${INTENT_COOKIE}=${serializeIntent(intent)}; Path=/; Max-Age=${INTENT_MAX_AGE_SECONDS}; SameSite=Lax${secure}`;
}

/** 브라우저에 남아 있는 의도를 읽는다(표시용). 권한 판단에 쓰지 않는다. */
export function readIntent(): Intent | null {
  const raw = document.cookie
    .split("; ")
    .find((part) => part.startsWith(`${INTENT_COOKIE}=`))
    ?.slice(INTENT_COOKIE.length + 1);
  return parseIntent(raw);
}

/** 브라우저에서 의도를 지운다. */
export function clearIntent(): void {
  document.cookie = `${INTENT_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`;
}
