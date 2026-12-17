import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { skipIntro, waitForHydration } from "./support/page";

// JT-009 인수 조건: 탭 로그인 가로채기, 인앱 브라우저 배너, 오프라인 배너, 데스크톱 448px 중앙 열.
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const KAKAO_UA =
  "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36 KAKAOTALK 10.8.0";

test.beforeEach(async ({ page }) => skipIntro(page));

async function expectNoAxeViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
}

test("shell renders the tab bar with 44px targets and no axe violations", async ({ page }) => {
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("link")).toHaveCount(4);
  await expect(nav.getByRole("link", { name: "Tables" })).toHaveAttribute("aria-current", "page");
  for (const link of await nav.getByRole("link").all()) {
    const box = await link.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    expect(box!.width).toBeGreaterThanOrEqual(44);
  }
  await expectNoAxeViolations(page);
});

test("signed-out tap on My opens the sign-in sheet and keeps the intent", async ({ page, context }) => {
  await page.goto("/");
  await waitForHydration(page);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "My" }).click();
  await expect(page.getByRole("dialog", { name: "Sign in to continue" })).toBeVisible();
  expect(new URL(page.url()).pathname).toBe("/");
  const cookie = (await context.cookies()).find((c) => c.name === "jt_intent");
  expect(decodeURIComponent(cookie?.value ?? "")).toBe(JSON.stringify({ kind: "navigate", to: "/my" }));
  await expectNoAxeViolations(page);
});

test.describe("KakaoTalk in-app browser", () => {
  test.use({ userAgent: KAKAO_UA });

  test("shows the open-in-browser banner", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByText("Open in your browser to sign in")).toBeVisible();
    await expect(page.getByRole("button", { name: "Open in browser" })).toBeVisible();
    await expectNoAxeViolations(page);
  });
});

test("regular browser has no in-app banner", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
  await expect(page.getByText("Open in your browser to sign in")).toHaveCount(0);
});

test("offline shows the banner and disables write buttons with a reason", async ({ page, context }) => {
  await page.goto("/dev/ui");
  await expect(page.getByRole("heading", { name: "UI components" })).toBeVisible();
  await context.setOffline(true);
  await expect(page.getByText("You're offline")).toBeVisible();
  const reason = page.locator("#jt-offline-reason");
  await expect(reason).toHaveText("Actions that need the internet are paused until you're back online.");

  const primary = page.locator('main button[data-variant="primary"]').first();
  await expect(primary).toHaveAttribute("aria-disabled", "true");
  await expect(primary).toHaveAttribute("aria-describedby", /jt-offline-reason/);
  await expectNoAxeViolations(page);

  await context.setOffline(false);
  await expect(page.getByText("You're offline")).toHaveCount(0);
  await expect(primary).not.toHaveAttribute("aria-disabled", "true");
});

test.describe("desktop", () => {
  test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false, deviceScaleFactor: 1 });

  test("content is a 448px centered column on --jt-bg", async ({ page }) => {
    await page.goto("/");
    const column = page.locator('[data-slot="app-column"]');
    const box = (await column.boundingBox())!;
    expect(box.width).toBe(448);
    expect(Math.round(box.x)).toBe((1280 - 448) / 2);
    const nav = (await page.getByRole("navigation", { name: "Main" }).boundingBox())!;
    expect(nav.width).toBe(448);
    expect(Math.round(nav.x)).toBe((1280 - 448) / 2);

    const bodyBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    const tokenBg = await page.evaluate(() => {
      const probe = document.createElement("div");
      probe.style.backgroundColor = "var(--jt-bg)";
      document.body.append(probe);
      const value = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return value;
    });
    expect(bodyBg).toBe(tokenBg);
  });
});
