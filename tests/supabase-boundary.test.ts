import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getPublicSupabaseEnv, isSupabaseAuthCookie } from "@/lib/supabase/env";
import { refreshSession } from "@/lib/supabase/proxy-session";

const ROOT = join(__dirname, "..");
const SRC = join(ROOT, "src");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(entry) ? [path] : [];
  });
}

const files = sourceFiles(SRC).map((path) => ({
  // Windows에서도 POSIX 구분자로 비교한다
  path: relative(ROOT, path).split(sep).join("/"),
  code: readFileSync(path, "utf8"),
}));

function firstStatement(code: string): string {
  return (
    code
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line !== "" && !line.startsWith("//")) ?? ""
  );
}

describe("server-only boundary", () => {
  it.each([
    "src/lib/supabase/admin.ts",
    "src/lib/supabase/server.ts",
    "src/lib/supabase/proxy-session.ts",
    "src/lib/supabase/public.ts",
    "src/lib/master/cache.ts",
    "src/lib/admin/access.ts",
    "src/lib/admin/guard.ts",
    "src/lib/admin/audit.ts",
    "src/lib/admin/mfa.ts",
    "src/lib/admin/reports.ts",
    "src/lib/admin/users.ts",
    "src/lib/admin/tables.ts",
    "src/lib/admin/venues.ts",
    "src/lib/admin/hotels.ts",
    "src/lib/admin/venue-requests.ts",
    "src/lib/admin/social-verifications.ts",
    "src/lib/admin/walk-times.ts",
    "src/lib/admin/staff-pin.ts",
    "src/lib/account/delete.ts",
    "src/lib/qr/index.ts",
    "src/lib/qr/payload.ts",
    "src/lib/qr/venue-secret.ts",
    "src/lib/qr/print.ts",
  ])(
    "%s starts with import 'server-only'",
    (path) => {
      const file = files.find((f) => f.path === path);
      expect(file).toBeDefined();
      expect(firstStatement(file!.code)).toBe('import "server-only";');
    },
  );

  it("only admin.ts reads the service role key", () => {
    const readers = files.filter((f) => f.code.includes("SUPABASE_SERVICE_ROLE_KEY")).map((f) => f.path);
    expect(readers).toEqual(["src/lib/supabase/admin.ts"]);
  });

  it("only admin.ts creates a supabase-js client directly", () => {
    const creators = files
      .filter((f) => /from "@supabase\/supabase-js"/.test(f.code) && /\bcreateClient\b/.test(f.code))
      .filter((f) => /import \{[^}]*\bcreateClient\b[^}]*\} from "@supabase\/supabase-js"/.test(f.code))
      .map((f) => f.path);
    expect(creators).toEqual(["src/lib/supabase/admin.ts"]);
  });

  it("client components do not import server-only supabase modules", () => {
    const offenders = files
      .filter((f) => /^\s*["']use client["']/m.test(f.code))
      .filter((f) => /@\/lib\/supabase\/(admin|server|proxy-session)["']/.test(f.code))
      .map((f) => f.path);
    expect(offenders).toEqual([]);
  });

  it("every lib/qr module is server-only", () => {
    const qr = files.filter((f) => f.path.startsWith("src/lib/qr/"));
    expect(qr.length).toBeGreaterThan(0);
    expect(qr.filter((f) => firstStatement(f.code) !== 'import "server-only";').map((f) => f.path)).toEqual([]);
  });

  it("client components do not import lib/qr", () => {
    const offenders = files
      .filter((f) => /^\s*["']use client["']/m.test(f.code))
      .filter((f) => /["']@\/lib\/qr(\/[^"']*)?["']/.test(f.code))
      .map((f) => f.path);
    expect(offenders).toEqual([]);
  });

  it("every module that uses the service role client or server RPCs is server-only", () => {
    const users = files.filter((f) => /["']@\/lib\/(supabase\/admin|rpc\/server|rate-limit|qr)["']/.test(f.code));
    expect(users.length).toBeGreaterThan(0);
    expect(users.filter((f) => firstStatement(f.code) !== 'import "server-only";').map((f) => f.path)).toEqual([]);
  });

  it("only lib/qr/venue-secret.ts queries venue_secrets", () => {
    const readers = files.filter((f) => /\.from\(\s*["']venue_secrets["']\s*\)/.test(f.code)).map((f) => f.path);
    expect(readers).toEqual(["src/lib/qr/venue-secret.ts"]);
  });

  it("no NEXT_PUBLIC_ variable other than the public ones is read in src", () => {
    const names = new Set(files.flatMap((f) => f.code.match(/NEXT_PUBLIC_[A-Z0-9_]+/g) ?? []));
    expect([...names].sort()).toEqual(["NEXT_PUBLIC_SUPABASE_ANON_KEY", "NEXT_PUBLIC_SUPABASE_URL"]);
  });
});

describe(".env.example", () => {
  const entries = readFileSync(join(ROOT, ".env.example"), "utf8")
    .split(/\r?\n/)
    .filter((line) => /^[A-Z0-9_]+=/.test(line))
    .map((line) => {
      const [name, ...rest] = line.split("=");
      return { name, value: rest.join("=") };
    });

  it("lists the keys without values", () => {
    expect(entries.map((e) => e.name)).toEqual(
      expect.arrayContaining(["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY"]),
    );
    expect(entries.filter((e) => e.value.trim() !== "")).toEqual([]);
  });

  it("does not expose secrets with NEXT_PUBLIC_", () => {
    const publicNames = entries.map((e) => e.name).filter((n) => n.startsWith("NEXT_PUBLIC_"));
    expect(publicNames.sort()).toEqual(["NEXT_PUBLIC_SUPABASE_ANON_KEY", "NEXT_PUBLIC_SUPABASE_URL"]);
    expect(publicNames.filter((n) => /SERVICE|SECRET|PRIVATE|QR|SIGN/.test(n))).toEqual([]);
  });
});

describe("env helpers", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("throws a clear error when public env is missing", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    expect(() => getPublicSupabaseEnv()).toThrow(/NEXT_PUBLIC_SUPABASE_URL/);
  });

  it("returns public env when set", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
    expect(getPublicSupabaseEnv()).toEqual({ url: "http://127.0.0.1:54321", anonKey: "anon" });
  });

  it("recognises supabase auth cookies, including chunks", () => {
    expect(isSupabaseAuthCookie("sb-127-auth-token")).toBe(true);
    expect(isSupabaseAuthCookie("sb-abcd-auth-token.0")).toBe(true);
    expect(isSupabaseAuthCookie("NEXT_LOCALE")).toBe(false);
  });
});

describe("refreshSession", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("skips Supabase entirely for visitors without a session cookie", async () => {
    // env가 없어도 던지지 않아야 한다 = Supabase 클라이언트를 만들지 않았다
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    const request = new NextRequest("http://localhost/?h=h-mono-hongdae", {
      headers: { cookie: "NEXT_LOCALE=ko" },
    });
    const update = await refreshSession(request);
    const { NextResponse } = await import("next/server");
    const response = update.applyTo(NextResponse.next());
    expect(response.headers.get("set-cookie")).toBeNull();
  });
});
