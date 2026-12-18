import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

import { skipIntro } from "./support/page";
import { adminClient, createSlotFixture, createTestUser, deleteSlotFixture, deleteTestUser, markOnboarded } from "./support/supabase";

// JT-204 그룹 탭: 두 번째 그룹(tour)을 데이터로 켜면 코드 변경 없이 탭이 생긴다.
// activity_categories.enabled는 모든 테스트가 함께 보는 전역 값이라, 이 파일은 별도 프로젝트(global-state)에서
// 다른 테스트가 모두 끝난 뒤 worker 1개로만 돈다(playwright.config.ts). 다른 스펙에서 카테고리 플래그를 바꾸지 않는다.
test.describe.configure({ mode: "serial" });

const title = `Feed groups ${randomUUID().slice(0, 8)}`;
let userId: string;
let slotId: string;

async function setCategoryEnabled(code: string, enabled: boolean) {
  await adminClient().from("activity_categories").update({ enabled }).eq("code", code).throwOnError();
}

function card(page: Page) {
  return page.locator('[data-slot="slot-card"]').filter({ has: page.getByRole("link", { name: title, exact: true }) });
}

test.beforeAll(async () => {
  const user = await createTestUser();
  await markOnboarded(user.id);
  userId = user.id;
  const start = new Date(Date.now() + 50 * 60 * 60 * 1000);
  start.setUTCSeconds(0, 0);
  slotId = await createSlotFixture({ hostId: userId, title, start, min: 4, max: 6 });
});

test.afterAll(async () => {
  await setCategoryEnabled("tour_palace", false);
  await deleteSlotFixture(slotId);
  await deleteTestUser(userId);
});

test.beforeEach(async ({ page }) => {
  await skipIntro(page);
});

test("group tabs appear when a second group is enabled, without code changes", async ({ page }) => {
  await setCategoryEnabled("tour_palace", true);
  try {
    await page.goto("/");
    const tabs = page.getByTestId("group-tabs");
    await expect(tabs.getByRole("link", { name: "Dine" })).toHaveAttribute("aria-current", "page");
    await expect(tabs.getByRole("link", { name: "Explore" })).toBeVisible();
    await expect(card(page)).toBeVisible();
    await tabs.getByRole("link", { name: "Explore" }).click();
    await expect(page).toHaveURL(/\?group=tour$/);
    await expect(tabs.getByRole("link", { name: "Explore" })).toHaveAttribute("aria-current", "page");
    await expect(card(page)).toHaveCount(0);
  } finally {
    await setCategoryEnabled("tour_palace", false);
  }

  // 다시 끄면 탭이 사라진다
  await page.goto("/");
  await expect(card(page)).toBeVisible();
  await expect(page.getByTestId("group-tabs")).toHaveCount(0);
});
