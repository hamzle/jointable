import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { DETAILS_SCHEMAS } from "@/lib/slot/create-details";
import { skipIntro, waitForHydration } from "./support/page";
import { adminClient, createTestUser, deleteTestUser, markOnboarded, signInContext } from "./support/supabase";

// JT-304: 개설 4단계(인원, 옵션). 남성 호스트로 Women only 비활성과 Zod 검사를 확인한다
test.describe.configure({ mode: "serial" });

type User = { id: string; email: string; password: string };
let host: User;

test.beforeAll(async () => {
  host = await createTestUser();
  await markOnboarded(host.id);
  await adminClient().from("users").update({ gender: "male" }).eq("id", host.id).throwOnError();
  // 본인 인증만 있고 SNS 계정은 없는 호스트: 공개 토글이 비활성이어야 한다
  await adminClient()
    .from("identity_verifications")
    .insert({ user_id: host.id, provider: "e2e", method: "phone" })
    .throwOnError();
});

test.afterAll(async () => {
  if (host) await deleteTestUser(host.id);
});

test.beforeEach(async ({ page, context, baseURL }) => {
  await skipIntro(page);
  await signInContext(context, baseURL!, host);
});

async function toWho(page: Page) {
  await page.goto("/slots/new");
  await waitForHydration(page);
  await page.getByRole("radio", { name: "Korean Meal" }).check();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByTestId("venue-panel").getByRole("radio", { name: /Yeonnam Hansang/ }).check();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  const first = await page.getByTestId("start-time").locator("option:not([disabled])").first().getAttribute("value");
  await page.getByTestId("start-time").selectOption(first!);
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByText("Step 4 of 5")).toBeVisible();
}

test("a male host sees Women only off with the reason", async ({ page }) => {
  await toWho(page);
  const womenOnly = page.getByRole("switch", { name: "Women only" });
  await expect(womenOnly).toBeDisabled();
  await expect(page.getByText("Women-only tables can be hosted by people who chose Female.")).toBeVisible();
  // 호스트 계정은 항상 공개라 토글 대신 안내(JT-311)
  await expect(page.getByRole("switch", { name: /Share my social accounts/ })).toHaveCount(0);
  await expect(page.getByTestId("host-link-note")).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test("min 5 and max 4 is stopped next to the input", async ({ page }) => {
  await toWho(page);
  await page.getByRole("spinbutton", { name: "Seats to confirm" }).fill("5");
  await page.getByRole("spinbutton", { name: "Max seats" }).fill("4");
  await page.getByRole("textbox", { name: "Title" }).fill("Bibimbap night");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByText("Step 4 of 5")).toBeVisible();
  const max = page.getByRole("spinbutton", { name: "Max seats" });
  await expect(max).toHaveAttribute("aria-invalid", "true");
  await expect(max).toBeFocused();
  await expect(page.getByText("Max seats can't be fewer than seats to confirm.")).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  await max.fill("6");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByText("Step 5 of 5")).toBeVisible();
});

test("every category code in the DB has a details schema", async () => {
  const { data } = await adminClient().from("activity_categories").select("code").throwOnError();
  expect(Object.keys(DETAILS_SCHEMAS).sort()).toEqual(data.map((c) => c.code).sort());
});
