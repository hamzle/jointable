import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc }) }));

import { handleVeriffWebhook, runStartIdentity } from "@/lib/identity/flow";
import {
  createVeriffSession,
  IDENTITY_DECISIONS,
  parseVeriffDecision,
  veriffConfig,
  verifyVeriffSignature,
} from "@/lib/identity/veriff";
import type { Db } from "@/lib/rpc/call";
import { toTrustSummary } from "@/lib/trust/status";
import { logged } from "./support/log";

const USER = "00000000-0000-4000-a000-00000000000a";
const SECRET = "shared-secret";
const ENV = {
  VERIFF_API_KEY: "api-key",
  VERIFF_SHARED_SECRET: SECRET,
  VERIFF_BASE_URL: "https://stationapi.veriff.test/",
  APP_URL: "https://jointable.test/",
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const sign = (body: string, secret = SECRET) => createHmac("sha256", secret).update(body).digest("hex");
const sessionDb = (sub: string | null) => ({ auth: { getClaims: async () => ({ data: sub ? { claims: { sub } } : null }) } }) as unknown as Db;

/** rpc 이름별 응답. 기본: rate limit 통과, 나머지 ok */
function rpcReplies(replies: Record<string, unknown> = {}) {
  rpc.mockImplementation(async (name: string) => ({
    data: replies[name] ?? (name === "hit_rate_limit" ? { ok: true, allowed: true, retry_after_seconds: 0 } : { ok: true }),
    error: null,
  }));
}

/** 원본 신원 정보가 들어 있는 실제 모양의 결정 웹훅 본문 */
function decisionBody(status: string, id = "veriff-session-1") {
  return JSON.stringify({
    status: "success",
    verification: {
      id,
      status,
      code: 9001,
      vendorData: null,
      person: { firstName: "Mina", lastName: "Park", dateOfBirth: "1990-01-02", idNumber: "M12345678" },
      document: { number: "M12345678", type: "PASSPORT", country: "KR" },
    },
    technicalData: { ip: "203.0.113.7" },
  });
}

beforeEach(() => {
  for (const [k, v] of Object.entries(ENV)) vi.stubEnv(k, v);
  rpc.mockReset();
  rpcReplies();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("Veriff client", () => {
  it("needs every setting", () => {
    expect(veriffConfig()).toEqual({
      apiKey: "api-key",
      sharedSecret: SECRET,
      baseUrl: "https://stationapi.veriff.test",
      appUrl: "https://jointable.test",
    });
    vi.stubEnv("VERIFF_SHARED_SECRET", "");
    expect(veriffConfig()).toBeNull();
  });

  it("creates a session with the API key and no personal details", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      json({ status: "success", verification: { id: "s-1", url: "https://alchemy.veriff.test/v/abc", sessionToken: "t" } }),
    );
    await expect(createVeriffSession(veriffConfig()!, fetchImpl)).resolves.toEqual({ id: "s-1", url: "https://alchemy.veriff.test/v/abc" });
    const [url, init = {}] = fetchImpl.mock.calls[0];
    expect(url).toBe("https://stationapi.veriff.test/v1/sessions");
    expect(new Headers(init.headers).get("x-auth-client")).toBe("api-key");
    expect(JSON.parse(String(init.body))).toEqual({ verification: { callback: "https://jointable.test/me/trust?identity=submitted" } });
  });

  it("rejects an error response or a non-https link", async () => {
    await expect(createVeriffSession(veriffConfig()!, async () => json({}, 401))).rejects.toMatchObject({ status: 401 });
    await expect(
      createVeriffSession(veriffConfig()!, async () => json({ verification: { id: "s", url: "javascript:alert(1)" } })),
    ).rejects.toMatchObject({ name: "VeriffError" });
  });

  it("checks the HMAC signature over the raw body", () => {
    const body = decisionBody("approved");
    expect(verifyVeriffSignature(body, sign(body), SECRET)).toBe(true);
    expect(verifyVeriffSignature(body, sign(body).toUpperCase(), SECRET)).toBe(true);
    expect(verifyVeriffSignature(body, sign(body, "other"), SECRET)).toBe(false);
    expect(verifyVeriffSignature(`${body} `, sign(body), SECRET)).toBe(false);
    expect(verifyVeriffSignature(body, null, SECRET)).toBe(false);
    expect(verifyVeriffSignature(body, "not-hex", SECRET)).toBe(false);
  });

  it("reads only the session ID and a known status", () => {
    expect(parseVeriffDecision(decisionBody("approved"))).toEqual({ sessionId: "veriff-session-1", status: "approved" });
    expect(parseVeriffDecision(decisionBody("submitted"))).toBeNull();
    expect(parseVeriffDecision("{")).toBeNull();
    expect(parseVeriffDecision(JSON.stringify({ verification: { status: "approved" } }))).toBeNull();
  });

  it("knows the same statuses as the migration", () => {
    const sql = readFileSync(join(__dirname, "..", "supabase", "migrations", "20270105000000_identity_verification.sql"), "utf8");
    const list = /p_status NOT IN \(([^)]+)\)/.exec(sql)?.[1] ?? "";
    expect(list.split(",").map((s) => s.trim().replace(/'/g, ""))).toEqual([...IDENTITY_DECISIONS]);
  });
});

describe("start", () => {
  const veriffOk = vi.fn<typeof fetch>(async () => json({ verification: { id: "s-9", url: "https://alchemy.veriff.test/v/9" } }));

  it("creates a session, records it for the signed-in user and returns the Veriff link", async () => {
    await expect(runStartIdentity(sessionDb(USER), veriffOk)).resolves.toEqual({ kind: "redirect", url: "https://alchemy.veriff.test/v/9" });
    expect(rpc).toHaveBeenCalledWith("hit_rate_limit", { p_key: `identity:start:${USER}`, p_max: 5, p_window_seconds: 3600 });
    expect(rpc).toHaveBeenCalledWith("start_identity_verification", { p_user_id: USER, p_provider: "veriff", p_session_id: "s-9" });
  });

  it("does nothing without settings or a session", async () => {
    await expect(runStartIdentity(sessionDb(null), veriffOk)).resolves.toEqual({ kind: "failed", key: "AUTH_REQUIRED" });
    vi.stubEnv("VERIFF_API_KEY", "");
    await expect(runStartIdentity(sessionDb(USER), veriffOk)).resolves.toEqual({ kind: "failed", key: "NOT_CONFIGURED" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("stops at the rate limit before calling Veriff", async () => {
    rpcReplies({ hit_rate_limit: { ok: true, allowed: false, retry_after_seconds: 1200 } });
    const fetchImpl = vi.fn<typeof fetch>();
    await expect(runStartIdentity(sessionDb(USER), fetchImpl)).resolves.toEqual({ kind: "failed", key: "RATE_LIMITED" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("reports a suspended account and a Veriff error", async () => {
    rpcReplies({ start_identity_verification: { ok: false, code: "ACCOUNT_SUSPENDED" } });
    await expect(runStartIdentity(sessionDb(USER), veriffOk)).resolves.toEqual({ kind: "failed", key: "ACCOUNT_SUSPENDED" });
    const spy = vi.spyOn(console, "warn").mockImplementation(() => {});
    rpcReplies();
    await expect(runStartIdentity(sessionDb(USER), async () => json({}, 500))).resolves.toEqual({ kind: "failed", key: "DEFAULT" });
    expect(logged(spy)).toContainEqual(expect.objectContaining({ scope: "identity", event: "session failed", status: 500 }));
  });
});

describe("decision webhook", () => {
  it("records an approved decision by session ID only", async () => {
    rpcReplies({ record_identity_decision: { ok: true, verified: true } });
    const body = decisionBody("approved");
    await expect(handleVeriffWebhook(body, sign(body))).resolves.toBe(200);
    expect(rpc).toHaveBeenCalledWith("record_identity_decision", {
      p_provider: "veriff",
      p_session_id: "veriff-session-1",
      p_status: "approved",
    });
  });

  it("refuses a bad signature without touching the DB", async () => {
    const spy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const body = decisionBody("approved");
    await expect(handleVeriffWebhook(body, sign(body, "forged"))).resolves.toBe(401);
    await expect(handleVeriffWebhook(body, null)).resolves.toBe(401);
    expect(rpc).not.toHaveBeenCalled();
    expect(logged(spy)).toContainEqual(expect.objectContaining({ event: "webhook signature mismatch" }));
  });

  it("answers 400 to an unexpected payload and 503 without settings", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const odd = JSON.stringify({ verification: { id: "x", status: "started" } });
    await expect(handleVeriffWebhook(odd, sign(odd))).resolves.toBe(400);
    vi.stubEnv("VERIFF_SHARED_SECRET", "");
    const body = decisionBody("approved");
    await expect(handleVeriffWebhook(body, sign(body))).resolves.toBe(503);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("accepts and drops decisions for unknown sessions, and asks for a retry on DB failure", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    const body = decisionBody("declined");
    rpcReplies({ record_identity_decision: { ok: false, code: "REQUEST_NOT_FOUND" } });
    await expect(handleVeriffWebhook(body, sign(body))).resolves.toBe(200);
    rpc.mockResolvedValue({ data: null, error: { code: "57014", message: "canceling statement" } });
    await expect(handleVeriffWebhook(body, sign(body))).resolves.toBe(500);
  });

  it("never logs the identity details in the payload", async () => {
    const spies = (["info", "warn", "error"] as const).map((level) => vi.spyOn(console, level).mockImplementation(() => {}));
    rpcReplies({ record_identity_decision: { ok: true, verified: true } });
    const body = decisionBody("approved");
    await handleVeriffWebhook(body, sign(body));
    await handleVeriffWebhook(body, "0".repeat(64));
    const output = JSON.stringify(spies.map((spy) => spy.mock.calls));
    for (const secret of ["Mina", "Park", "1990-01-02", "M12345678", "203.0.113.7", "veriff-session-1"]) {
      expect(output).not.toContain(secret);
    }
  });
});

describe("trust summary: ID check", () => {
  const idCheck = (latest: string | null, identities: { method: string }[] = []) =>
    toTrustSummary([], identities, [], new Date(), latest).idCheck;

  it("shows the latest attempt until the ID is verified", () => {
    expect(idCheck(null)).toBe("none");
    expect(idCheck("created")).toBe("none");
    expect(idCheck("review")).toBe("checking");
    expect(idCheck("resubmission_requested")).toBe("retry");
    expect(idCheck("declined")).toBe("declined");
    expect(idCheck("expired")).toBe("none");
    expect(idCheck("declined", [{ method: "id_document" }])).toBe("none");
  });
});
