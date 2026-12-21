import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// JT-207 인수 조건: 상세 화면 코드는 타인 정보를 users에서 읽지 않고 slot_roster만 쓴다.
const ROOT = join(__dirname, "..");
const DETAIL_PATHS = ["src/app/[locale]/(app)/slots", "src/components/slot-detail", "src/lib/slot/detail.ts"];

function files(path: string): string[] {
  const full = join(ROOT, path);
  if (statSync(full).isFile()) return [full];
  return readdirSync(full).flatMap((name) => files(join(path, name)));
}

describe("slot detail data access", () => {
  const sources = DETAIL_PATHS.flatMap(files).map((file) => ({ file, text: readFileSync(file, "utf8") }));

  it("never queries the users table", () => {
    for (const { file, text } of sources) {
      expect(text, file).not.toMatch(/\.from\(\s*["'`]users["'`]\s*\)/);
    }
  });

  it("reads participants through slot_roster", () => {
    const loader = sources.find(({ file }) => file.endsWith("detail.ts"));
    expect(loader?.text).toMatch(/\.from\("slot_roster"\)/);
    expect(loader?.text).not.toMatch(/\.from\("participants"\)/);
  });
});
