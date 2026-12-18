import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import { skipIntro, waitForHydration } from "./support/page";
import { adminClient, createTestUser, deleteTestUser, markOnboarded, signInContext } from "./support/supabase";

// JT-305: 개설 5단계(확인과 생성). 실제 create_slot으로 모임을 만든다
type User = { id: string; email: string; password: string };
let host: User;

test.beforeAll(async () => {
  host = await createTestUser();
  await markOnboarded(host.id);
  await adminClient()
    .from("social_links")
    .insert({ user_id: host.id, platform: "instagram", handle: `r${host.id.slice(0, 8)}`, verification: "verified_manual" })
    .throwOnError();
});

test.afterAll(async () => {
  if (!host) return;
  await adminClient().from("slots").delete().eq("host_id", host.id);
  await deleteTestUser(host.id);
});

test.beforeEach(async ({ page, context, baseURL }) => {
  await skipIntro(page);
  await signInContext(context, baseURL!, host);
});

test("Host this table creates an open table with one seat taken, once", async ({ page }) => {
  const title = `E2E bibimbap ${Date.now()}`;
  await page.goto("/slots/new");
  await waitForHydration(page);
  await page.getByRole("radio", { name: "Korean Meal" }).check();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByTestId("venue-panel").getByRole("radio", { name: /Jongno Alley BBQ/ }).check();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  // 다른 테스트의 모임과 겹치지 않도록 가장 늦은 날의 마지막 시각
  await page.getByTestId("start-days").locator("label").last().click();
  const last = await page.getByTestId("start-time").locator("option:not([disabled])").last().getAttribute("value");
  await page.getByTestId("start-time").selectOption(last!);
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("textbox", { name: "Title" }).fill(title);
  await page.getByRole("button", { name: "Next", exact: true }).click();

  await expect(page.getByText("Step 5 of 5")).toBeVisible();
  await expect(page.getByTestId("review-free-cancel")).toContainText("Free cancel until");
  await expect(page.getByTestId("review-auto-cancel")).toHaveText(
    "If fewer than 4 people join by 1 hour before the start, this table is cancelled automatically.",
  );
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  // 연속 탭: RPC는 한 번만
  await page.getByRole("button", { name: "Host this table" }).dblclick();
  await expect(page).toHaveURL(/\/slots\/[0-9a-f-]{36}$/);
  await expect(page.getByText("Table created")).toBeVisible();
  await expect(page.getByText("1 of 6 seats taken")).toBeVisible();

  const { data } = await adminClient()
    .from("slots")
    .select("id, status, joined_count, start_time, title")
    .eq("host_id", host.id)
    .eq("title", title)
    .throwOnError();
  expect(data).toHaveLength(1);
  expect(data[0]).toMatchObject({ status: "open", joined_count: 1, title });
  expect(Date.parse(data[0]!.start_time)).toBe(Date.parse(last!));
  expect(page.url()).toContain(`/slots/${data[0]!.id}`);
});
