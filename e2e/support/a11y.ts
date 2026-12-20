import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

// JT-904 접근성 점검 도구(05 8절). 화면 하나에 대해 자동으로 확인할 수 있는 항목을 모은다.
// 대비는 axe(color-contrast)와 tests/tokens.test.ts(토큰 쌍 계산)가 함께 본다.

export const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/** 터치 영역 최소값(CLAUDE.md 10절, 05 8절) */
export const TOUCH_MIN = 44;

export type A11yIssue = { check: string; target: string; detail: string };

/** axe WCAG 2.2 AA 위반을 사람이 읽을 수 있게 펼친다 */
export async function axeIssues(page: Page): Promise<A11yIssue[]> {
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  return violations.flatMap((v) =>
    v.nodes.map((n) => ({ check: `axe:${v.id}`, target: n.target.join(" "), detail: n.failureSummary ?? v.help })),
  );
}

/**
 * 터치 영역 44px. 보이는 조작 요소마다 높이와 너비를 본다.
 * - 화면 낭독기용으로 숨긴 라디오·체크박스(sr-only)와 라벨 안의 작은 체크박스는 감싼 label을 잰다.
 * - 문장 안의 링크(display: inline)는 WCAG 2.5.8 예외라 제외한다.
 */
export async function touchTargetIssues(page: Page): Promise<A11yIssue[]> {
  return page.evaluate((min) => {
    const selector = 'a[href], button, input:not([type="hidden"]), select, textarea, [role="button"], [role="tab"], [role="link"], [role="checkbox"], [role="radio"], [role="switch"], [role="option"]';
    const describe = (el: Element) => {
      const name = (el.getAttribute("aria-label") ?? el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 40);
      const id = el.getAttribute("data-testid");
      return `${el.tagName.toLowerCase()}${id ? `[data-testid=${id}]` : ""} "${name}"`;
    };
    const seen = new Set<Element>();
    const out: { check: string; target: string; detail: string }[] = [];
    for (const raw of Array.from(document.querySelectorAll(selector))) {
      if (raw.closest('[aria-hidden="true"], [inert]')) continue;
      if ((raw as HTMLElement).closest("nextjs-portal")) continue;
      let el: Element = raw;
      if (raw instanceof HTMLInputElement && ["radio", "checkbox"].includes(raw.type)) el = raw.closest("label") ?? raw;
      if (seen.has(el)) continue;
      seen.add(el);
      const style = getComputedStyle(el);
      if (style.visibility === "hidden" || style.display === "none") continue;
      if (style.display === "inline") continue;
      const box = el.getBoundingClientRect();
      if (box.width <= 1 && box.height <= 1) continue; // sr-only(라벨 없는 경우는 axe가 본다)
      if (box.height < min - 0.5 || box.width < min - 0.5)
        out.push({ check: "touch-target", target: describe(el), detail: `${Math.round(box.width)}x${Math.round(box.height)}` });
    }
    return out;
  }, TOUCH_MIN);
}

/** 200% 글꼴 확대(루트 글꼴 크기 2배: 모바일 브라우저의 글자 크기 설정과 같은 방식)에서 가로 스크롤이 생기지 않는다 */
export async function zoomIssues(page: Page): Promise<A11yIssue[]> {
  const result = await page.evaluate(async () => {
    const root = document.documentElement;
    const before = root.style.fontSize;
    root.style.fontSize = "200%";
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const width = root.clientWidth;
    const scroll = root.scrollWidth;
    // 넘친 요소를 찾아 보고한다(스크롤 컨테이너 안에서 넘치는 것은 의도한 가로 스크롤이라 제외)
    const culprits: string[] = [];
    for (const el of Array.from(document.body.querySelectorAll("*"))) {
      const box = el.getBoundingClientRect();
      if (box.width === 0 || box.right <= width + 1) continue;
      let clipped = false;
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const o = getComputedStyle(p).overflowX;
        if (o !== "visible") {
          clipped = true;
          break;
        }
      }
      if (clipped || el.closest("nextjs-portal, [aria-hidden='true']")) continue;
      const id = el.getAttribute("data-testid") ?? el.getAttribute("data-slot") ?? "";
      const text = (el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 30);
      culprits.push(`${el.tagName.toLowerCase()}${id ? `[${id}]` : ""} "${text}" right=${Math.round(box.right)}`);
      if (culprits.length >= 5) break;
    }
    root.style.fontSize = before;
    return { width, scroll, culprits };
  });
  return result.scroll > result.width + 1
    ? [{ check: "zoom-200", target: result.culprits.join(", ") || "document", detail: `scrollWidth ${result.scroll} > ${result.width}` }]
    : [];
}

/** <html lang>이 현재 로케일이다 */
export async function langIssues(page: Page, locale: string): Promise<A11yIssue[]> {
  const lang = await page.locator("html").getAttribute("lang");
  return lang === locale ? [] : [{ check: "html-lang", target: "html", detail: `lang=${lang}` }];
}

/**
 * 키보드: Tab으로 앞쪽 조작 요소를 차례로 지나며 포커스 링(2px 이상 outline 또는 ring 그림자)이 보이는지 본다.
 * 페이지 맨 위에서 시작한다.
 */
export async function focusIssues(page: Page, stops = 10): Promise<A11yIssue[]> {
  await page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur();
    window.scrollTo(0, 0);
  });
  const out: A11yIssue[] = [];
  let previous = "";
  for (let i = 0; i < stops; i++) {
    await page.keyboard.press("Tab");
    const info = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      const s = getComputedStyle(el);
      const outline = s.outlineStyle !== "none" && parseFloat(s.outlineWidth) >= 2;
      const ring = /\d+px\s+\d+px\s+0px\s+[2-9]px|0px 0px 0px [2-9]px/.test(s.boxShadow);
      const name = (el.getAttribute("aria-label") ?? el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 40);
      const id = el.getAttribute("data-testid");
      const box = el.getBoundingClientRect();
      return {
        key: `${el.tagName}|${name}|${Math.round(box.top)}|${Math.round(box.left)}`,
        target: `${el.tagName.toLowerCase()}${id ? `[data-testid=${id}]` : ""} "${name}"`,
        visible: outline || ring,
        // sr-only 입력이나 outline-none 입력은 감싼 요소(라벨, 입력 상자)가 has-focus-visible로 링을 그린다
        labelRing: (() => {
          let p = el.parentElement;
          for (let depth = 0; p && depth < 3; depth++, p = p.parentElement) {
            const ps = getComputedStyle(p);
            if ((ps.outlineStyle !== "none" && parseFloat(ps.outlineWidth) >= 2) || /0px 0px 0px [2-9]px/.test(ps.boxShadow)) return true;
          }
          return false;
        })(),
      };
    });
    if (!info || info.key === previous) break;
    previous = info.key;
    if (!info.visible && !info.labelRing) out.push({ check: "focus-visible", target: info.target, detail: "no 2px focus indicator" });
  }
  return out;
}

/** 줄인 움직임 설정에서 애니메이션·전환이 사실상 0이다 */
export async function motionIssues(page: Page): Promise<A11yIssue[]> {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const slow = await page.evaluate(() => {
    const ms = (v: string) => Math.max(...v.split(",").map((x) => (x.trim().endsWith("ms") ? parseFloat(x) : parseFloat(x) * 1000)));
    const out: string[] = [];
    for (const el of Array.from(document.querySelectorAll("*"))) {
      const s = getComputedStyle(el);
      if (ms(s.animationDuration) > 1 || ms(s.transitionDuration) > 1) out.push(el.tagName.toLowerCase());
      if (out.length >= 3) break;
    }
    return out;
  });
  await page.emulateMedia({ reducedMotion: null });
  return slow.length ? [{ check: "reduced-motion", target: slow.join(", "), detail: "animation or transition still runs" }] : [];
}

/** 한 화면의 자동 점검 전부. 실패하면 화면 이름과 함께 모든 문제를 한 번에 보여 준다 */
export async function expectAccessible(page: Page, screen: string, locale: string, { focusStops = 10 } = {}) {
  const issues = [
    ...(await langIssues(page, locale)),
    ...(await axeIssues(page)),
    ...(await touchTargetIssues(page)),
    ...(await motionIssues(page)),
    ...(await zoomIssues(page)),
    ...(focusStops ? await focusIssues(page, focusStops) : []),
  ];
  expect.soft(issues, `${screen} [${locale}]`).toEqual([]);
}
