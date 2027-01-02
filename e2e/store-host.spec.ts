import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import { skipIntro, waitForHydration } from "./support/page";
import { adminClient, createTestUser, deleteTestUser, markOnboarded, signInContext } from "./support/supabase";

// JT-312a 점포 호스트(D-21a·b): 전환, 주소 검사, 자기 점포 개설, 배지와 점포 주소 링크
test.describe.configure({ mode: "serial" });

type User = { id: string; email: string; password: string };
let store: User;
let viewer: User;
let slotUrl = "";
const run = Date.now().toString(36);
const storeName = `E2E Store ${run}`;
const storeUrl = `https://map.naver.com/p/e2e-${run}`;

test.beforeAll(async () => {
  [store, viewer] = await Promise.all([createTestUser(), createTestUser()]);
  // 점포 계정은 SNS도 본인 인증도 없다
  await Promise.all([markOnboarded(store.id), markOnboarded(viewer.id)]);
});

test.afterAll(async () => {
  if (store) await adminClient().from("slots").delete().eq("host_id", store.id);
  for (const user of [store, viewer]) if (user) await deleteTestUser(user.id);
});

test.beforeEach(async ({ page }) => {
  await skipIntro(page);
});

test("a store link must be an allowed map or https address, then the account can host", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, store);
  await page.goto("/me/trust");
  await waitForHydration(page);
  await expect(page.getByTestId("host-eligibility")).toHaveAttribute("data-eligible", "false");

  await page.getByRole("button", { name: "Host as a store" }).click();
  const sheet = page.getByRole("dialog", { name: "Host as a store" });
  await sheet.getByLabel("Store name").fill(storeName);
  await sheet.getByLabel("Address").fill("Seoul Mapo-gu 1");
  const link = sheet.getByLabel("Map link or website");
  for (const bad of ["http://mapo-kitchen.example.com", "https://naver.me/abc"]) {
    await link.fill(bad);
    await sheet.getByRole("button", { name: "Save store" }).click();
    await expect(link).toHaveAttribute("aria-invalid", "true");
  }
  expect((await adminClient().from("store_hosts").select("user_id").eq("user_id", store.id)).data).toEqual([]);

  await link.fill(storeUrl);
  expect((await new AxeBuilder({ page }).include('[role="dialog"]').analyze()).violations).toEqual([]);
  await sheet.getByRole("button", { name: "Save store" }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByTestId("store-summary")).toContainText(storeName);
  await expect(page.getByTestId("store-summary").getByRole("link", { name: "Naver Map" })).toHaveAttribute("href", storeUrl);
  await expect(page.getByTestId("host-eligibility")).toHaveAttribute("data-eligible", "true");
  await expect(page.getByTestId("host-eligibility")).toHaveAttribute("data-verified", "false");
});

test("the store opens a table at its own store with a host code and the unverified badge", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, store);
  await page.goto("/slots/new");
  await waitForHydration(page);
  await page.getByRole("radio", { name: "Korean Meal" }).check();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByTestId("venue-tabs").getByRole("tab", { name: "Your store" }).click();
  await page.getByTestId("venue-panel").getByRole("radio", { name: new RegExp(storeName) }).check();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  const first = await page.getByTestId("start-time").locator("option:not([disabled])").first().getAttribute("value");
  await page.getByTestId("start-time").selectOption(first!);
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("textbox", { name: "Title" }).fill(`Store table ${run}`);
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByTestId("review-host-code")).toBeVisible();
  await page.getByRole("button", { name: "Host this table" }).click();
  await expect(page).toHaveURL(/\/slots\/[0-9a-f-]{36}$/);
  slotUrl = new URL(page.url()).pathname;

  const { data } = await adminClient()
    .from("slots")
    .select("checkin_method, venue_source, approval_id")
    .eq("host_id", store.id)
    .throwOnError();
  expect(data).toEqual([{ checkin_method: "host_code", venue_source: "store", approval_id: null }]);
});

test("signed-in people see the unverified badge and the store link before joining", async ({ page, context, baseURL }) => {
  expect(slotUrl).not.toBe("");
  await signInContext(context, baseURL!, viewer);
  await page.goto(slotUrl);
  await waitForHydration(page);
  const host = page.getByTestId("host");
  await expect(host.getByText("Account not verified")).toBeVisible();
  await host.getByRole("button", { name: /^View accounts/ }).click();
  const sheet = page.getByRole("dialog", { name: /accounts$/ });
  await expect(sheet.getByTestId("host-store")).toContainText(storeName);
  await sheet.getByRole("button", { name: "Open Naver Map profile" }).click();
  const notice = page.getByRole("dialog", { name: "You're leaving JoinTable" });
  await expect(notice.getByRole("link", { name: "Continue to Naver Map" })).toHaveAttribute("href", storeUrl);
});

test("signed out: no store link", async ({ page }) => {
  expect(slotUrl).not.toBe("");
  await page.goto(slotUrl);
  await waitForHydration(page);
  await expect(page.getByTestId("host").getByText("Account not verified")).toBeVisible();
  await expect(page.getByTestId("host").getByRole("button", { name: /^View accounts/ })).toHaveCount(0);
});
