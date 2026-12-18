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

// JT-401: 내 일정(/my). 시간 겹침 제약 때문에 겹치는 모임은 다른 사용자로 만든다
test.describe.configure({ mode: "serial" });

type User = { id: string; email: string; password: string };
const users: User[] = [];
const slots: string[] = [];
let guest: User;
let other: User;
const MIN = 60_000;

/** 30분 단위로 맞춘 시각(시작이 :00/:30이 되게) */
function at(minutesFromNow: number) {
  const t = Date.now() + minutesFromNow * MIN;
  return new Date(Math.ceil(t / (30 * MIN)) * 30 * MIN);
}

test.beforeAll(async () => {
  for (let i = 0; i < 4; i++) {
    const user = await createTestUser();
    await markOnboarded(user.id);
    users.push(user);
  }
  const [hostA, hostB] = users;
  guest = users[2]!;
  other = users[3]!;
  // 확정 전(open), 곧 시작
  const soonStart = new Date(Date.now() + 20 * MIN);
  slots.push(
    await createSlotFixture({ hostId: hostA!.id, guestIds: [guest.id], max: 6, min: 4, start: soonStart, title: "E2E open soon" }),
  );
  // 지난 모임: 노쇼
  const pastId = await createSlotFixture({
    hostId: hostB!.id,
    guestIds: [guest.id],
    max: 6,
    start: new Date(Date.now() - 6 * 60 * MIN),
    title: "E2E past no-show",
  });
  slots.push(pastId);
  await adminClient().from("slots").update({ status: "completed" }).eq("id", pastId).throwOnError();
  await adminClient().from("participants").update({ status: "no_show" }).eq("slot_id", pastId).eq("user_id", guest.id).throwOnError();
});

test.afterAll(async () => {
  for (const id of slots) await deleteSlotFixture(id);
  for (const user of users) await deleteTestUser(user.id);
});

test.beforeEach(async ({ page }) => {
  await skipIntro(page);
});

test("signed out sees the sign-in state", async ({ page }) => {
  await page.goto("/my");
  await expect(page.getByText("Sign in to see your tables")).toBeVisible();
});

test("open table 20 minutes before: check-in is off with the reason, and no-show is in Past", async ({
  page,
  context,
  baseURL,
}) => {
  await signInContext(context, baseURL!, guest);
  await page.goto("/my");
  await waitForHydration(page);
  const card = page.getByTestId("my-card").filter({ hasText: "E2E open soon" });
  await expect(card.getByRole("button", { name: "Check in" })).toBeDisabled();
  await expect(card.getByTestId("my-checkin-reason")).toHaveText("Check-in opens once the table is confirmed.");
  await expect(card.getByRole("button", { name: "Leave this table" })).toBeVisible();

  const past = page.getByTestId("my-past-item").filter({ hasText: "E2E past no-show" });
  await expect(past.getByTestId("my-past-label")).toHaveText("No-show");
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  // 확정되면(Realtime) 새로고침 없이 체크인할 수 있다: 시작 30분 전 안이므로
  await expect(page.locator('[data-live="subscribed"]')).toBeVisible();
  await adminClient().from("slots").update({ status: "confirmed", joined_count: 4 }).eq("id", slots[0]!).throwOnError();
  await expect(card.getByRole("link", { name: "Check in" })).toBeVisible();
  await expect(card.getByText("Confirmed")).toBeVisible();
});

test("confirmed table: the button turns on at 30 minutes before without a reload", async ({ page, context, baseURL }) => {
  const start = at(45);
  const id = await createSlotFixture({
    hostId: other.id,
    max: 6,
    start,
    title: "E2E confirmed later",
    status: "confirmed",
    joinedCount: 4,
  });
  slots.push(id);
  await signInContext(context, baseURL!, other);
  await page.clock.install({ time: new Date() });
  await page.goto("/my");
  await waitForHydration(page);
  const card = page.getByTestId("my-card").filter({ hasText: "E2E confirmed later" });
  await expect(card.getByRole("button", { name: "Check in" })).toBeDisabled();
  await expect(card.getByTestId("my-checkin-reason")).toContainText("Check-in opens at");

  const opens = start.getTime() - 30 * MIN;
  await page.clock.fastForward(opens - Date.now() + 1000);
  await expect(card.getByRole("link", { name: "Check in" })).toBeVisible();
  await expect(card.getByText("You're hosting this table")).toBeVisible();
});
