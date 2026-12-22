import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// pgTAP 공용 픽스처(supabase/tests/helpers/seed-fixture.psql)는 개발용 시드(supabase/seed.sql) 본문과 같아야 한다.
// 테스트는 시드가 없는 DB(스테이징·운영)에서도 픽스처를 트랜잭션 안에서 넣고 롤백한다(docs/10 5절 B).
const ROOT = join(__dirname, "..");
const MARKER = "-- 숙소 (로비 QR";
const SEED_ID = /00000000-0000-4000-8000-000000000[123]0[1-9]/;
const TEST_DIR = join(ROOT, "supabase/tests/database");
const INCLUDE = "\\ir ../helpers/seed-fixture.psql";

function body(path: string): string {
  const text = readFileSync(join(ROOT, path), "utf8");
  const start = text.indexOf(MARKER);
  expect(start, `${path}에 본문 시작 표시가 있다`).toBeGreaterThan(0);
  return text.slice(start);
}

describe("pgTAP seed fixture", () => {
  it("matches the body of seed.sql", () => {
    expect(body("supabase/tests/helpers/seed-fixture.psql")).toBe(body("supabase/seed.sql"));
  });

  it("only inserts idempotently, so it can run on a seeded DB", () => {
    const statements = body("supabase/seed.sql")
      .split(";")
      .map((part) => part.replace(/^--.*$/gm, "").trim())
      .filter((part) => part.startsWith("INSERT"));
    expect(statements.length).toBeGreaterThan(0);
    for (const statement of statements) expect(statement).toMatch(/ON CONFLICT|NOT EXISTS/);
  });

  it("is included by every DB test that uses seed ids", () => {
    const missing = readdirSync(TEST_DIR)
      .filter((name) => name.endsWith(".test.sql"))
      .filter((name) => {
        const text = readFileSync(join(TEST_DIR, name), "utf8");
        return SEED_ID.test(text) && !text.includes(INCLUDE);
      });
    expect(missing).toEqual([]);
  });
});
