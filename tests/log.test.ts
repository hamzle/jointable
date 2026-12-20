import { afterEach, describe, expect, it, vi } from "vitest";

import { errorFields, format, log, maskText } from "@/lib/log";
import { onRequestError } from "@/instrumentation";
import { logged } from "./support/log";

// JT-906 로그 위생: 한 줄 JSON, 허용한 필드만, 값 속 개인정보 가림
afterEach(() => vi.restoreAllMocks());

describe("maskText", () => {
  it.each([
    ["mail to mina.park@example.com failed", "mail to [email] failed"],
    ["Authorization: Bearer abc.def-ghi", "Authorization: Bearer [token]"],
    ["token eyJhbGciOi.eyJzdWIiOi.sig-123", "token [jwt]"],
    ["GET /api/auth/callback?code=abc&next=/my", "GET /api/auth/callback?[query]"],
    ["code 482913 rejected", "code [digits] rejected"],
    ["phone 01012345678", "phone [digits]"],
    ['Key (handle)=(mina_seoul) already exists', "Key (handle)=([value]) already exists"],
  ])("%s", (input, expected) => {
    expect(maskText(input)).toBe(expected);
  });

  it("keeps short codes and UUIDs readable", () => {
    expect(maskText("42501 PGRST301 9a1b2c3d-0000-4000-8000-000000000201")).toBe(
      "42501 PGRST301 9a1b2c3d-0000-4000-8000-000000000201",
    );
  });

  it("caps long values", () => {
    expect(maskText("x".repeat(1000))).toHaveLength(300);
  });
});

describe("format", () => {
  it("is one JSON line with level, scope, event, fields and time", () => {
    const line = format("error", "feed", "load failed", { step: "slots", code: "42P01" });
    expect(line).not.toContain("\n");
    expect(JSON.parse(line)).toEqual({
      level: "error",
      scope: "feed",
      event: "load failed",
      step: "slots",
      code: "42P01",
      ts: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
    });
  });

  it("drops the values of fields outside the allowlist", () => {
    const entry = JSON.parse(
      format("error", "profile", "x", { email: "a@b.co", displayName: "Mina", nationality: "KR", handle: "mina", code: "1" }),
    );
    expect(entry).toMatchObject({ email: "[redacted]", displayName: "[redacted]", nationality: "[redacted]", handle: "[redacted]", code: "1" });
    expect(JSON.stringify(entry)).not.toMatch(/a@b\.co|Mina|"KR"|"mina"/);
  });

  it("masks allowed string values and strips the query from paths", () => {
    const entry = JSON.parse(format("error", "request", "x", { message: "user x@y.io not found", path: "/?h=h-mono-hongdae" }));
    expect(entry.message).toBe("user [email] not found");
    expect(entry.path).toBe("/");
  });

  it("skips undefined fields", () => {
    expect(JSON.parse(format("warn", "rpc", "x", { code: undefined }))).not.toHaveProperty("code");
  });
});

describe("log", () => {
  it("writes errors to stderr and warnings to warn", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    log.error("rpc", "system error", { rpc: "join_slot", code: "40001" });
    log.warn("rpc", "unknown code", { rpc: "join_slot", code: "NEW_CODE" });
    expect(logged(error)).toEqual([expect.objectContaining({ level: "error", rpc: "join_slot", code: "40001" })]);
    expect(logged(warn)).toEqual([expect.objectContaining({ level: "warn", code: "NEW_CODE" })]);
  });

  it("errorFields keeps the name and a masked message only", () => {
    const err = new TypeError("failed for mina@example.com");
    expect(errorFields(err)).toEqual({ name: "TypeError", message: "failed for mina@example.com" });
    expect(JSON.parse(format("error", "x", "y", errorFields(err))).message).toBe("failed for [email]");
    expect(errorFields("boom")).toEqual({ kind: "string" });
  });
});

describe("onRequestError (instrumentation)", () => {
  it("records uncaught server errors with the route, digest and no query or PII", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const error = Object.assign(new Error("lookup failed for mina@example.com"), { digest: "123abc" });
    await onRequestError(
      error,
      { path: "/slots/1?h=secret-hotel", method: "GET", headers: { cookie: "sb-x-auth-token=abc" } },
      { routerKind: "App Router", routePath: "/[locale]/slots/[id]", routeType: "render", renderSource: "react-server-components", revalidateReason: undefined },
    );
    const [entry] = logged(spy);
    expect(entry).toMatchObject({
      level: "error",
      scope: "request",
      event: "unhandled error",
      name: "Error",
      message: "lookup failed for [email]",
      digest: "123abc",
      method: "GET",
      path: "/slots/1",
      route: "/[locale]/slots/[id]",
      routeType: "render",
    });
    expect(JSON.stringify(entry)).not.toMatch(/secret-hotel|auth-token|mina@/);
  });
});

describe("source hygiene", () => {
  it("only src/lib/log calls console (also enforced by eslint no-console)", async () => {
    const { readdirSync, readFileSync, statSync } = await import("node:fs");
    const { join, relative } = await import("node:path");
    const root = join(__dirname, "..");
    const walk = (dir: string): string[] =>
      readdirSync(dir).flatMap((f) => {
        const p = join(dir, f);
        return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(f) ? [p] : [];
      });
    const offenders = walk(join(root, "src"))
      .filter((p) => !p.includes(join("src", "lib", "log")))
      .filter((p) => /console\.(log|error|warn|info|debug)\(/.test(readFileSync(p, "utf8")))
      .map((p) => relative(root, p));
    expect(offenders).toEqual([]);
  });
});
