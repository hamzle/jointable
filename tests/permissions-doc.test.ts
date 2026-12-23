import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// docs/03-permissions.md와 권한 카탈로그 스냅샷(pgTAP)이 같은 대상을 다루는지 확인한다(03 6절).
// pgTAP은 DB와 기대값을, 이 테스트는 기대값과 문서를 맞춘다.
const root = join(__dirname, "..");
const read = (path: string) => readFileSync(join(root, path), "utf8").replace(/\r\n/g, "\n");

const catalog = read("supabase/tests/database/permissions_catalog.test.sql");
const doc = read("docs/03-permissions.md");

/** 카탈로그 테스트의 한 절(-- N. 제목 ~ 다음 절)에서 VALUES 행의 첫 값을 뽑는다 */
function firstValues(section: number): string[] {
  const start = catalog.indexOf(`-- ${section}. `);
  const end = catalog.indexOf(`-- ${section + 1}. `, start);
  const body = catalog.slice(start, end === -1 ? undefined : end);
  return [...body.matchAll(/^\s+\('([^']+)'/gm)].map((m) => m[1]);
}

const tables = firstValues(1);
const functions = [...new Set(firstValues(4).map((signature) => signature.split("(")[0]))];

describe("docs/03-permissions.md", () => {
  it("reads the snapshot (guards against a broken parser)", () => {
    expect(tables).toContain("slots");
    expect(tables).toContain("slot_roster");
    expect(functions).toContain("join_slot");
    expect(functions).toContain("perform_check_in");
  });

  it.each(tables)("documents table %s", (name) => {
    expect(doc).toContain(`\`${name}\``);
  });

  it.each(functions)("documents function %s", (name) => {
    expect(doc).toContain(`\`${name}\``);
  });
});
