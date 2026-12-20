import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { skipIntro, waitForHydration } from "./support/page";
import { adminClient, createTestUser, deleteTestUser, markOnboarded, signInContext } from "./support/supabase";

// JT-701: 비제휴 장소 요청 시트(04 S4b). 카테고리는 시드 값(dining_meal은 요청 가능, dining_drink는 불가)
test.describe.configure({ mode: "serial" });

type User = { id: string; email: string; password: string };
let host: User;
let unverified: User;

const HOUR = 3_600_000;
const requests = async (userId: string) =>
  (
    await adminClient()
      .from("venue_requests")
      .select("id, category_code, place_name, place_address, place_link, desired_start, party_size, note, status")
      .eq("user_id", userId)
      .order("created_at")
      .throwOnError()
  ).data;

test.beforeAll(async () => {
  host = await createTestUser();
  unverified = await createTestUser();
  await markOnboarded(host.id);
  await markOnboarded(unverified.id);
  await adminClient()
    .from("social_links")
    .insert({ user_id: host.id, platform: "instagram", handle: `h${host.id.slice(0, 8)}`, verification: "verified_manual" })
    .throwOnError();
});

test.afterAll(async () => {
  for (const user of [host, unverified]) if (user) await deleteTestUser(user.id);
});

test.beforeEach(async ({ page }) => {
  await skipIntro(page);
});

test.afterEach(async () => {
  await adminClient().from("venue_requests").delete().eq("user_id", host.id);
});

async function open(page: Page, category = "dining_meal", ready = true) {
  await page.goto(`/slots/request?category=${category}`);
  await waitForHydration(page);
  // 시각 목록은 마운트 뒤 브라우저 시계로 만든다
  if (ready) await expect(page.getByTestId("request-time")).toBeVisible();
}

/** 고를 수 있는 첫 시각(또는 before보다 이른 첫 시각)을 고른다 */
async function fill(page: Page, name = "Hanok Bapsang", before?: number) {
  await page.getByLabel(/Place name/).fill(name);
  const select = page.getByTestId("request-time");
  const values = (await select.locator("option:not([disabled])").evaluateAll((options) =>
    options.map((o) => (o as HTMLOptionElement).value),
  )).filter(Boolean);
  // 경계(24시간) 바로 위 시각은 제출 전에 범위를 벗어날 수 있어 10분 여유가 있는 첫 시각을 고른다
  const value =
    before === undefined
      ? values.find((v) => Date.parse(v) >= Date.now() + 24 * HOUR + 10 * 60_000)
      : values.find((v) => Date.parse(v) < before);
  if (!value) throw new Error("no selectable time");
  await select.selectOption(value);
  return value;
}

test("sending a request from Request a place", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, host);
  await open(page);
  await expect(page.getByRole("heading", { name: "Request a place" })).toBeVisible();
  await expect(page.getByTestId("share-notice")).toContainText("JoinTable doesn't take payments");
  await expect(page.getByTestId("alternatives")).toBeVisible();
  await expect(page.getByTestId("alternatives").getByRole("listitem")).not.toHaveCount(0);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  const start = await fill(page);
  // 희망 시작 24시간 전까지(시드 request_lead_hours = 24)
  expect(Date.parse(start)).toBeGreaterThanOrEqual(Date.now() + 24 * HOUR - 60_000);
  await expect(page.getByTestId("request-by")).toContainText("Request by");
  await page.getByLabel("Address or map link").fill("https://naver.me/abc123");
  await page.getByRole("button", { name: "More people" }).click();
  await page.getByLabel("Note for our team").fill("Quiet table if possible");
  await page.getByRole("button", { name: "Send request" }).click();

  await expect(page.getByRole("heading", { name: "Request sent" })).toBeVisible();
  await expect(page.getByRole("link", { name: "See my requests" })).toHaveAttribute("href", "/my");
  const [row] = await requests(host.id);
  expect(row).toMatchObject({
    category_code: "dining_meal",
    place_name: "Hanok Bapsang",
    place_address: null,
    place_link: "https://naver.me/abc123",
    party_size: 5,
    note: "Quiet table if possible",
    status: "new",
  });
  expect(Date.parse(row!.desired_start)).toBe(Date.parse(start));
});

test("REQUEST_TOO_SOON shows next to the time input", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, host);
  // 브라우저 시계를 6시간 늦춰 두면 화면은 24시간 뒤라고 여기는 시각이 서버 기준으로는 24시간 안이다
  await page.clock.install({ time: new Date(Date.now() - 6 * HOUR) });
  await open(page);
  // 날짜가 바뀌는 경우를 위해 다음 날짜 칩까지 살펴본다
  let picked = false;
  for (const chip of await page.getByTestId("request-days").locator("label").all()) {
    await chip.click();
    try {
      await fill(page, "Hanok Bapsang", Date.now() + 24 * HOUR - 10 * 60_000);
      picked = true;
      break;
    } catch {
      // 이 날짜에는 해당 시각이 없다
    }
  }
  expect(picked).toBe(true);
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page.getByTestId("request-start-error")).toHaveText("Place requests need at least 24 hours' notice.");
  expect(await requests(host.id)).toEqual([]);
});

test("TOO_MANY_REQUESTS links to the request list", async ({ page, context, baseURL }) => {
  const desired = new Date(Date.now() + 30 * HOUR).toISOString();
  await adminClient()
    .from("venue_requests")
    .insert([
      { user_id: host.id, category_code: "dining_meal", place_name: "One", desired_start: desired, party_size: 4, status: "new" },
      { user_id: host.id, category_code: "dining_meal", place_name: "Two", desired_start: desired, party_size: 4, status: "contacting" },
    ])
    .throwOnError();
  await signInContext(context, baseURL!, host);
  await open(page);
  await fill(page);
  await page.getByRole("button", { name: "Send request" }).click();
  const error = page.getByTestId("request-error");
  await expect(error).toContainText("You already have 2 open requests.");
  await expect(error.getByRole("link", { name: "See my requests" })).toHaveAttribute("href", "/my");
  expect(await requests(host.id)).toHaveLength(2);
});

test("over-long input is blocked before the server", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, host);
  await open(page);
  await fill(page, "x".repeat(121));
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page.getByText("Use 120 characters or fewer.")).toBeVisible();
  await expect(page.getByLabel(/Place name/)).toBeFocused();
  expect(await requests(host.id)).toEqual([]);
});

test("dining_drink can't be opened directly", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, host);
  await open(page, "dining_drink", false);
  await expect(page.getByTestId("request-not-allowed")).toContainText("This type of table needs a partner place for now.");
  await expect(page.getByRole("button", { name: "Send request" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Back to hosting" })).toHaveAttribute("href", "/slots/new");
});

test("without host verification the gate opens", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, unverified);
  await open(page, "dining_meal", false);
  await expect(page.getByTestId("host-gate")).toBeVisible();
});

test("signed out: asks to sign in", async ({ page }) => {
  await open(page, "dining_meal", false);
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Send request" })).toHaveCount(0);
});
