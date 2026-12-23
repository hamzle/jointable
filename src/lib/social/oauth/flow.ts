import "server-only";
// SNS OAuth 인증 흐름(JT-503, D-6). 저장된 계정 줄의 "Verify with X" → start → 제공자 → callback → /me/trust?oauth=<결과>.
// state·PKCE 검증값·시작한 사용자는 httpOnly 쿠키(10분)에 두고, 콜백에서 지운다.
// 콜백은 로그인 세션의 사용자가 시작한 사용자와 같은지, state가 맞는지 확인한 뒤에만 제공자에 코드를 보낸다.
// 계정 ID 비교와 인증 기록은 verify_social_oauth(service role)가 한 트랜잭션에서 한다.
import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";

import { log } from "@/lib/log";
import { verifySocialOAuth } from "@/lib/rpc/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { isOAuthPlatform, type OAuthPlatform, type OAuthResult } from "./platforms";
import { newOAuthState, OAUTH_PROVIDERS, oauthClient, OAuthProviderError } from "./providers";

export const OAUTH_COOKIE = "jt_social_oauth";
const COOKIE_MAX_AGE = 600;
const TRUST_PATH = "/me/trust";

type Pending = { platform: OAuthPlatform; state: string; codeVerifier: string; userId: string };

function encodePending(pending: Pending): string {
  return Buffer.from(JSON.stringify(pending)).toString("base64url");
}

function decodePending(raw: string | undefined): Pending | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
    if (typeof value !== "object" || value === null) return null;
    const { platform, state, codeVerifier, userId } = value as Record<string, unknown>;
    if (typeof platform !== "string" || !isOAuthPlatform(platform)) return null;
    if (typeof state !== "string" || typeof codeVerifier !== "string" || typeof userId !== "string") return null;
    return { platform, state, codeVerifier, userId };
  } catch {
    return null;
  }
}

function sameString(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function cookiePath(platform: string) {
  return `/api/social/oauth/${platform}`;
}

function noStore(response: NextResponse): NextResponse {
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

function backToTrust(request: NextRequest, result: OAuthResult | null, platform: string): NextResponse {
  const target = new URL(TRUST_PATH, request.nextUrl.origin);
  if (result) target.searchParams.set("oauth", result);
  const response = noStore(NextResponse.redirect(target, 303));
  response.cookies.set(OAUTH_COOKIE, "", { path: cookiePath(platform), maxAge: 0 });
  return response;
}

async function sessionUserId(): Promise<string | null> {
  const db = await createClient();
  const { data } = await db.auth.getClaims();
  return data?.claims.sub ?? null;
}

/** GET /api/social/oauth/[platform]/start: 로그인한 사용자만. 설정이 없으면 수동 확인만 쓰도록 실패로 돌려보낸다 */
export async function startOAuth(request: NextRequest, platform: string): Promise<NextResponse> {
  if (!isOAuthPlatform(platform)) return noStore(NextResponse.json({ ok: false }, { status: 404 }));
  const client = oauthClient(platform);
  if (!client) {
    log.warn("social-oauth", "not configured", { step: "start" });
    return backToTrust(request, "failed", platform);
  }
  const userId = await sessionUserId();
  if (!userId) return backToTrust(request, null, platform);

  const { state, codeVerifier, codeChallenge } = newOAuthState();
  const response = noStore(NextResponse.redirect(OAUTH_PROVIDERS[platform].authorizeUrl(client, state, codeChallenge), 303));
  response.cookies.set(OAUTH_COOKIE, encodePending({ platform, state, codeVerifier, userId }), {
    httpOnly: true,
    secure: request.nextUrl.protocol === "https:",
    sameSite: "lax",
    path: cookiePath(platform),
    maxAge: COOKIE_MAX_AGE,
  });
  return response;
}

/** GET /api/social/oauth/[platform]/callback: state·사용자 확인 → 사용자 이름 조회 → verify_social_oauth */
export async function finishOAuth(
  request: NextRequest,
  platform: string,
  fetchImpl: typeof fetch = fetch,
): Promise<NextResponse> {
  if (!isOAuthPlatform(platform)) return noStore(NextResponse.json({ ok: false }, { status: 404 }));
  const { searchParams } = request.nextUrl;
  const pending = decodePending(request.cookies.get(OAUTH_COOKIE)?.value);
  const state = searchParams.get("state");
  if (!pending || pending.platform !== platform || !state || !sameString(pending.state, state)) {
    log.warn("social-oauth", "state mismatch", { step: "callback" });
    return backToTrust(request, "failed", platform);
  }
  // 사용자가 제공자 화면에서 취소했다
  if (searchParams.has("error")) return backToTrust(request, "cancelled", platform);
  const code = searchParams.get("code");
  const client = oauthClient(platform);
  if (!code || !client) return backToTrust(request, "failed", platform);

  const userId = await sessionUserId();
  if (!userId || userId !== pending.userId) {
    log.warn("social-oauth", "session changed", { step: "callback" });
    return backToTrust(request, "failed", platform);
  }

  let username: string;
  try {
    username = await OAUTH_PROVIDERS[platform].fetchUsername(client, code, pending.codeVerifier, fetchImpl);
  } catch (error) {
    if (error instanceof OAuthProviderError) {
      log.warn("social-oauth", "provider failed", { step: error.step, status: error.status });
    } else {
      log.error("social-oauth", "provider threw", { kind: "thrown", name: error instanceof Error ? error.name : undefined });
    }
    return backToTrust(request, "failed", platform);
  }

  const outcome = await verifySocialOAuth(createAdminClient(), { p_user_id: userId, p_platform: platform, p_handle: username });
  if (outcome.ok) return backToTrust(request, "verified", platform);
  if (outcome.kind === "business" && outcome.code === "ACCOUNT_MISMATCH") return backToTrust(request, "mismatch", platform);
  // 이미 인증됐으면 화면이 Verified로 보여 준다
  if (outcome.kind === "business" && outcome.code === "ALREADY_VERIFIED") return backToTrust(request, "verified", platform);
  log.warn("social-oauth", "verify failed", { code: outcome.kind === "business" ? outcome.code : "system" });
  return backToTrust(request, "failed", platform);
}
