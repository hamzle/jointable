import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const getClaims = vi.hoisted(() => vi.fn());
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getClaims } }) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc }) }));

import { finishOAuth, OAUTH_COOKIE, startOAuth } from "@/lib/social/oauth/flow";
import { OAUTH_PLATFORMS, parseOAuthResult } from "@/lib/social/oauth/platforms";
import { newOAuthState, OAUTH_PROVIDERS, oauthClient, OAuthProviderError } from "@/lib/social/oauth/providers";
import { logged } from "./support/log";

const ORIGIN = "https://jointable.test";
const USER = "00000000-0000-4000-a000-00000000000a";
const OTHER = "00000000-0000-4000-a000-00000000000b";
const ENV = { X_CLIENT_ID: "client-id", X_CLIENT_SECRET: "client-secret", APP_URL: `${ORIGIN}/` };

beforeEach(() => {
  for (const [k, v] of Object.entries(ENV)) vi.stubEnv(k, v);
  getClaims.mockReset().mockResolvedValue({ data: { claims: { sub: USER } } });
  rpc.mockReset().mockResolvedValue({ data: { ok: true }, error: null });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** 토큰 교환, 사용자 조회, 폐기 순서로 응답하는 가짜 fetch */
function fakeX({ token = json({ access_token: "token-123" }), me = json({ data: { id: "1", username: "Anna_KR" } }) } = {}) {
  return vi.fn<typeof fetch>(async (input) => {
    const url = String(input);
    if (url.endsWith("/oauth2/token")) return token;
    if (url.endsWith("/users/me")) return me;
    if (url.endsWith("/oauth2/revoke")) return json({ revoked: true });
    throw new Error(`unexpected ${url}`);
  });
}

/** start를 거쳐 쿠키와 state를 얻는다 */
async function started() {
  const response = await startOAuth(new NextRequest(`${ORIGIN}/api/social/oauth/x/start`), "x");
  const cookie = response.cookies.get(OAUTH_COOKIE);
  const state = new URL(response.headers.get("location") ?? "").searchParams.get("state") ?? "";
  return { response, cookie, state };
}

function callback(query: string, cookieValue?: string) {
  const request = new NextRequest(`${ORIGIN}/api/social/oauth/x/callback?${query}`);
  if (cookieValue) request.cookies.set(OAUTH_COOKIE, cookieValue);
  return request;
}

describe("OAuth platforms (D-6)", () => {
  it("matches oauth_verification_platforms() in the migration", () => {
    const sql = readFileSync(join(__dirname, "..", "supabase", "migrations", "20270104000000_social_oauth.sql"), "utf8");
    const list = /oauth_verification_platforms\(\)[\s\S]*?ARRAY\[([^\]]+)\]/.exec(sql)?.[1] ?? "";
    expect(list.split(",").map((s) => s.trim().replace(/'/g, ""))).toEqual([...OAUTH_PLATFORMS]);
  });

  it("only accepts known results from the query string", () => {
    expect(parseOAuthResult("verified")).toBe("verified");
    expect(parseOAuthResult("mismatch")).toBe("mismatch");
    expect(parseOAuthResult("hacked")).toBeNull();
    expect(parseOAuthResult(["verified"])).toBeNull();
    expect(parseOAuthResult(undefined)).toBeNull();
  });
});

describe("X provider", () => {
  it("is configured only when the client ID, secret and app URL are all set", () => {
    expect(oauthClient("x")).toEqual({
      clientId: "client-id",
      clientSecret: "client-secret",
      redirectUri: `${ORIGIN}/api/social/oauth/x/callback`,
    });
    vi.stubEnv("X_CLIENT_SECRET", "");
    expect(oauthClient("x")).toBeNull();
  });

  it("uses PKCE S256 and asks only for reading the profile", () => {
    const { state, codeVerifier, codeChallenge } = newOAuthState();
    expect(codeVerifier.length).toBeGreaterThanOrEqual(43);
    expect(codeChallenge).toBe(createHash("sha256").update(codeVerifier).digest("base64url"));
    const url = new URL(OAUTH_PROVIDERS.x.authorizeUrl(oauthClient("x")!, state, codeChallenge));
    expect(url.origin + url.pathname).toBe("https://x.com/i/oauth2/authorize");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      response_type: "code",
      client_id: "client-id",
      redirect_uri: `${ORIGIN}/api/social/oauth/x/callback`,
      scope: "users.read tweet.read",
      state,
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
    });
  });

  it("reads the username and revokes the token", async () => {
    const fetchImpl = fakeX();
    await expect(OAUTH_PROVIDERS.x.fetchUsername(oauthClient("x")!, "code-1", "verifier-1", fetchImpl)).resolves.toBe("Anna_KR");
    const [tokenUrl, tokenInit = {}] = fetchImpl.mock.calls[0];
    expect(tokenUrl).toBe("https://api.x.com/2/oauth2/token");
    expect(new Headers(tokenInit.headers).get("authorization")).toBe(`Basic ${Buffer.from("client-id:client-secret").toString("base64")}`);
    expect(Object.fromEntries(tokenInit.body as URLSearchParams)).toEqual({
      grant_type: "authorization_code",
      code: "code-1",
      redirect_uri: `${ORIGIN}/api/social/oauth/x/callback`,
      code_verifier: "verifier-1",
    });
    expect(fetchImpl.mock.calls.map(([u]) => String(u))).toEqual([
      "https://api.x.com/2/oauth2/token",
      "https://api.x.com/2/users/me",
      "https://api.x.com/2/oauth2/revoke",
    ]);
  });

  it("fails on a rejected code without asking for the profile", async () => {
    const fetchImpl = fakeX({ token: json({ error: "invalid_request" }, 400) });
    const error = await OAUTH_PROVIDERS.x.fetchUsername(oauthClient("x")!, "bad", "v", fetchImpl).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(OAuthProviderError);
    expect(error).toMatchObject({ step: "token", status: 400 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("still revokes the token when the profile can't be read", async () => {
    const fetchImpl = fakeX({ me: json({ title: "Unauthorized" }, 401) });
    const error = await OAUTH_PROVIDERS.x.fetchUsername(oauthClient("x")!, "c", "v", fetchImpl).catch((e: unknown) => e);
    expect(error).toMatchObject({ step: "profile", status: 401 });
    expect(fetchImpl.mock.calls.map(([u]) => String(u)).at(-1)).toBe("https://api.x.com/2/oauth2/revoke");
  });
});

describe("start", () => {
  it("sends signed-in users to X with a short-lived httpOnly cookie", async () => {
    const { response, cookie, state } = await started();
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toMatch(/^https:\/\/x\.com\/i\/oauth2\/authorize\?/);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(state.length).toBeGreaterThanOrEqual(43);
    expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: "lax", path: "/api/social/oauth/x", maxAge: 600 });
  });

  it("sends signed-out users back to the trust screen", async () => {
    getClaims.mockResolvedValue({ data: null });
    const { response, cookie } = await started();
    expect(response.headers.get("location")).toBe(`${ORIGIN}/me/trust`);
    expect(cookie?.value).toBe("");
  });

  it("falls back to the trust screen when X isn't configured", async () => {
    vi.stubEnv("X_CLIENT_ID", "");
    const spy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { response } = await started();
    expect(response.headers.get("location")).toBe(`${ORIGIN}/me/trust?oauth=failed`);
    expect(logged(spy)).toContainEqual(expect.objectContaining({ scope: "social-oauth", event: "not configured" }));
  });

  it("refuses platforms without OAuth", async () => {
    const response = await startOAuth(new NextRequest(`${ORIGIN}/api/social/oauth/instagram/start`), "instagram");
    expect(response.status).toBe(404);
  });
});

describe("callback", () => {
  it("verifies the account when the X username matches", async () => {
    const { cookie, state } = await started();
    const fetchImpl = fakeX();
    const response = await finishOAuth(callback(`code=abc&state=${state}`, cookie?.value), "x", fetchImpl);
    expect(rpc).toHaveBeenCalledWith("verify_social_oauth", { p_user_id: USER, p_platform: "x", p_handle: "Anna_KR" });
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(`${ORIGIN}/me/trust?oauth=verified`);
    expect(response.cookies.get(OAUTH_COOKIE)?.value).toBe("");
  });

  it("reports a different X account without verifying it", async () => {
    rpc.mockResolvedValue({ data: { ok: false, code: "ACCOUNT_MISMATCH" }, error: null });
    const { cookie, state } = await started();
    const response = await finishOAuth(callback(`code=abc&state=${state}`, cookie?.value), "x", fakeX());
    expect(response.headers.get("location")).toBe(`${ORIGIN}/me/trust?oauth=mismatch`);
  });

  it("treats an already verified account as verified", async () => {
    rpc.mockResolvedValue({ data: { ok: false, code: "ALREADY_VERIFIED" }, error: null });
    const { cookie, state } = await started();
    const response = await finishOAuth(callback(`code=abc&state=${state}`, cookie?.value), "x", fakeX());
    expect(response.headers.get("location")).toBe(`${ORIGIN}/me/trust?oauth=verified`);
  });

  it("reports a cancelled sign-in without calling X", async () => {
    const { cookie, state } = await started();
    const fetchImpl = fakeX();
    const response = await finishOAuth(callback(`error=access_denied&state=${state}`, cookie?.value), "x", fetchImpl);
    expect(response.headers.get("location")).toBe(`${ORIGIN}/me/trust?oauth=cancelled`);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("refuses a callback without the cookie", async () => {
    const { state } = await started();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetchImpl = fakeX();
    const response = await finishOAuth(callback(`code=abc&state=${state}`), "x", fetchImpl);
    expect(response.headers.get("location")).toBe(`${ORIGIN}/me/trust?oauth=failed`);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("refuses a callback with a different state", async () => {
    const { cookie } = await started();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetchImpl = fakeX();
    const response = await finishOAuth(callback("code=abc&state=forged", cookie?.value), "x", fetchImpl);
    expect(response.headers.get("location")).toBe(`${ORIGIN}/me/trust?oauth=failed`);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("refuses when another person is signed in by the time X returns", async () => {
    const { cookie, state } = await started();
    getClaims.mockResolvedValue({ data: { claims: { sub: OTHER } } });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetchImpl = fakeX();
    const response = await finishOAuth(callback(`code=abc&state=${state}`, cookie?.value), "x", fetchImpl);
    expect(response.headers.get("location")).toBe(`${ORIGIN}/me/trust?oauth=failed`);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("logs provider failures without the username or token", async () => {
    const { cookie, state } = await started();
    const spy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const response = await finishOAuth(
      callback(`code=abc&state=${state}`, cookie?.value),
      "x",
      fakeX({ me: json({ title: "Unauthorized" }, 401) }),
    );
    expect(response.headers.get("location")).toBe(`${ORIGIN}/me/trust?oauth=failed`);
    expect(logged(spy)).toContainEqual(expect.objectContaining({ event: "provider failed", step: "profile", status: 401 }));
    const output = JSON.stringify(spy.mock.calls);
    expect(output).not.toContain("Anna_KR");
    expect(output).not.toContain("token-123");
    expect(rpc).not.toHaveBeenCalled();
  });
});
