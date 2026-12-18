import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { QR_SIGNING_CONTEXT, signVenuePayload } from "@/lib/qr/payload";

const SCRIPT = join(__dirname, "..", "scripts", "check-client-bundle.mjs");
const KEY = "test-service-role-key-value";
const dirs: string[] = [];

/** 가짜 .next/static을 만든 폴더에서 검사 스크립트를 실행한다. */
function runWith(files: Record<string, string>) {
  const cwd = mkdtempSync(join(tmpdir(), "jt-bundle-"));
  dirs.push(cwd);
  for (const [name, content] of Object.entries(files)) {
    const path = join(cwd, ".next", "static", name);
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, content);
  }
  return spawnSync(process.execPath, [SCRIPT], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, SUPABASE_SERVICE_ROLE_KEY: KEY },
  });
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("check-client-bundle", () => {
  it("passes a clean bundle", () => {
    const result = runWith({ "chunks/app.js": "console.log('hello')" });
    expect(result.status).toBe(0);
  });

  it("fails when the service role key leaks", () => {
    const result = runWith({ "chunks/app.js": `const k = "${KEY}"` });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("SUPABASE_SERVICE_ROLE_KEY in");
  });

  it("fails when lib/qr signing code is bundled for the browser", () => {
    // 실제 서명 함수 소스에 들어 있는 접두사와 스크립트의 표식이 같아야 한다.
    const result = runWith({ "chunks/qr.js": `createHmac("sha256",s).update("${QR_SIGNING_CONTEXT}:v1:"+id)` });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("src/lib/qr in");
  });

  it("does not flag a signed payload itself (only the signing code)", () => {
    const payload = signVenuePayload("11111111-1111-4111-8111-111111111111", "secret");
    const result = runWith({ "chunks/page.js": `const sample = "${payload}"` });
    expect(result.status).toBe(0);
  });
});
