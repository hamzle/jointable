import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { logged } from "./support/log";

// JT-801: 운영자 접근 판정(access.ts)과 운영자 Action 틀(guard.ts)
const state = vi.hoisted(() => ({
  claims: null as Record<string, unknown> | null,
  operator: { data: true as unknown, error: null as unknown },
  audit: { data: { ok: true, id: 1 } as unknown, error: null as unknown },
  adminRpc: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getClaims: async () => ({ data: state.claims ? { claims: state.claims } : null, error: null }) },
    rpc: async (name: string) => {
      if (name !== "am_i_operator") throw new Error(`unexpected rpc ${name}`);
      return state.operator;
    },
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: async (name: string, args: unknown) => {
      state.adminRpc(name, args);
      return state.audit;
    },
  }),
}));

import { adminAccess, isAdminPath } from "@/lib/admin/access";
import { operatorSession, runOperatorAction } from "@/lib/admin/guard";

const OPERATOR = "00000000-0000-4000-a000-0000000000f1";
let errorSpy: ReturnType<typeof vi.spyOn>;
let warnSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  state.claims = { sub: OPERATOR, aal: "aal2" };
  state.operator = { data: true, error: null };
  state.audit = { data: { ok: true, id: 1 }, error: null };
  state.adminRpc.mockReset();
  errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("isAdminPath", () => {
  it.each([
    ["/admin", true],
    ["/admin/mfa", true],
    ["/admin/reports/1", true],
    ["/administrator", false],
    ["/", false],
    ["/me", false],
  ])("%s → %s", (path, expected) => expect(isAdminPath(path)).toBe(expected));
});

describe("adminAccess", () => {
  const db = (data: unknown, error: unknown = null) =>
    ({ rpc: vi.fn(async () => ({ data, error })) }) as unknown as Parameters<typeof adminAccess>[0];

  it("needs a session", async () => {
    expect(await adminAccess(null, null)).toBe("signed_out");
  });
  it("forbids non-operators whatever their assurance level", async () => {
    expect(await adminAccess(db(false), { id: OPERATOR, aal: "aal2" })).toBe("forbidden");
  });
  it("denies by default when the check fails", async () => {
    expect(await adminAccess(db(null, { code: "42501" }), { id: OPERATOR, aal: "aal2" })).toBe("forbidden");
  });
  it("asks operators for two-step verification until aal2", async () => {
    expect(await adminAccess(db(true), { id: OPERATOR, aal: "aal1" })).toBe("mfa_required");
    expect(await adminAccess(db(true), { id: OPERATOR, aal: null })).toBe("mfa_required");
    expect(await adminAccess(db(true), { id: OPERATOR, aal: "aal2" })).toBe("ok");
  });
});

describe("operatorSession", () => {
  it("returns the operator id only when access is ok", async () => {
    expect(await operatorSession()).toEqual({ access: "ok", operatorId: OPERATOR });
    state.claims = null;
    expect(await operatorSession()).toEqual({ access: "signed_out" });
  });
});

describe("runOperatorAction", () => {
  const entry = { action: "report.resolve", targetType: "report", targetId: "r1", detail: { decision: "dismissed" } };

  it("returns FORBIDDEN without running or auditing for a regular member", async () => {
    state.operator = { data: false, error: null };
    const run = vi.fn();
    expect(await runOperatorAction(entry, run)).toEqual({ ok: false, code: "FORBIDDEN" });
    expect(run).not.toHaveBeenCalled();
    expect(state.adminRpc).not.toHaveBeenCalled();
    expect(logged(warnSpy)).toEqual([
      expect.objectContaining({ scope: "admin", event: "action forbidden", action: "report.resolve", reason: "forbidden" }),
    ]);
  });

  it("returns FORBIDDEN for an operator before two-step verification", async () => {
    state.claims = { sub: OPERATOR, aal: "aal1" };
    const run = vi.fn();
    expect(await runOperatorAction(entry, run)).toEqual({ ok: false, code: "FORBIDDEN" });
    expect(run).not.toHaveBeenCalled();
  });

  it("runs and writes an audit record with who, what and the result", async () => {
    const run = vi.fn(async ({ operatorId }: { operatorId: string }) => ({ ok: true as const, data: operatorId }));
    expect(await runOperatorAction(entry, run)).toEqual({ ok: true, data: OPERATOR });
    expect(state.adminRpc).toHaveBeenCalledWith("log_admin_action", {
      p_operator: OPERATOR,
      p_action: "report.resolve",
      p_result: "ok",
      p_target_type: "report",
      p_target_id: "r1",
      p_detail: { decision: "dismissed" },
    });
  });

  it("audits business failures with their code", async () => {
    const result = await runOperatorAction(entry, async () => ({ ok: false, code: "REQUEST_NOT_OPEN" }));
    expect(result).toEqual({ ok: false, code: "REQUEST_NOT_OPEN" });
    expect(state.adminRpc).toHaveBeenCalledWith("log_admin_action", expect.objectContaining({ p_result: "REQUEST_NOT_OPEN" }));
  });

  it("audits a thrown action as SYSTEM without leaking the error", async () => {
    const result = await runOperatorAction(entry, async () => {
      throw new Error("db said secret@example.com");
    });
    expect(result).toEqual({ ok: false, code: "SYSTEM" });
    expect(state.adminRpc).toHaveBeenCalledWith("log_admin_action", expect.objectContaining({ p_result: "SYSTEM" }));
    expect(JSON.stringify(logged(errorSpy))).not.toContain("secret@example.com");
  });

  it("keeps the result but raises a server log when the audit write fails", async () => {
    state.audit = { data: { ok: false, code: "NOT_OPERATOR" }, error: null };
    expect(await runOperatorAction(entry, async () => ({ ok: true, data: null }))).toEqual({ ok: true, data: null });
    expect(logged(errorSpy)).toContainEqual(
      expect.objectContaining({ scope: "admin", event: "audit write failed", action: "report.resolve", code: "NOT_OPERATOR" }),
    );
  });
});

describe("proxy", () => {
  // matcher가 빠지면 정적 파일(_next/static)까지 언어 rewrite를 거쳐 404가 난다(JT-801 작업 중 겪은 회귀)
  it("keeps the matcher that skips Next internals and files", () => {
    const source = readFileSync("src/proxy.ts", "utf8");
    expect(source).toContain('matcher: "/((?!api|_next|_vercel|.*\\\\..*).*)"');
  });
});
