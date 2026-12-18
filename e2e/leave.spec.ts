import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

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

// JT-210: 상세의 "Leave this table" → 확인 시트 → leave_slot
test.describe.configure({ mode: "serial" });

const run = randomUUID().slice(0, 8);
type User = { id: string; email: string; password: string };
let guest: User;
const hosts: User[] = [];
const slots: Record<"early" | "late" | "alone" | "checkedIn", string> = { early: "", late: "", alone: "", checkedIn: "" };

test.beforeAll(async () => {
  guest = await createTestUser();
  await markOnboarded(guest.id);
  for (let i = 0; i < 3; i += 1) {
    const host = await createTestUser();
    await markOnboarded(host.id);
    hosts.push(host);
  }
  // 마감(시작 2시간 전) 전 / 후, 혼자인 호스트, 체크인한 참가자
  slots.early = await createSlotFixture({ hostId: hosts[0]!.id, guestIds: [guest.id], title: `Early ${run}`, max: 6, hoursFromNow: 50, joinedCount: 2 });
  slots.late = await createSlotFixture({ hostId: hosts[1]!.id, guestIds: [guest.id], title: `Late ${run}`, max: 6, hoursFromNow: 2, joinedCount: 2 });
  slots.alone = await createSlotFixture({ hostId: guest.id, title: `Alone ${run}`, max: 6, hoursFromNow: 56, joinedCount: 1 });
  slots.checkedIn = await createSlotFixture({
    hostId: hosts[2]!.id,
    guestIds: [guest.id],
    title: `Checked ${run}`,
    max: 6,
    hoursFromNow: 62,
    joinedCount: 2,
    status: "confirmed",
  });
  await adminClient()
    .from("participants")
    .update({ status: "checked_in" })
    .eq("slot_id", slots.checkedIn)
    .eq("user_id", guest.id)
    .throwOnError();
});

test.afterAll(async () => {
  for (const id of Object.values(slots)) if (id) await deleteSlotFixture(id);
  for (const user of [guest, ...hosts]) await deleteTestUser(user.id);
});

test.beforeEach(async ({ page, context, baseURL }) => {
  await skipIntro(page);
  await signInContext(context, baseURL!, guest);
});

async function openDetail(page: Page, slotId: string) {
  await page.goto(`/slots/${slotId}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await waitForHydration(page);
}

async function myRow(slotId: string) {
  const { data } = await adminClient()
    .from("participants")
    .select("status, late_cancel")
    .eq("slot_id", slotId)
    .eq("user_id", guest.id)
    .single()
    .throwOnError();
  return data;
}

test("before the deadline: no warning, and the cancellation is not late", async ({ page }) => {
  await openDetail(page, slots.early);
  await page.getByRole("button", { name: "Leave this table" }).click();
  const sheet = page.getByRole("dialog", { name: "Leave this table?" });
  await expect(sheet.getByText("Your seat opens up for someone else.")).toBeVisible();
  await expect(sheet.getByTestId("late-warning")).toHaveCount(0);
  expect(await myRow(slots.early)).toEqual({ status: "joined", late_cancel: false });

  await sheet.getByRole("button", { name: "Leave this table" }).click();
  await expect(page.getByRole("status").filter({ hasText: "You left this table" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Join this table" })).toBeVisible();
  expect(await myRow(slots.early)).toEqual({ status: "cancelled", late_cancel: false });
});

test("after the deadline: the sheet warns about a late cancellation", async ({ page }) => {
  await openDetail(page, slots.late);
  await page.getByRole("button", { name: "Leave this table" }).click();
  const sheet = page.getByRole("dialog", { name: "Leave this table?" });
  await expect(sheet.getByTestId("late-warning")).toHaveText(
    "Leaving now counts as a late cancellation and lowers your reliability score.",
  );
  const axe = await new AxeBuilder({ page }).include('[role="dialog"]').analyze();
  expect(axe.violations).toEqual([]);

  await sheet.getByRole("button", { name: "Leave this table" }).click();
  await expect(page.getByRole("status").filter({ hasText: "You left this table" })).toBeVisible();
  expect(await myRow(slots.late)).toEqual({ status: "cancelled", late_cancel: true });
});

test("a host alone: the table is cancelled and we go back to the feed", async ({ page }) => {
  await openDetail(page, slots.alone);
  await page.getByRole("button", { name: "Leave this table" }).click();
  const sheet = page.getByRole("dialog", { name: "Leave this table?" });
  await expect(sheet.getByText("No one else has joined yet, so this table will be cancelled.")).toBeVisible();
  await sheet.getByRole("button", { name: "Leave this table" }).click();

  await expect(page.getByRole("status").filter({ hasText: "You left, so this table was cancelled." })).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  const { data } = await adminClient().from("slots").select("status").eq("id", slots.alone).single().throwOnError();
  expect(data.status).toBe("cancelled");
});

test("after check-in there is no leave button", async ({ page }) => {
  await openDetail(page, slots.checkedIn);
  await expect(page.getByRole("button", { name: "You're in" })).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByRole("button", { name: "Leave this table" })).toHaveCount(0);
});
