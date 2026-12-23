import "server-only";
// Veriff 본인 인증(JT-504, D-5). 세션 만들기(POST /v1/sessions)와 결정 웹훅 검증.
// 웹훅 본문에는 이름·생년월일·문서 번호 같은 원본 정보가 있다. 세션 id와 상태만 꺼내고 나머지는 읽지도 남기지도 않는다.
// 비밀값(API 키, 공유 비밀값)은 서버 전용 환경변수다(.env.example). 로그에는 단계·HTTP 상태만 남긴다.
import { createHmac, timingSafeEqual } from "node:crypto";

export const VERIFF_PROVIDER = "veriff";

/** 웹훅이 알려 줄 수 있는 결정 상태(DB record_identity_decision과 같은 목록) */
export const IDENTITY_DECISIONS = ["approved", "declined", "resubmission_requested", "review", "expired", "abandoned"] as const;
export type IdentityDecision = (typeof IDENTITY_DECISIONS)[number];

export type VeriffConfig = { apiKey: string; sharedSecret: string; baseUrl: string; appUrl: string };

/** 값이 하나라도 없으면 null: 화면에 본인 인증 버튼을 보이지 않고 웹훅은 503 */
export function veriffConfig(): VeriffConfig | null {
  const apiKey = process.env.VERIFF_API_KEY;
  const sharedSecret = process.env.VERIFF_SHARED_SECRET;
  const baseUrl = process.env.VERIFF_BASE_URL?.replace(/\/+$/, "");
  const appUrl = process.env.APP_URL?.replace(/\/+$/, "");
  if (!apiKey || !sharedSecret || !baseUrl || !appUrl) return null;
  return { apiKey, sharedSecret, baseUrl, appUrl };
}

export class VeriffError extends Error {
  constructor(readonly status: number) {
    super(`veriff session failed (${status})`);
    this.name = "VeriffError";
  }
}

/**
 * 세션을 만든다. 사람 정보(이름 등)는 보내지 않는다: 사용자가 Veriff 화면에서 직접 찍는다.
 * 끝나면 Veriff가 사용자를 callback(신뢰 인증 화면)으로 돌려보낸다. 결과는 웹훅으로 따로 온다.
 */
export async function createVeriffSession(
  config: VeriffConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<{ id: string; url: string }> {
  const response = await fetchImpl(`${config.baseUrl}/v1/sessions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-AUTH-CLIENT": config.apiKey },
    body: JSON.stringify({ verification: { callback: `${config.appUrl}/me/trust?identity=submitted` } }),
    cache: "no-store",
  });
  if (!response.ok) throw new VeriffError(response.status);
  const body: unknown = await response.json();
  const verification = typeof body === "object" && body !== null && "verification" in body ? body.verification : null;
  if (typeof verification !== "object" || verification === null) throw new VeriffError(response.status);
  const { id, url } = verification as Record<string, unknown>;
  if (typeof id !== "string" || id === "" || typeof url !== "string" || !url.startsWith("https://")) {
    throw new VeriffError(response.status);
  }
  return { id, url };
}

/** X-HMAC-SIGNATURE: 원본 본문 바이트의 HMAC-SHA256(공유 비밀값), 소문자 hex. 상수 시간 비교 */
export function verifyVeriffSignature(rawBody: string, signature: string | null, sharedSecret: string): boolean {
  if (!signature || !/^[0-9a-fA-F]{64}$/.test(signature)) return false;
  const expected = createHmac("sha256", sharedSecret).update(rawBody, "utf8").digest();
  return timingSafeEqual(expected, Buffer.from(signature.toLowerCase(), "hex"));
}

/** 결정 웹훅에서 세션 id와 상태만 꺼낸다. 모양이 다르거나 모르는 상태면 null */
export function parseVeriffDecision(rawBody: string): { sessionId: string; status: IdentityDecision } | null {
  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return null;
  }
  const verification = typeof body === "object" && body !== null && "verification" in body ? body.verification : null;
  if (typeof verification !== "object" || verification === null) return null;
  const { id, status } = verification as Record<string, unknown>;
  if (typeof id !== "string" || id === "" || id.length > 200) return null;
  if (typeof status !== "string" || !(IDENTITY_DECISIONS as readonly string[]).includes(status)) return null;
  return { sessionId: id, status: status as IdentityDecision };
}
