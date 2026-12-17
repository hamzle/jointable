import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

import { skipIntro, waitForHydration } from "./support/page";
import {
  adminClient,
  createSlotFixture,
  createTestUser,
  deleteSlotFixture,
  deleteTestUser,
  markOnboarded,
} from "./support/supabase";

// JT-204: 피드 조회, 정렬, 필터, 그룹 탭, 빈 상태. 다른 스펙도 모임을 만들므로 이 파일의 모임은 고유 제목으로 찾는다.
// 그룹 탭 테스트는 카테고리 플래그(전역)를 바꾸므로 이 파일은 순서대로 돈다.
test.describe.configure({ mode: "serial" });

const run = randomUUID().slice(0, 8);
const titles = { a: `Feed A ${run}`, b: `Feed B ${run}`, full: `Feed full ${run}`, women: `Feed women ${run}` };
const users: { id: string }[] = [];
const slots: string[] = [];

test.beforeAll(async () => {
  for (let i = 0; i < 4; i += 1) {
    const user = await createTestUser();
    await markOnboarded(user.id);
    users.push(user);
  }
  await adminClient().from("users").update({ display_name: "Anna Kim" }).eq("id", users[0]!.id).throwOnError();
  // 다른 스펙과 겹치지 않는 시각: 이틀 뒤, 분 단위를 run마다 다르게
  const start = new Date(Date.now() + 50 * 60 * 60 * 1000);
  start.setUTCSeconds(0, 0);
  slots.push(
    await createSlotFixture({ hostId: users[0]!.id, guestIds: [users[3]!.id], title: titles.a, start, min: 4, max: 6, joinedCount: 3 }),
    await createSlotFixture({ hostId: users[1]!.id, title: titles.b, start, min: 4, max: 6, joinedCount: 1 }),
    await createSlotFixture({ hostId: users[2]!.id, title: titles.full, start, min: 4, max: 6, joinedCount: 6, status: "full" }),
  );
  const later = new Date(start.getTime() + 3 * 60 * 60 * 1000);
  slots.push(
    await createSlotFixture({ hostId: users[0]!.id, title: titles.women, start: later, min: 4, max: 6, joinedCount: 1, womenOnly: true }),
  );
});

test.afterAll(async () => {
  for (const id of slots) await deleteSlotFixture(id);
  for (const user of users) await deleteTestUser(user.id);
  await setCategoryEnabled("tour_palace", false);
});

async function setCategoryEnabled(code: string, enabled: boolean) {
  await adminClient().from("activity_categories").update({ enabled }).eq("code", code).throwOnError();
}

function card(page: Page, title: string) {
  return page.locator('[data-slot="slot-card"]').filter({ has: page.getByRole("link", { name: title, exact: true }) });
}

async function ourOrder(page: Page) {
  const all = await page.locator('[data-slot="slot-card"] [data-card-link]').allTextContents();
  return all.filter((text) => text.endsWith(run));
}

test.beforeEach(async ({ page }) => {
  await skipIntro(page);
});

test("signed-out visitors see sorted cards with the participant summary and no group tabs", async ({ page }) => {
  await page.goto("/");
  await expect(card(page, titles.a)).toBeVisible();
  // Phase 1 시드: dining 그룹만 enabled
  await expect(page.getByTestId("group-tabs")).toHaveCount(0);
  // 같은 시각: A(3/6) → B(1/6) → full, 다른 시각의 women 모임은 뒤
  expect(await ourOrder(page)).toEqual([titles.a, titles.b, titles.full, titles.women]);

  const a = card(page, titles.a);
  await expect(a.getByRole("img", { name: /3 of 6 seats taken/ })).toBeVisible();
  await expect(a.getByText("Anna", { exact: true })).toBeVisible();
  await expect(a.getByText("JoinTable partner")).toBeVisible();
  await expect(a.getByText("Free side dish for the table")).toBeVisible();
  await expect(card(page, titles.full).locator("[data-status=full]")).toHaveText("Full");
  await expect(page.getByRole("button", { name: "Host a table" })).toBeVisible();

  const axe = await new AxeBuilder({ page }).include("main").analyze();
  expect(axe.violations).toEqual([]);
});

test("filters live in the address and narrow the list", async ({ page }) => {
  await page.goto("/");
  await waitForHydration(page);
  await page.getByRole("button", { name: "Women-only tables" }).click();
  await expect(page).toHaveURL(/\?women=1$/);
  await expect(card(page, titles.women)).toBeVisible();
  await expect(card(page, titles.a)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Women-only tables" })).toHaveAttribute("aria-pressed", "true");

  // 다른 카테고리만 고르면 이 모임들(dining_meal)은 빠진다
  await page.getByRole("button", { name: "Women-only tables" }).click();
  await expect(page).toHaveURL(/\/$/);
  const drinks = page.getByRole("group", { name: "Category" }).getByRole("button").nth(1);
  await drinks.click();
  await expect(page).toHaveURL(/\?cat=dining_drink$/);
  await expect(card(page, titles.a)).toHaveCount(0);

  // 날짜 칩: 이틀 뒤 모임은 "Today"·"Tomorrow"에 없고 "This week"에 있다
  await page.goto("/?date=today");
  await expect(card(page, titles.a)).toHaveCount(0);
  await page.goto("/?date=week");
  await expect(card(page, titles.a)).toBeVisible();
});

test("a hotel context shows walk minutes and can switch areas", async ({ page }) => {
  await page.goto("/?h=h-mono-hongdae");
  await expect(page.getByTestId("feed-context")).toContainText("Hotel Mono Hongdae");
  await expect(card(page, titles.a).getByTestId("place")).toHaveText("Yeonnam Hansang, 9 min walk from your hotel");
  const areas = page.getByRole("group", { name: "Area" });
  await expect(areas.getByRole("button", { name: "Hongdae / Yeonnam" })).toHaveAttribute("aria-pressed", "true");
  await waitForHydration(page);
  await areas.getByRole("button", { name: "Jongno / Euljiro" }).click();
  await expect(page).toHaveURL(/\?area=jongno_euljiro$/);
  await expect(page.getByText("No tables here yet.")).toBeVisible();
  await areas.getByRole("button", { name: "All areas" }).click();
  await expect(page).toHaveURL(/\?area=all$/);
  await expect(card(page, titles.a)).toBeVisible();
});

test("an empty result shows the empty state with Host a table", async ({ page }) => {
  await page.goto("/?area=jongno_euljiro");
  await expect(page.getByText("No tables here yet.")).toBeVisible();
  await expect(page.getByText("Be the first to host one for tonight.")).toBeVisible();
  await waitForHydration(page);
  await page.getByRole("button", { name: "Host a table" }).click();
  // 비로그인: 로그인 시트가 열린다(개설 의도 보존)
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("group tabs appear when a second group is enabled, without code changes", async ({ page }) => {
  await setCategoryEnabled("tour_palace", true);
  try {
    await page.goto("/");
    const tabs = page.getByTestId("group-tabs");
    await expect(tabs.getByRole("link", { name: "Dine" })).toHaveAttribute("aria-current", "page");
    await expect(tabs.getByRole("link", { name: "Explore" })).toBeVisible();
    await expect(card(page, titles.a)).toBeVisible();
    await tabs.getByRole("link", { name: "Explore" }).click();
    await expect(page).toHaveURL(/\?group=tour$/);
    await expect(tabs.getByRole("link", { name: "Explore" })).toHaveAttribute("aria-current", "page");
    await expect(card(page, titles.a)).toHaveCount(0);
  } finally {
    await setCategoryEnabled("tour_palace", false);
  }
});
