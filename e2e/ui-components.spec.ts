import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { waitForHydration } from "./support/page";

// JT-008 인수 조건: 모든 공통 컴포넌트에 axe 위반이 없고 터치 영역이 44px 이상이다.
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const MIN_TOUCH = 44;

async function expectNoAxeViolations(page: Page, include?: string) {
  const builder = new AxeBuilder({ page }).withTags(WCAG_TAGS);
  if (include) builder.include(include);
  const { violations } = await builder.analyze();
  expect(
    violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
  ).toEqual([]);
}

async function smallTouchTargets(page: Page, scope = "body") {
  return page.locator(scope).evaluate((root, min) => {
    const selector = 'button, a[href], input, select, textarea, [role="button"], [tabindex]:not([tabindex="-1"])';
    return [...root.querySelectorAll<HTMLElement>(selector)]
      .filter((el) => el.offsetParent !== null || getComputedStyle(el).position === "fixed")
      .map((el) => {
        // 카드 링크는 ::after로 카드 전체를 덮으므로 카드 크기가 터치 영역이다
        const target = el.matches("[data-card-link]") ? (el.closest("article") ?? el) : el;
        const { width, height } = target.getBoundingClientRect();
        return { name: el.getAttribute("aria-label") ?? el.textContent?.trim() ?? el.tagName, width, height };
      })
      .filter(({ width, height }) => width < min || height < min);
  }, MIN_TOUCH);
}

test.beforeEach(async ({ page }) => {
  await page.goto("/dev/ui");
  await expect(page.getByRole("heading", { name: "UI components" })).toBeVisible();
  // 서버가 그린 제목은 하이드레이션 전에도 보인다. 클릭이 무시되지 않게 기다린다
  await waitForHydration(page);
});

test("gallery has no axe violations", async ({ page }) => {
  await expectNoAxeViolations(page);
});

test("every interactive element is at least 44px", async ({ page }) => {
  expect(await smallTouchTargets(page)).toEqual([]);
});

test("open bottom sheet has no axe violations and 44px targets", async ({ page }) => {
  await page.getByTestId("open-sheet").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expectNoAxeViolations(page, '[role="dialog"]');
  expect(await smallTouchTargets(page, '[role="dialog"]')).toEqual([]);
  const box = await page.getByRole("dialog").boundingBox();
  const viewport = page.viewportSize()!;
  expect(box!.height).toBeLessThanOrEqual(viewport.height * 0.92 + 1);
});

test("toasts have no axe violations and 44px targets", async ({ page }) => {
  await page.getByTestId("toast-success").click();
  await page.getByTestId("toast-error").click();
  const region = page.getByRole("status").filter({ hasText: "Joined this table" });
  await expect(region).toBeVisible();
  await expectNoAxeViolations(page);
  expect(await smallTouchTargets(page, '[data-slot="toast-region"]')).toEqual([]);
});

test.describe("every screen state", () => {
  for (const state of ["loading", "empty", "error", "signedOut"]) {
    test(`${state} has no axe violations`, async ({ page }) => {
      await page.getByRole("group", { name: "Screen state" }).getByRole("button", { name: state, exact: true }).click();
      await expect(page.locator(`[data-screen-state="${state}"]`)).toBeVisible();
      await expectNoAxeViolations(page);
      expect(await smallTouchTargets(page)).toEqual([]);
    });
  }
});

test("button ignores repeated taps while pending", async ({ page }) => {
  const button = page.getByTestId("slow-button");
  await button.click();
  await button.click({ force: true });
  await button.click({ force: true });
  await expect(button).toHaveAttribute("aria-busy", "true");
  await expect(button).not.toHaveAttribute("aria-busy");
  await expect(page.getByTestId("click-count")).toHaveText("Handler calls: 1");
});

test("bottom sheet closes on Escape and browser back, returning focus", async ({ page }) => {
  const opener = page.getByTestId("open-sheet");

  await opener.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(opener).toBeFocused();
  await expect(page).toHaveURL(/\/dev\/ui$/);

  await opener.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(opener).toBeFocused();
  // 뒤로가기는 시트만 닫고 페이지를 떠나지 않는다
  await expect(page).toHaveURL(/\/dev\/ui$/);
  await expect(page.getByRole("heading", { name: "UI components" })).toBeVisible();
});
