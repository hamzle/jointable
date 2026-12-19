import { expect, test } from "@playwright/test";

import { waitForHydration } from "./support/page";

// JT-203: 카드 링크와 버튼의 포커스, 카드 전체 탭 영역. axe는 갤러리 전체 검사가 맡는다.
const FOCUS = "rgb(39, 56, 140)"; // --jt-focus

test.beforeEach(async ({ page }) => {
  await page.goto("/dev/ui");
  await waitForHydration(page);
  await expect(page.getByRole("heading", { name: "SlotCard" })).toBeVisible();
});

test("Tab reaches the card link and the action button separately with the focus ring", async ({ page }) => {
  const card = page.getByTestId("card-hotel").getByRole("article");
  const link = card.getByRole("link");
  const button = card.getByRole("button", { name: "Join this table" });

  await link.focus();
  await expect(link).toBeFocused();
  // 키보드 포커스로 만들기 위해 이전 요소에서 Tab으로 들어온다
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(link).toBeFocused();
  const ring = await card.evaluate((el) => {
    const style = getComputedStyle(el);
    return { color: style.outlineColor, width: style.outlineWidth, style: style.outlineStyle };
  });
  expect(ring).toEqual({ color: FOCUS, width: "2px", style: "solid" });

  await page.keyboard.press("Tab"); // 계정 인증 배지
  await expect(card.getByRole("button", { name: "Account verified" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(button).toBeFocused();
  // 버튼은 색 전환(120ms)이 있어 값이 바뀔 때까지 기다린다
  await expect(button).toHaveCSS("outline-color", FOCUS);
  expect(await card.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe("none");
});

test("tapping anywhere on the card opens the detail page, but the button does not", async ({ page }) => {
  const card = page.getByTestId("card-hotel").getByRole("article");
  await card.getByRole("button", { name: "Join this table" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Join tapped" })).toBeVisible();
  expect(new URL(page.url()).pathname).toBe("/dev/ui");

  // 카드 아무 곳(장소 줄)을 누르면 카드 링크(::after)가 받는다
  await card.getByTestId("place").scrollIntoViewIfNeeded();
  await card.getByTestId("place").click({ force: true });
  await expect(page).toHaveURL(/\/slots\/00000000-0000-4000-c000-00000000d001$/);
});

test("labels: today, tomorrow and a weekday date; area without hotel; fallback for unreadable venue", async ({ page }) => {
  await expect(page.getByTestId("card-hotel").getByTestId("day-label")).toHaveText("Today");
  await expect(page.getByTestId("card-area").getByTestId("day-label")).toHaveText("Tomorrow");
  await expect(page.getByTestId("card-flagged").getByTestId("day-label")).toHaveText("Wed, Dec 23");
  await expect(page.getByTestId("card-hotel").getByTestId("place")).toHaveText("Jeon's Grill, 7 min walk from your hotel");
  await expect(page.getByTestId("card-area").getByTestId("place")).toHaveText("Jeon's Grill, Hongdae / Yeonnam");
  await expect(page.getByTestId("card-flagged").getByTestId("place")).toHaveText("Venue details aren't available right now");
});
