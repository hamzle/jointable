import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import { skipIntro, waitForHydration } from "./support/page";
import { adminClient, createTestUser, deleteTestUser, markOnboarded, signInContext } from "./support/supabase";

// JT-605: Me의 이메일 알림 토글, 앱 언어 저장(메일 언어), 발송 라우트 보호
test.describe.configure({ mode: "serial" });

type User = { id: string; email: string; password: string };
let user: User;

const settings = async () =>
  (await adminClient().from("users").select("email_notifications, locale").eq("id", user.id).single().throwOnError()).data;

test.beforeAll(async () => {
  user = await createTestUser();
  await markOnboarded(user.id);
});

test.afterAll(async () => {
  if (user) await deleteTestUser(user.id);
});

test.beforeEach(async ({ page }) => {
  await skipIntro(page);
});

test("turning email alerts off and on from Me", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, user);
  await page.goto("/me");
  await waitForHydration(page);
  const toggle = page.getByRole("switch", { name: "Email me about my tables" });
  await expect(toggle).toBeChecked();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  await toggle.click();
  await expect(page.getByText("Email alerts are off.")).toBeVisible();
  await expect(toggle).not.toBeChecked();
  await expect.poll(async () => (await settings()).email_notifications).toBe(false);

  await toggle.click();
  await expect(page.getByText("Email alerts are on.")).toBeVisible();
  await expect.poll(async () => (await settings()).email_notifications).toBe(true);
});

test("changing the app language saves it for emails", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, user);
  await page.goto("/me");
  await waitForHydration(page);
  await page.getByRole("combobox", { name: "Language", exact: true }).selectOption("ko");
  await expect(page.getByRole("switch", { name: "내 모임 소식을 이메일로 받기" })).toBeVisible();
  await expect.poll(async () => (await settings()).locale).toBe("ko");
});

test("signed out: no email setting on Me", async ({ page }) => {
  await page.goto("/me");
  await expect(page.getByText("Sign in to see your profile")).toBeVisible();
  await expect(page.getByRole("switch")).toHaveCount(0);
});

test("the send route refuses calls without the cron secret", async ({ request }) => {
  const res = await request.post("/api/cron/email");
  expect([401, 503]).toContain(res.status());
  expect((await res.json()).ok).toBe(false);
});
