import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import { waitForHydration } from "./support/page";

// JT-202: 배지 시트와 국가 코드 표기. 갤러리 전체 axe·44px 검사는 ui-components.spec.ts가 맡는다.
test.beforeEach(async ({ page }) => {
  await page.goto("/dev/ui");
  await waitForHydration(page);
  await expect(page.getByRole("heading", { name: "Profile and badges" })).toBeVisible();
});

test("country code stays readable even if the flag glyph is missing", async ({ page }) => {
  // 국기 이모지 글꼴이 없는 환경을 흉내 낸다: 이모지 영역을 숨겨도 코드가 보인다
  await page.addStyleTag({ content: '[data-slot="profile-chip"] [aria-hidden]:not([data-testid]) { visibility: hidden; }' });
  await expect(page.getByTestId("profile-host").getByTestId("country-code")).toHaveText("US");
  await expect(page.getByTestId("profile-host").getByTestId("country-code")).toBeVisible();
});

test("trust badge opens the explanation sheet and passes axe", async ({ page }) => {
  await page.getByTestId("profile-host").getByRole("button", { name: "Account verified" }).click();
  const sheet = page.getByRole("dialog", { name: "Account verified" });
  await expect(sheet).toContainText("We confirmed this person owns the account. It doesn't guarantee safety.");
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(violations.map((v) => v.id)).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(page.getByTestId("profile-host").getByRole("button", { name: "Account verified" })).toBeFocused();
});

test("public venues get no badge", async ({ page }) => {
  await expect(page.getByTestId("badge-tags").locator('[data-slot="venue-badge"]')).toHaveCount(2);
});
