import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, sep } from "node:path";
import { describe, expect, it } from "vitest";
import { buttonVariants } from "../src/components/ui/button";
import { cn, RADIUS_TOKENS, SHADOW_TOKENS, TEXT_TOKENS } from "../src/lib/utils";

const root = join(__dirname, "..");
// Windows(core.autocrlf)에서 체크아웃한 CRLF를 LF로 맞춘다
const readText = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
const globals = readText(join(root, "src/app/globals.css"));
const doc = readText(join(root, "docs/05-design-tokens.md"));

const norm = (v: string) => v.replace(/\s+/g, " ").trim().toLowerCase();
const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");

/** 처음 나온 값만 취한다(:lang(ja) 같은 재정의는 :root 뒤에 온다). */
function vars(css: string, prefix: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of stripComments(css).matchAll(new RegExp(`(${prefix}[a-z0-9*-]+)\\s*:\\s*([^;]+);`, "g"))) {
    if (!out.has(m[1])) out.set(m[1], norm(m[2]));
  }
  return out;
}

const docCss = [...doc.matchAll(/```css\n([\s\S]*?)```/g)].map((m) => m[1]).join("\n");
const docTokens = vars(docCss, "--jt-");
for (const m of doc.matchAll(/`(--jt-r-[a-z]+)` \| ([^ |]+)/g)) docTokens.set(m[1], norm(m[2]));
for (const m of doc.matchAll(/`(--jt-dur-[a-z]+): (\d+ms)`/g)) docTokens.set(m[1], norm(m[2]));
const cssTokens = vars(globals, "--jt-");
const theme = vars(globals.slice(globals.indexOf("@theme")), "--");

describe("globals.css matches docs/05-design-tokens.md", () => {
  it("reads tokens from the doc", () => {
    expect(docTokens.size).toBeGreaterThanOrEqual(30);
  });

  it.each([...docTokens])("%s", (name, value) => {
    expect(cssTokens.get(name)).toBe(value);
  });
});

describe("Tailwind theme", () => {
  it("tailwind-merge token lists match the theme", () => {
    const names = (prefix: string) =>
      [...theme.keys()]
        .filter((k) => k.startsWith(prefix) && !k.includes("--", 2) && k !== `${prefix}*`)
        .map((k) => k.slice(prefix.length));
    expect(names("--text-").sort()).toEqual([...TEXT_TOKENS].sort());
    expect(names("--radius-").sort()).toEqual([...RADIUS_TOKENS].sort());
    expect(names("--shadow-").sort()).toEqual([...SHADOW_TOKENS].sort());
  });

  it("removes Tailwind default palette, radius, shadow and text scales", () => {
    for (const reset of ["--color-*", "--radius-*", "--shadow-*", "--text-*", "--font-*"]) {
      expect(theme.get(reset)).toBe("initial");
    }
  });

  it("maps shadcn semantic colors to tokens", () => {
    expect(theme.get("--color-primary")).toBe("var(--jt-soju-600)");
    expect(theme.get("--color-destructive")).toBe("var(--jt-danger-600)");
    expect(theme.get("--color-ring")).toBe("var(--jt-focus)");
    expect(theme.get("--color-muted-foreground")).toBe("var(--jt-muted)");
  });

  it("every theme color points at a --jt- token", () => {
    const colors = [...theme].filter(
      ([k]) => k.startsWith("--color-") && !["--color-*", "--color-transparent", "--color-current"].includes(k),
    );
    for (const [name, value] of colors) expect(value, name).toMatch(/^var\(--jt-[a-z0-9-]+\)$/);
  });
});

describe("cn keeps token classes apart", () => {
  it("does not treat text size and text color as one group", () => {
    expect(cn("text-title text-ink")).toBe("text-title text-ink");
  });
  it("lets the later token win within a group", () => {
    expect(cn("text-body", "text-title")).toBe("text-title");
    expect(cn("rounded-input", "rounded-card")).toBe("rounded-card");
    expect(cn("shadow-toast", "shadow-sheet")).toBe("shadow-sheet");
  });
});

describe("Button", () => {
  it("default variant is primary on soju-600", () => {
    expect(buttonVariants()).toContain("bg-primary");
    expect(buttonVariants()).toContain("rounded-input");
    expect(buttonVariants()).toContain("h-12");
  });
  it("every size keeps a 44px touch target", () => {
    for (const size of ["default", "sm", "icon"] as const) {
      expect(buttonVariants({ size })).toMatch(/\b(h|size)-1[12]\b/);
    }
  });
});

describe("contrast (WCAG AA 4.5:1)", () => {
  const hex = (name: string) => cssTokens.get(name)!;
  const lum = (h: string) => {
    const c = h.replace("#", "").match(/../g)!.map((x) => parseInt(x, 16) / 255);
    const [r, g, b] = c.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a: string, b: string) => {
    const [l1, l2] = [lum(hex(a)), lum(hex(b))].sort((x, y) => y - x);
    return (l1 + 0.05) / (l2 + 0.05);
  };

  it.each([
    ["--jt-surface", "--jt-soju-600"], // primary 버튼 글자
    ["--jt-soju-700", "--jt-soju-100"], // 확정 배지, 선택 칩
    ["--jt-soju-700", "--jt-surface"], // secondary 버튼 글자
    ["--jt-indigo-600", "--jt-surface"], // 링크
    ["--jt-indigo-600", "--jt-indigo-100"], // 인증 배지
    ["--jt-ember-text", "--jt-ember-100"], // "N명 더 필요" 알약
    ["--jt-ink", "--jt-ember-400"], // ember 배경 위 먹색 글자
    ["--jt-plum-600", "--jt-plum-100"], // 여성 전용 태그
    ["--jt-ink", "--jt-bg"],
    ["--jt-ink", "--jt-surface-sunken"], // 마감 알약
    ["--jt-muted", "--jt-surface"],
    ["--jt-muted", "--jt-bg"],
    ["--jt-danger-600", "--jt-surface"],
    ["--jt-danger-600", "--jt-danger-100"],
  ])("%s on %s", (fg, bg) => {
    expect(ratio(fg, bg)).toBeGreaterThanOrEqual(4.5);
  });
});

describe("non-text contrast (WCAG 1.4.11, 3:1)", () => {
  const hex = (name: string) => cssTokens.get(name)!;
  const lum = (h: string) => {
    const c = h.replace("#", "").match(/../g)!.map((x) => parseInt(x, 16) / 255);
    const [r, g, b] = c.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a: string, b: string) => {
    const [l1, l2] = [lum(hex(a)), lum(hex(b))].sort((x, y) => y - x);
    return (l1 + 0.05) / (l2 + 0.05);
  };

  it.each([
    ["--jt-border-strong", "--jt-surface"], // 입력 테두리(시트·카드 안)
    ["--jt-border-strong", "--jt-bg"], // 입력 테두리(앱 배경 위)
    ["--jt-border-strong", "--jt-surface-sunken"],
    ["--jt-focus", "--jt-surface"], // 포커스 링
    ["--jt-focus", "--jt-bg"],
    ["--jt-soju-600", "--jt-surface"], // 채운 자리 접시
    ["--jt-soju-700", "--jt-surface"], // 체크박스·라디오 accent
  ])("%s against %s", (fg, bg) => {
    expect(ratio(fg, bg)).toBeGreaterThanOrEqual(3);
  });

  it("decorative border and the meter's ember ring are documented exceptions", () => {
    // 카드 구분선과 성사 전 빈자리 점선은 같은 정보를 문구가 전한다(05 8절, JT-904)
    expect(ratio("--jt-border", "--jt-surface")).toBeLessThan(3);
    expect(ratio("--jt-ember-400", "--jt-surface")).toBeLessThan(3);
    expect(doc).toContain("ember 점선(약 2:1)은 같은 정보를 문구가 전하므로 예외");
  });
});

describe("CSS files", () => {
  const cssFiles = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const p = join(dir, f);
      return statSync(p).isDirectory() ? cssFiles(p) : p.endsWith(".css") ? [p] : [];
    });

  it("only globals.css defines raw colors", () => {
    for (const f of cssFiles(join(root, "src")).filter((f) => !f.split(sep).join("/").endsWith("app/globals.css"))) {
      expect(stripComments(readFileSync(f, "utf8")), f).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
    }
  });
});
