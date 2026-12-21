import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { logged } from "./support/log";

import { runVerifyMfa } from "@/lib/admin/mfa";
import type { Db } from "@/lib/rpc/call";

// JT-801: 운영자 2단계 인증 코드 검증(서버). 운영자 확인 → 시도 제한 → 검증 → 감사 기록
const OPERATOR = "00000000-0000-4000-a000-0000000000f1";
const FACTOR = "00000000-0000-4000-a000-0000000000a1";

let claims: Record<string, unknown> | null;
let isOperator: boolean;
let verifyError: { status: number; code?: string } | null;
let allowed: boolean;
const verify = vi.fn();
const adminRpc = vi.fn();
let errorSpy: ReturnType<typeof vi.spyOn>;
let warnSpy: ReturnType<typeof vi.spyOn>;

const supabase = () =>
  ({
    auth: {
      getClaims: async () => ({ data: claims ? { claims } : null, error: null }),
      mfa: {
        challengeAndVerify: async (args: unknown) => {
          verify(args);
          return verifyError ? { data: null, error: verifyError } : { data: {}, error: null };
        },
      },
    },
    rpc: async () => ({ data: isOperator, error: null }),
  }) as unknown as Parameters<typeof runVerifyMfa>[0];

const admin = () =>
  ({
    rpc: async (name: string, args: unknown) => {
      adminRpc(name, args);
      if (name === "hit_rate_limit") return { data: { ok: true, allowed, retry_after_seconds: allowed ? 0 : 120 }, error: null };
      return { data: { ok: true, id: 1 }, error: null };
    },
  }) as unknown as Db;

beforeEach(() => {
  claims = { sub: OPERATOR, aal: "aal1" };
  isOperator = true;
  verifyError = null;
  allowed = true;
  verify.mockReset();
  adminRpc.mockReset();
  errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const input = { factorId: FACTOR, code: "123456" };

describe("runVerifyMfa", () => {
  it("verifies, counts the attempt per user and audits the sign-in", async () => {
    expect(await runVerifyMfa(supabase(), admin, input)).toEqual({ ok: true });
    expect(adminRpc).toHaveBeenNthCalledWith(1, "hit_rate_limit", { p_key: `admin:mfa:${OPERATOR}`, p_max: 5, p_window_seconds: 300 });
    expect(verify).toHaveBeenCalledWith(input);
    expect(adminRpc).toHaveBeenNthCalledWith(2, "log_admin_action", {
      p_operator: OPERATOR,
      p_action: "session.mfa_verified",
      p_result: "ok",
    });
  });

  it.each([
    [{ factorId: "nope", code: "123456" }],
    [{ factorId: FACTOR, code: "12345" }],
    [{ factorId: FACTOR, code: "12345a" }],
    [null],
  ])("rejects malformed input %j without touching Auth", async (bad) => {
    expect(await runVerifyMfa(supabase(), admin, bad)).toEqual({ ok: false, code: "INVALID_CODE" });
    expect(adminRpc).not.toHaveBeenCalled();
    expect(verify).not.toHaveBeenCalled();
  });

  it("refuses members and signed-out visitors before counting", async () => {
    isOperator = false;
    expect(await runVerifyMfa(supabase(), admin, input)).toEqual({ ok: false, code: "FORBIDDEN" });
    claims = null;
    expect(await runVerifyMfa(supabase(), admin, input)).toEqual({ ok: false, code: "FORBIDDEN" });
    expect(adminRpc).not.toHaveBeenCalled();
    expect(logged(warnSpy)[0]).toMatchObject({ scope: "admin", event: "mfa forbidden" });
  });

  it("stops at the rate limit without calling Auth", async () => {
    allowed = false;
    expect(await runVerifyMfa(supabase(), admin, input)).toEqual({ ok: false, code: "RATE_LIMITED" });
    expect(verify).not.toHaveBeenCalled();
  });

  it("maps a wrong code and Auth's own limit, and does not audit failures", async () => {
    verifyError = { status: 422, code: "mfa_verification_failed" };
    expect(await runVerifyMfa(supabase(), admin, input)).toEqual({ ok: false, code: "INVALID_CODE" });
    verifyError = { status: 429 };
    expect(await runVerifyMfa(supabase(), admin, input)).toEqual({ ok: false, code: "RATE_LIMITED" });
    expect(adminRpc.mock.calls.map(([name]) => name)).not.toContain("log_admin_action");
  });

  it("logs unexpected Auth errors by status only", async () => {
    verifyError = { status: 500, code: "unexpected_failure" };
    expect(await runVerifyMfa(supabase(), admin, input)).toEqual({ ok: false, code: "SYSTEM" });
    expect(logged(errorSpy)).toEqual([
      expect.objectContaining({ scope: "admin", event: "mfa verify failed", status: 500, code: "unexpected_failure" }),
    ]);
  });
});
