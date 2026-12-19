import { expect, test } from "@playwright/test";

import { waitForHydration } from "./support/page";

// JT-201: 실제 브라우저에서 크기, 줄바꿈, 모션(reduced motion 포함)을 본다. axe는 갤러리 전체 검사가 맡는다.
test.beforeEach(async ({ page }) => {
  await page.goto("/dev/ui");
  await expect(page.getByRole("heading", { name: "TableMeter" })).toBeVisible();
  // 서버가 그린 제목은 하이드레이션 전에도 보인다. 클릭이 무시되지 않게 기다린다
  await waitForHydration(page);
});

test("plates are 28px on cards and 36px on detail, 6px apart", async ({ page }) => {
  const card = page.getByTestId("meter-open").locator("[data-seat]");
  const first = (await card.nth(0).boundingBox())!;
  const second = (await card.nth(1).boundingBox())!;
  expect(first.width).toBe(28);
  expect(first.height).toBe(28);
  expect(Math.round(second.x - (first.x + first.width))).toBe(6);
  const detail = (await page.getByTestId("meter-detail").locator("[data-seat]").first().boundingBox())!;
  expect(detail.width).toBe(36);
});

test("more than 12 seats wrap inside the column without overflow", async ({ page }) => {
  const meter = page.getByTestId("meter-wide").getByRole("img");
  const box = (await meter.boundingBox())!;
  const seats = meter.locator("[data-seat]");
  const tops = new Set<number>();
  for (const seat of await seats.all()) {
    const s = (await seat.boundingBox())!;
    tops.add(Math.round(s.y));
    expect(s.x + s.width).toBeLessThanOrEqual(box.x + box.width + 0.5);
  }
  expect(tops.size).toBeGreaterThan(1);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow).toBe(false);
});

test("a new plate grows from 0.85 when a seat fills", async ({ page }) => {
  const live = page.getByTestId("meter-live");
  await live.getByRole("button", { name: "Add a seat" }).click();
  const newest = live.locator('[data-seat="taken"]').nth(3);
  expect(await newest.evaluate((el) => getComputedStyle(el).animationName)).toBe("jt-plate-in");
  await expect(live.getByRole("img")).toHaveAttribute("aria-label", "4 of 6 seats taken. Confirmed, 2 seats left.");
  await expect(live.locator('[data-seat="needed"]')).toHaveCount(0);
});

test.describe("reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("seats change without a transition", async ({ page }) => {
    const live = page.getByTestId("meter-live");
    await live.getByRole("button", { name: "Add a seat" }).click();
    const newest = live.locator('[data-seat="taken"]').nth(3);
    await expect(newest).toBeVisible();
    expect(await newest.evaluate((el) => getComputedStyle(el).animationName)).toBe("none");
    expect(await live.locator("p").nth(1).evaluate((el) => getComputedStyle(el).animationName)).toBe("none");
  });
});
