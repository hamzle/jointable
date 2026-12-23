import "server-only";
// SNS OAuth 제공자(D-6: X만, JT-503). OAuth 2.0 Authorization Code + PKCE(S256).
// 토큰은 저장하지 않는다: 사용자 이름을 읽고 바로 폐기(revoke)한다. 계정 ID·토큰은 로그에 남기지 않는다.
import { createHash, randomBytes } from "node:crypto";

import type { OAuthPlatform } from "./platforms";

export type OAuthClient = { clientId: string; clientSecret: string; redirectUri: string };

export type OAuthProvider = {
  /** 서버 전용 환경변수 이름(.env.example) */
  env: { clientId: string; clientSecret: string };
  authorizeUrl(client: OAuthClient, state: string, codeChallenge: string): string;
  /** 코드를 토큰으로 바꾸고 로그인한 계정의 사용자 이름을 돌려준다. 실패하면 OAuthProviderError */
  fetchUsername(client: OAuthClient, code: string, codeVerifier: string, fetchImpl?: typeof fetch): Promise<string>;
};

/** 제공자 응답 실패. step·status만 담는다(본문에는 계정 정보가 있을 수 있어 담지 않는다) */
export class OAuthProviderError extends Error {
  constructor(
    readonly step: "token" | "profile",
    readonly status: number,
  ) {
    super(`oauth ${step} failed (${status})`);
    this.name = "OAuthProviderError";
  }
}

const X_API = "https://api.x.com/2";

function basicAuth(client: OAuthClient): string {
  return `Basic ${Buffer.from(`${encodeURIComponent(client.clientId)}:${encodeURIComponent(client.clientSecret)}`).toString("base64")}`;
}

const x: OAuthProvider = {
  env: { clientId: "X_CLIENT_ID", clientSecret: "X_CLIENT_SECRET" },
  authorizeUrl(client, state, codeChallenge) {
    const url = new URL("https://x.com/i/oauth2/authorize");
    url.search = new URLSearchParams({
      response_type: "code",
      client_id: client.clientId,
      redirect_uri: client.redirectUri,
      // GET /2/users/me에 필요한 최소 범위. 게시·읽기 권한은 받지 않는다
      scope: "users.read tweet.read",
      state,
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
    }).toString();
    return url.toString();
  },
  async fetchUsername(client, code, codeVerifier, fetchImpl = fetch) {
    const tokenResponse = await fetchImpl(`${X_API}/oauth2/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: basicAuth(client) },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: client.redirectUri,
        code_verifier: codeVerifier,
      }),
      cache: "no-store",
    });
    if (!tokenResponse.ok) throw new OAuthProviderError("token", tokenResponse.status);
    const token: unknown = await tokenResponse.json();
    const accessToken =
      typeof token === "object" && token !== null && "access_token" in token && typeof token.access_token === "string"
        ? token.access_token
        : null;
    if (!accessToken) throw new OAuthProviderError("token", tokenResponse.status);

    try {
      const meResponse = await fetchImpl(`${X_API}/users/me`, {
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: "no-store",
      });
      if (!meResponse.ok) throw new OAuthProviderError("profile", meResponse.status);
      const me: unknown = await meResponse.json();
      const data = typeof me === "object" && me !== null && "data" in me ? me.data : null;
      const username =
        typeof data === "object" && data !== null && "username" in data && typeof data.username === "string" ? data.username : null;
      if (!username) throw new OAuthProviderError("profile", meResponse.status);
      return username;
    } finally {
      // 토큰은 더 쓰지 않는다. 폐기 실패는 인증 결과에 영향을 주지 않는다(토큰은 곧 만료된다)
      await fetchImpl(`${X_API}/oauth2/revoke`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: basicAuth(client) },
        body: new URLSearchParams({ token: accessToken, token_type_hint: "access_token" }),
        cache: "no-store",
      }).catch(() => undefined);
    }
  },
};

export const OAUTH_PROVIDERS: Record<OAuthPlatform, OAuthProvider> = { x };

/** 설정이 모두 있을 때만 클라이언트 정보를 돌려준다. 없으면 그 플랫폼은 OAuth 버튼을 보이지 않는다(수동 확인만) */
export function oauthClient(platform: OAuthPlatform): OAuthClient | null {
  const provider = OAUTH_PROVIDERS[platform];
  const clientId = process.env[provider.env.clientId];
  const clientSecret = process.env[provider.env.clientSecret];
  const appUrl = process.env.APP_URL?.replace(/\/+$/, "");
  if (!clientId || !clientSecret || !appUrl) return null;
  return { clientId, clientSecret, redirectUri: `${appUrl}/api/social/oauth/${platform}/callback` };
}

const base64url = (bytes: Buffer) => bytes.toString("base64url");

/** state와 PKCE 검증값(43자 이상). challenge = BASE64URL(SHA256(verifier)) */
export function newOAuthState(): { state: string; codeVerifier: string; codeChallenge: string } {
  const codeVerifier = base64url(randomBytes(32));
  return {
    state: base64url(randomBytes(32)),
    codeVerifier,
    codeChallenge: base64url(createHash("sha256").update(codeVerifier).digest()),
  };
}
