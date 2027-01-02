import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { skipIntro, waitForHydration } from "./support/page";
import { adminClient, createTestUser, deleteTestUser, markOnboarded, signInContext } from "./support/supabase";

// JT-302: 개설 1단계(카테고리)와 2단계(장소 탭·목록). 장소는 시드 값을 쓴다
test.describe.configure({ mode: "serial" });

type User = { id: string; email: string; password: string };
let host: User;
const MANGWON = "00000000-0000-4000-8000-000000000301"; // 요청 승인이 필요한 비제휴 장소

test.beforeAll(async () => {
  host = await createTestUser();
  await markOnboarded(host.id);
  await adminClient()
    .from("social_links")
    .insert({ user_id: host.id, platform: "instagram", handle: `h${host.id.slice(0, 8)}`, verification: "verified_manual" })
    .throwOnError();
});

test.afterAll(async () => {
  if (host) await deleteTestUser(host.id);
});

test.beforeEach(async ({ page, context, baseURL }) => {
  await skipIntro(page);
  await signInContext(context, baseURL!, host);
});

async function toPlaces(page: Page, category: string) {
  await page.goto("/slots/new");
  await waitForHydration(page);
  await expect(page.getByText("Step 1 of 5")).toBeVisible();
  await page.getByRole("radio", { name: category }).check();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByText("Step 2 of 5")).toBeVisible();
}

const tabNames = (page: Page) => page.getByTestId("venue-tabs").getByRole("tab").allTextContents();
const panel = (page: Page) => page.getByTestId("venue-panel");

test("dining_drink: no Request a place tab, partner bars and restaurants, and Your own place", async ({ page }) => {
  await toPlaces(page, "Chimaek & BBQ");
  expect(await tabNames(page)).toEqual(["Partner places", "Your own place"]);
  await expect(panel(page).getByRole("radio", { name: /Seogyo Chicken Pub/ })).toBeVisible();
  await expect(panel(page).getByRole("radio", { name: /Yeonnam Hansang/ })).toBeVisible();
});

test("dining_meal: four tabs and only places of the allowed types", async ({ page }) => {
  await toPlaces(page, "Korean Meal");
  expect(await tabNames(page)).toEqual(["Partner places", "Confirmed places", "Request a place", "Your own place"]);
  // allowed_venue_types = restaurant: 제휴 주점은 나오지 않는다
  await expect(panel(page).getByRole("radio", { name: /Yeonnam Hansang/ })).toBeVisible();
  await expect(panel(page).getByRole("radio", { name: /Seogyo Chicken Pub/ })).toHaveCount(0);
  await expect(panel(page).getByRole("radio", { name: /Euljiro Nogari/ })).toHaveCount(0);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  await page.getByRole("tab", { name: "Confirmed places" }).click();
  await expect(panel(page).getByRole("radio", { name: /Cheonggye Dumplings/ })).toBeVisible();
  // 승인 요청이 없으면 상시 허용이 아닌 비제휴 장소는 없다
  await expect(panel(page).getByRole("radio", { name: /Mangwon Noodle House/ })).toHaveCount(0);

  await page.getByRole("tab", { name: "Request a place" }).click();
  await expect(panel(page).getByRole("link", { name: "Request a place" })).toHaveAttribute("href", "/slots/request?category=dining_meal");
});

test("an unused approved request adds its place to Confirmed places", async ({ page }) => {
  const start = new Date(Date.now() + 30 * 60 * 60 * 1000);
  const { data } = await adminClient()
    .from("venue_requests")
    .insert({
      user_id: host.id,
      category_code: "dining_meal",
      place_name: "Mangwon Noodle House",
      desired_start: start.toISOString(),
      party_size: 4,
      status: "approved",
      approved_venue_id: MANGWON,
      approved_start: start.toISOString(),
      approved_end: new Date(start.getTime() + 3 * 60 * 60 * 1000).toISOString(),
      approved_party_max: 4,
    })
    .select("id")
    .single()
    .throwOnError();
  try {
    await toPlaces(page, "Korean Meal");
    await page.getByRole("tab", { name: "Confirmed places" }).click();
    const mangwon = panel(page).getByRole("radio", { name: /Mangwon Noodle House/ });
    await expect(mangwon).toBeVisible();
    await expect(panel(page).getByText("Approved for your request")).toBeVisible();
    await mangwon.check();
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(page.getByText("Step 3 of 5")).toBeVisible();
  } finally {
    await adminClient().from("venue_requests").delete().eq("id", data.id);
  }
});
