import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { skipIntro, waitForHydration } from "./support/page";
import { adminClient, createTestUser, deleteTestUser, markOnboarded, signInContext } from "./support/supabase";

// JT-303: 개설 3단계(시간). 범위는 activity_categories.rules 값에서 온다
test.describe.configure({ mode: "serial" });

type User = { id: string; email: string; password: string };
let host: User;
const HOUR = 3_600_000;
const MANGWON = "00000000-0000-4000-8000-000000000301"; // 요청 승인이 필요한 비제휴 장소

test.beforeAll(async () => {
  host = await createTestUser();
  await markOnboarded(host.id);
  await adminClient()
    .from("social_links")
    .insert({ user_id: host.id, platform: "instagram", handle: `t${host.id.slice(0, 8)}`, verification: "verified_manual" })
    .throwOnError();
});

test.afterAll(async () => {
  if (host) await deleteTestUser(host.id);
});

test.beforeEach(async ({ page, context, baseURL }) => {
  await skipIntro(page);
  await signInContext(context, baseURL!, host);
});

async function toTime(page: Page, category: string, place: RegExp, tab = "Partner places") {
  await page.goto("/slots/new");
  await waitForHydration(page);
  await page.getByRole("radio", { name: category }).check();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("tab", { name: tab }).click();
  await page.getByTestId("venue-panel").getByRole("radio", { name: place }).check();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByText("Step 3 of 5")).toBeVisible();
}

/** 날짜 칩을 차례로 눌러 모든 날짜의 선택 가능/불가 시각을 모은다 */
async function collectTimes(page: Page) {
  const days = page.getByTestId("start-days").locator("label");
  const enabled: number[] = [];
  const disabled: number[] = [];
  for (let i = 0; i < (await days.count()); i++) {
    await days.nth(i).click();
    const options = await page.getByTestId("start-time").locator("option").evaluateAll((list) =>
      (list as HTMLOptionElement[]).filter((o) => o.value).map((o) => ({ value: o.value, disabled: o.disabled })),
    );
    for (const o of options) (o.disabled ? disabled : enabled).push(Date.parse(o.value));
  }
  return { days: await days.count(), enabled, disabled };
}

test("partner dining: only 3 to 72 hours ahead, in Seoul time", async ({ page }) => {
  const before = Date.now();
  await toTime(page, "Korean Meal", /Yeonnam Hansang/);
  const after = Date.now();
  await expect(page.getByText("Seoul time", { exact: true })).toHaveCount(1);
  await expect(page.getByTestId("start-range")).toContainText("Start between");
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  const { enabled, disabled } = await collectTimes(page);
  expect(enabled.length).toBeGreaterThan(100);
  for (const t of enabled) {
    expect(t).toBeGreaterThanOrEqual(before + 3 * HOUR);
    expect(t).toBeLessThanOrEqual(after + 72 * HOUR);
    expect(t % (30 * 60_000)).toBe(0);
  }
  // 경계 바로 바깥 시각은 비활성으로 보인다.
  // 서울 저녁에는 오늘 고를 수 있는 시각이 없어 오늘 칩이 빠지므로, 첫 날짜가 최소 여유 시각을 포함할 때만 이른 쪽을 본다
  const firstShown = Math.min(...enabled, ...disabled);
  if (firstShown < after + 3 * HOUR) expect(disabled.some((t) => t < after + 3 * HOUR)).toBe(true);
  expect(disabled.some((t) => t > before + 72 * HOUR)).toBe(true);

  await expect(page.getByRole("button", { name: "Next", exact: true })).toHaveAttribute("aria-disabled", "true");
  await page.getByTestId("start-days").locator("label").first().click();
  const first = await page.getByTestId("start-time").locator("option:not([disabled])").first().getAttribute("value");
  await page.getByTestId("start-time").selectOption(first!);
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByText("Step 4 of 5")).toBeVisible();
});

test("changing the category rules in the DB changes the range without a deploy", async ({ page }) => {
  const db = adminClient();
  const { data: original } = await db
    .from("activity_categories")
    .select("rules")
    .eq("code", "dining_drink")
    .single()
    .throwOnError();
  await db
    .from("activity_categories")
    .update({ rules: { ...(original.rules as object), min_lead_hours: 5, max_lead_hours: 24 } })
    .eq("code", "dining_drink")
    .throwOnError();
  try {
    const before = Date.now();
    await toTime(page, "Chimaek & BBQ", /Seogyo Chicken Pub/);
    const after = Date.now();
    const { days, enabled } = await collectTimes(page);
    expect(days).toBeLessThanOrEqual(2);
    expect(Math.min(...enabled)).toBeGreaterThanOrEqual(before + 5 * HOUR);
    expect(Math.min(...enabled)).toBeLessThan(after + 5 * HOUR + 30 * 60_000);
    expect(Math.max(...enabled)).toBeLessThanOrEqual(after + 24 * HOUR);
  } finally {
    await db.from("activity_categories").update({ rules: original.rules }).eq("code", "dining_drink").throwOnError();
  }
});

test("START_TOO_SOON from the server goes back to step 3 with the hours", async ({ page }) => {
  // 화면이 범위를 계산한 뒤 DB 규칙이 바뀐 경우: create_slot이 최종 판단한다(JT-305)
  const db = adminClient();
  const { data: original } = await db
    .from("activity_categories")
    .select("rules")
    .eq("code", "dining_drink")
    .single()
    .throwOnError();
  try {
    await toTime(page, "Chimaek & BBQ", /Seogyo Chicken Pub/);
    await page.getByTestId("start-days").locator("label").first().click();
    const first = await page.getByTestId("start-time").locator("option:not([disabled])").first().getAttribute("value");
    await page.getByTestId("start-time").selectOption(first!);
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await page.getByRole("textbox", { name: "Title" }).fill("E2E too soon");
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(page.getByText("Step 5 of 5")).toBeVisible();

    await db
      .from("activity_categories")
      .update({ rules: { ...(original.rules as object), min_lead_hours: 80 } })
      .eq("code", "dining_drink")
      .throwOnError();
    await page.getByRole("button", { name: "Host this table" }).click();
    await expect(page.getByText("Step 3 of 5")).toBeVisible();
    await expect(page.getByTestId("start-error")).toHaveText("Start time must be at least 80 hours from now.");
    await expect(page.getByTestId("start-time")).toHaveAttribute("aria-invalid", "true");
    const { count } = await db.from("slots").select("id", { count: "exact", head: true }).eq("host_id", host.id);
    expect(count).toBe(0);
  } finally {
    await db.from("activity_categories").update({ rules: original.rules }).eq("code", "dining_drink").throwOnError();
  }
});

test("an approved request keeps the start inside the approved window", async ({ page }) => {
  // 30시간 뒤 정각(30분 단위)부터 3시간. 모임 길이(90분)를 빼면 시작은 4개 시각만 된다
  const start = Math.ceil((Date.now() + 30 * HOUR) / (30 * 60_000)) * 30 * 60_000;
  const { data } = await adminClient()
    .from("venue_requests")
    .insert({
      user_id: host.id,
      category_code: "dining_meal",
      place_name: "Mangwon Noodle House",
      desired_start: new Date(start).toISOString(),
      party_size: 4,
      status: "approved",
      approved_venue_id: MANGWON,
      approved_start: new Date(start).toISOString(),
      approved_end: new Date(start + 3 * HOUR).toISOString(),
      approved_party_max: 4,
    })
    .select("id")
    .single()
    .throwOnError();
  try {
    await toTime(page, "Korean Meal", /Mangwon Noodle House/, "Confirmed places");
    await expect(page.getByTestId("approved-window")).toContainText("up to 4 people");
    const { enabled, disabled } = await collectTimes(page);
    expect(enabled).toEqual([0, 1, 2, 3].map((i) => start + i * 30 * 60_000));
    // 같은 날의 나머지 시각은 모두 비활성으로 보인다(승인 시간대가 자정에 걸쳐도 성립)
    expect(disabled.length).toBeGreaterThan(0);
    expect(disabled.every((t) => t < start || t > start + 90 * 60_000)).toBe(true);
  } finally {
    await adminClient().from("venue_requests").delete().eq("id", data.id);
  }
});
