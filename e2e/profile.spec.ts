import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import { skipIntro, waitForHydration } from "./support/page";
import { adminClient, createTestUser, deleteTestUser, markOnboarded, signInContext } from "./support/supabase";

// JT-505: 내 프로필(/me). 표시 이름·사용 언어 수정, 성별·국적·연령대 읽기 전용, 로그아웃
test.describe.configure({ mode: "serial" });

type User = { id: string; email: string; password: string };
let user: User;

const row = async () =>
  (
    await adminClient()
      .from("users")
      .select("display_name, languages, gender, nationality, age_group, locale, email_notifications")
      .eq("id", user.id)
      .single()
      .throwOnError()
  ).data;

test.beforeAll(async () => {
  user = await createTestUser();
  await markOnboarded(user.id);
  await adminClient().from("users").update({ display_name: "Mina Park", languages: ["KO", "EN"] }).eq("id", user.id).throwOnError();
});

test.afterAll(async () => {
  if (user) await deleteTestUser(user.id);
});

test.beforeEach(async ({ page }) => {
  await skipIntro(page);
});

test("gender, country and age group are read-only with a support note", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, user);
  await page.goto("/me");
  await waitForHydration(page);

  const about = page.getByRole("region", { name: "About you" });
  await expect(about.getByTestId("me-gender")).toHaveText("Female");
  await expect(about.getByTestId("me-country")).toContainText("(US)");
  await expect(about.getByText("30s")).toBeVisible();
  await expect(about.getByTestId("me-support-note")).toContainText("To change these, contact support.");
  // 수정 컨트롤이 없다
  await expect(about.locator("input, select, textarea, button")).toHaveCount(0);
  await expect(page.getByRole("radio")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Verification" })).toHaveAttribute("href", "/me/trust");
  await expect(page.getByRole("link", { name: "Blocked people" })).toHaveAttribute("href", "/me/blocks");
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test("saving the display name updates only display_name", async ({ page, context, baseURL }) => {
  const before = await row();
  await signInContext(context, baseURL!, user);
  await page.goto("/me");
  await waitForHydration(page);

  const input = page.getByLabel("Display name");
  await expect(input).toHaveValue("Mina Park");
  await expect(page.getByText("Others see only your first name.", { exact: false })).toBeVisible();

  await input.fill("x".repeat(31));
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Use 30 characters or fewer.")).toBeVisible();

  await input.fill("  Mina Kim ");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Your name is saved.")).toBeVisible();
  await expect(input).toHaveValue("Mina Kim");
  await expect.poll(async () => (await row()).display_name).toBe("Mina Kim");
  expect({ ...(await row()), display_name: before.display_name }).toEqual(before);
});

test("changing the languages I speak", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, user);
  await page.goto("/me");
  await waitForHydration(page);

  const save = page.getByRole("button", { name: "Save languages" });
  await expect(save).toHaveAttribute("aria-disabled", "true");
  await page.getByRole("button", { name: "Korean" }).click();
  await page.getByRole("button", { name: "Japanese" }).click();
  await save.click();
  await expect(page.getByText("Your languages are saved.")).toBeVisible();
  await expect.poll(async () => (await row()).languages).toEqual(["EN", "JA"]);
});

test("signing out goes back to tables", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, user);
  await page.goto("/me");
  await waitForHydration(page);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/me");
  await expect(page.getByText("Sign in to see your profile")).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
});
