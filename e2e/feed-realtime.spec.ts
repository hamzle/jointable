import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

import { skipIntro } from "./support/page";
import {
  adminClient,
  createSlotFixture,
  createTestUser,
  deleteSlotFixture,
  deleteTestUser,
  markOnboarded,
  userClient,
} from "./support/supabase";

// JT-205: 실제 로컬 Realtime으로 slots UPDATE를 받는다. 이 파일의 모임은 고유 제목으로 찾는다.
test.describe.configure({ mode: "serial" });

const run = randomUUID().slice(0, 8);
const users: { id: string; email: string; password: string }[] = [];
const slots: string[] = [];

test.beforeAll(async () => {
  for (let i = 0; i < 4; i += 1) {
    const user = await createTestUser();
    await markOnboarded(user.id);
    users.push(user);
  }
});

test.afterAll(async () => {
  for (const id of slots) await deleteSlotFixture(id);
  for (const user of users) await deleteTestUser(user.id);
});

test.beforeEach(async ({ page }) => skipIntro(page));

function card(page: Page, title: string) {
  return page.locator('[data-slot="slot-card"]').filter({ has: page.getByRole("link", { name: title, exact: true }) });
}

async function orderOf(page: Page, titles: string[]) {
  const all = await page.locator('[data-slot="slot-card"] [data-card-link]').allTextContents();
  return all.filter((text) => titles.includes(text));
}

async function openFeed(page: Page) {
  await page.goto("/?date=week");
  await expect(page.locator('[data-live="subscribed"]')).toBeVisible();
  // 새로고침 없이 바뀌었는지 보려고 표시를 남긴다
  await page.evaluate(() => Object.assign(window, { __noReload: true }));
}

async function setJoined(id: string, joined: number, status = "open") {
  await adminClient().from("slots").update({ joined_count: joined, status }).eq("id", id).throwOnError();
}

test("another user's join updates the meter and announces it without a reload", async ({ page }) => {
  const title = `Live join ${run}`;
  const id = await createSlotFixture({ hostId: users[0]!.id, title, hoursFromNow: 30, min: 4, max: 6, joinedCount: 1 });
  slots.push(id);
  await openFeed(page);
  const meter = card(page, title).getByRole("img");
  await expect(meter).toHaveAttribute("aria-label", "1 of 6 seats taken. 3 more people needed to confirm.");

  // 다른 브라우저의 B가 참여한다(RPC가 joined_count를 갱신)
  const guest = await userClient(users[1]!);
  const { data, error } = await guest.rpc("join_slot", { p_slot_id: id, p_swap: false, p_share_social: false });
  expect(error).toBeNull();
  expect(data).toMatchObject({ ok: true });

  await expect(meter).toHaveAttribute("aria-label", "2 of 6 seats taken. 2 more people needed to confirm.");
  await expect(card(page, title).getByText("2 more people confirm this table")).toBeVisible();
  await expect(page.getByTestId("feed-live")).toHaveText(`${title}: 2 of 6 seats taken. 2 more people needed to confirm.`);
  expect(await page.evaluate(() => "__noReload" in window)).toBe(true);
});

test("while scrolled, order holds and New updates reorders on tap", async ({ page }) => {
  const start = new Date(Date.now() + 40 * 60 * 60 * 1000);
  start.setUTCSeconds(0, 0);
  const titles = [`Live three ${run}`, `Live two ${run}`, `Live one ${run}`];
  const ids: string[] = [];
  for (const [index, title] of titles.entries()) {
    const id = await createSlotFixture({ hostId: users[index]!.id, title, start, min: 4, max: 6, joinedCount: 3 - index });
    ids.push(id);
    slots.push(id);
  }
  await openFeed(page);
  expect(await orderOf(page, titles)).toEqual(titles);

  await card(page, titles[1]!).scrollIntoViewIfNeeded();
  await page.mouse.wheel(0, 200);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(8);

  await setJoined(ids[2]!, 5, "confirmed");
  await expect(card(page, titles[2]!).getByRole("img")).toHaveAttribute("aria-label", /^5 of 6 seats taken/);
  expect(await orderOf(page, titles)).toEqual(titles);
  const chip = page.getByRole("button", { name: "New updates" });
  await expect(chip).toBeVisible();

  await chip.click();
  await expect(chip).toHaveCount(0);
  expect(await orderOf(page, titles)).toEqual([titles[2], titles[0], titles[1]]);
});

test("after the connection drops and returns, the feed is fetched again", async ({ page, context }) => {
  const title = `Live resync ${run}`;
  const id = await createSlotFixture({ hostId: users[3]!.id, title, hoursFromNow: 34, min: 4, max: 6, joinedCount: 1 });
  slots.push(id);
  await openFeed(page);

  await context.setOffline(true);
  await setJoined(id, 3);
  const refetch = page.waitForRequest((request) => request.headers()["rsc"] === "1");
  await context.setOffline(false);
  await refetch;
  await expect(card(page, title).getByRole("img")).toHaveAttribute("aria-label", /^3 of 6 seats taken/);
  expect(await page.evaluate(() => "__noReload" in window)).toBe(true);
});
