import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { skipIntro, waitForHydration } from "./support/page";
import { adminClient, createTestUser, deleteTestUser, markOnboarded, signInContext } from "./support/supabase";

// JT-301·JT-310: "Host a table" → 호스트 자격 게이트 또는 1단계. 자격은 SNS 주소(미인증 포함) 또는 본인 인증(D-21)
test.describe.configure({ mode: "serial" });

type User = { id: string; email: string; password: string };
let none: User; // SNS도 본인 인증도 없다
let unverified: User; // 미인증 SNS만 있다
let verified: User; // verified_manual SNS
let later: User; // 게이트를 거쳐 계정을 입력하고 돌아온다

async function addLink(userId: string, verification: string) {
  await adminClient().from("social_links").insert({ user_id: userId, platform: "instagram", handle: `h${userId.slice(0, 8)}`, verification }).throwOnError();
}

test.beforeAll(async () => {
  [none, unverified, verified, later] = await Promise.all([createTestUser(), createTestUser(), createTestUser(), createTestUser()]);
  for (const user of [none, unverified, verified, later]) await markOnboarded(user.id);
  await addLink(unverified.id, "unverified");
  await addLink(verified.id, "verified_manual");
});

test.afterAll(async () => {
  for (const user of [none, unverified, verified, later]) if (user) await deleteTestUser(user.id);
});

test.beforeEach(async ({ page }) => {
  await skipIntro(page);
});

async function hostFromFeed(page: Page) {
  await page.goto("/");
  await waitForHydration(page);
  await page.getByRole("button", { name: "Host a table" }).click();
  await expect(page).toHaveURL(/\/slots\/new$/);
}

test("no social account and no ID check: the gate shows and step 1 does not", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, none);
  await hostFromFeed(page);
  await expect(page.getByRole("heading", { name: "Add a social account to host" })).toBeVisible();
  await expect(page.getByText("Guests don't need to verify.")).toBeVisible();
  await expect(page.getByTestId("create-step-1")).toHaveCount(0);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test("an unverified social account opens step 1 (D-21)", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, unverified);
  await hostFromFeed(page);
  await expect(page.getByTestId("create-step-1")).toBeVisible();
  await expect(page.getByTestId("host-gate")).toHaveCount(0);
});

test("a verified_manual social account opens step 1", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, verified);
  await hostFromFeed(page);
  await expect(page.getByTestId("create-step-1")).toBeVisible();
  await expect(page.getByText("Step 1 of 5")).toBeVisible();
  await expect(page.getByTestId("host-gate")).toHaveCount(0);
});

test("after adding an account from the gate, the kept create intent leads back to step 1", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, later);
  await hostFromFeed(page);
  await waitForHydration(page);
  await page.getByRole("button", { name: "Add an account" }).click();
  await expect(page).toHaveURL(/\/me\/trust$/);
  await expect(page.getByRole("heading", { name: "Verification" })).toBeVisible();

  // SNS 주소를 입력했다(upsert_social_link와 같은 결과). 인증은 하지 않았다
  await addLink(later.id, "unverified");

  await page.getByRole("link", { name: "Back to hosting" }).click();
  await expect(page.getByTestId("create-step-1")).toBeVisible();
  // 이룬 의도는 지워진다
  await expect.poll(async () => (await context.cookies()).some((c) => c.name === "jt_intent")).toBe(false);
});

test("signed out: hosting asks to sign in", async ({ page }) => {
  await page.goto("/slots/new");
  await expect(page.getByText("Sign in to host a table")).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
});
