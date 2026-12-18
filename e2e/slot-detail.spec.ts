import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import { skipIntro, waitForHydration } from "./support/page";
import {
  adminClient,
  createSlotFixture,
  createTestUser,
  deleteSlotFixture,
  deleteTestUser,
  markOnboarded,
  signInContext,
} from "./support/supabase";

// JT-207: 모임 상세(S3). 시드 장소: 0201 제휴(연남 한상), 0302 비제휴 curated(청계 만두).
test.describe.configure({ mode: "serial" });

const CURATED_VENUE = "00000000-0000-4000-8000-000000000302";
const run = randomUUID().slice(0, 8);
type User = { id: string; email: string; password: string };
let host: User;
let guest: User;
let curatedHost: User;
let partnerSlot: string;
let curatedSlot: string;
let cancelledSlot: string;

test.beforeAll(async () => {
  [host, guest, curatedHost] = [await createTestUser(), await createTestUser(), await createTestUser()];
  for (const user of [host, guest, curatedHost]) await markOnboarded(user.id);
  await adminClient().from("users").update({ display_name: "Anna Kim", verified_visits: 4 }).eq("id", host.id).throwOnError();
  await adminClient().from("users").update({ display_name: "Min Park", nationality: "KR", gender: "male" }).eq("id", guest.id).throwOnError();
  const start = new Date(Date.now() + 70 * 60 * 60 * 1000);
  start.setUTCMinutes(30, 0, 0);
  partnerSlot = await createSlotFixture({ hostId: host.id, guestIds: [guest.id], title: `Detail partner ${run}`, start, min: 4, max: 6, joinedCount: 2 });
  curatedSlot = await createSlotFixture({
    hostId: curatedHost.id,
    title: `Detail curated ${run}`,
    start: new Date(start.getTime() + 4 * 60 * 60 * 1000),
    venueId: CURATED_VENUE,
    venueSource: "curated",
    min: 4,
    max: 6,
    joinedCount: 1,
  });
  cancelledSlot = await createSlotFixture({
    hostId: curatedHost.id,
    guestIds: [guest.id],
    title: `Detail cancelled ${run}`,
    start: new Date(start.getTime() + 24 * 60 * 60 * 1000),
    min: 4,
    max: 6,
    joinedCount: 2,
    status: "cancelled",
  });
});

test.afterAll(async () => {
  for (const id of [partnerSlot, curatedSlot, cancelledSlot]) if (id) await deleteSlotFixture(id);
  for (const user of [host, guest, curatedHost]) if (user) await deleteTestUser(user.id);
});

test.beforeEach(async ({ page }) => skipIntro(page));

test("signed-out visitors see the full detail with the roster and a primary join button", async ({ page }) => {
  await page.goto(`/slots/${partnerSlot}`);
  await expect(page.getByRole("heading", { level: 1, name: `Detail partner ${run}` })).toBeVisible();
  await expect(page.getByTestId("time-range")).toHaveText(/^\d{2}:30 to \d{2}:00$/);
  await expect(page.getByTestId("detail-status").getByText("2 more needed")).toBeVisible();
  await expect(page.getByRole("img", { name: /^2 of 6 seats taken/ })).toBeVisible();
  await expect(page.getByText("Yeonnam Hansang")).toBeVisible();
  await expect(page.getByTestId("benefit")).toContainText("Free side dish for the table");
  await expect(page.getByTestId("benefit")).toContainText("Unlocks when 4 people check in.");
  await expect(page.getByTestId("detail-cost")).toHaveText("Pay for your own meal. JoinTable doesn't handle payments.");
  await expect(page.getByTestId("free-cancel")).toContainText("Free cancel until");
  await expect(page.getByTestId("host")).toContainText("Anna");
  await expect(page.getByTestId("host")).toContainText("4 verified visits");
  await expect(page.getByTestId("guests")).toContainText("Min");
  // 성(姓)은 보이지 않는다(slot_roster의 first name만)
  await expect(page.getByText("Kim")).toHaveCount(0);
  const join = page.getByRole("button", { name: "Join this table" });
  await expect(join).toHaveAttribute("data-variant", "primary");

  const axe = await new AxeBuilder({ page }).include("main").analyze();
  expect(axe.violations).toEqual([]);
});

test("a curated place explains it is not a partner and has no benefits", async ({ page }) => {
  await page.goto(`/slots/${curatedSlot}`);
  await expect(page.getByTestId("not-partner")).toContainText(
    "Not a partner place, but we checked with them. You pay the venue directly.",
  );
  await expect(page.getByTestId("not-partner")).toContainText("JoinTable benefits are only at partner places.");
  await expect(page.getByText("Checked with the venue")).toBeVisible();
  await expect(page.getByTestId("benefit")).toHaveCount(0);
});

test("an unknown or malformed id shows the empty state with a way back to the feed", async ({ page }) => {
  for (const id of [randomUUID(), "not-a-uuid"]) {
    await page.goto(`/slots/${id}`);
    await expect(page.getByText("We couldn't find this table.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Browse tables" })).toHaveAttribute("href", "/");
  }
  await waitForHydration(page);
  await page.getByRole("link", { name: "Browse tables" }).click();
  await expect(page).toHaveURL(/\/$/);
});

test("a cancelled table shows Cancelled and no join button to its guest", async ({ page, context, baseURL }) => {
  // 남에게는 RLS로 안 보인다
  await page.goto(`/slots/${cancelledSlot}`);
  await expect(page.getByText("We couldn't find this table.")).toBeVisible();

  await signInContext(context, baseURL!, guest);
  await page.goto(`/slots/${cancelledSlot}`);
  await expect(page.getByTestId("detail-status").getByText("Cancelled")).toBeVisible();
  await expect(page.getByTestId("detail-closed")).toHaveText("This table was cancelled.");
  await expect(page.getByRole("button", { name: /Join this table|You're in|Leave this table/ })).toHaveCount(0);
});

test("the detail updates live and the menu offers Report", async ({ page }) => {
  await page.goto(`/slots/${partnerSlot}`);
  await expect(page.locator('[data-live="subscribed"]')).toBeAttached();
  await adminClient().from("slots").update({ joined_count: 4, status: "confirmed" }).eq("id", partnerSlot).throwOnError();
  await expect(page.getByRole("img", { name: "4 of 6 seats taken. Confirmed, 2 seats left." })).toBeVisible();
  await expect(page.getByTestId("detail-status").getByText("Confirmed")).toBeVisible();
  await expect(page.getByTestId("detail-live")).toHaveText("4 of 6 seats taken. Confirmed, 2 seats left.");

  await waitForHydration(page);
  await page.getByRole("button", { name: "More options" }).click();
  await page.getByRole("menuitem", { name: "Report" }).click();
  // 비로그인: 로그인 시트
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("a hotel context shows the walk time", async ({ page }) => {
  await page.goto("/?h=h-mono-hongdae");
  await page.goto(`/slots/${partnerSlot}`);
  await expect(page.getByTestId("detail-place")).toHaveText("9 min walk from your hotel");
});
