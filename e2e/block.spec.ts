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
  participantRows,
  signInContext,
} from "./support/supabase";

// JT-603: 신고 뒤 차단 → 차단 관계면 합류 NOT_AVAILABLE(사유 비노출) → /me/blocks에서 해제 → 다시 합류
test.describe.configure({ mode: "serial" });

type User = { id: string; email: string; password: string };
let host: User;
let guest: User;
const slots = { shared: "", other: "" };

async function blocksBy(userId: string) {
  const { data } = await adminClient().from("blocks").select("blocker_id, blocked_id").eq("blocker_id", userId).throwOnError();
  return data;
}

test.beforeAll(async () => {
  [host, guest] = await Promise.all([createTestUser(), createTestUser()]);
  for (const user of [host, guest]) await markOnboarded(user.id);
  await adminClient().from("users").update({ display_name: "Mina Park" }).eq("id", host.id).throwOnError();
  await adminClient().from("users").update({ display_name: "Leo Kim" }).eq("id", guest.id).throwOnError();
  const venueId = "00000000-0000-4000-8000-000000000202";
  slots.shared = await createSlotFixture({ hostId: host.id, guestIds: [guest.id], max: 6, hoursFromNow: 110, venueId, title: "E2E shared dinner" });
  slots.other = await createSlotFixture({ hostId: host.id, guestIds: [], max: 6, hoursFromNow: 116, venueId, title: "E2E second dinner" });
});

test.afterAll(async () => {
  for (const id of Object.values(slots)) if (id) await deleteSlotFixture(id);
  for (const user of [host, guest]) if (user) await deleteTestUser(user.id);
});

test.beforeEach(async ({ page }) => {
  await skipIntro(page);
});

test("after reporting a person, blocking them needs a confirmation", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, guest);
  await page.goto(`/slots/${slots.shared}`);
  await waitForHydration(page);
  await page.getByTestId("slot-detail").getByRole("button", { name: "Report Mina" }).click();

  const report = page.getByRole("dialog", { name: "Report Mina" });
  await report.getByRole("radio", { name: "Harassment" }).check();
  await report.getByRole("button", { name: "Send report" }).click();
  await expect(report.getByRole("status")).toHaveText("Thanks. We'll review this.");
  await report.getByRole("button", { name: "Block Mina" }).click();

  const confirm = page.getByRole("dialog", { name: "Block Mina?" });
  await expect(confirm.getByText("You won't be matched at the same table. We won't tell them.")).toBeVisible();
  expect((await new AxeBuilder({ page }).include('[role="dialog"]').analyze()).violations).toEqual([]);
  expect(await blocksBy(guest.id)).toEqual([]);
  await confirm.getByRole("button", { name: "Block", exact: true }).click();

  await expect(page.getByRole("status").filter({ hasText: "Mina is blocked" })).toHaveText(
    "Mina is blocked. You can unblock them in Me.",
  );
  expect(await blocksBy(guest.id)).toEqual([{ blocker_id: guest.id, blocked_id: host.id }]);
});

test("a blocked relation can't join, without saying why", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, guest);
  await page.goto(`/slots/${slots.other}`);
  await waitForHydration(page);
  await page.getByRole("button", { name: "Join this table" }).click();
  await expect(page.getByText("This table isn't available to you.")).toBeVisible();
  await expect(page.getByText(/block/i)).toHaveCount(0);
  expect(await participantRows(slots.other, guest.id)).toEqual([]);
});

test("unblocking from Me lets them join again", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, guest);
  await page.goto("/me");
  await page.getByRole("link", { name: "Blocked people" }).click();
  await expect(page).toHaveURL(/\/me\/blocks$/);
  await waitForHydration(page);

  const list = page.getByTestId("blocked-list");
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await expect(list.getByRole("listitem")).toContainText("Mina");
  await expect(list.getByRole("listitem")).not.toContainText("Park");
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  await list.getByRole("button", { name: "Unblock Mina" }).click();
  await expect(page.getByText("Mina is unblocked.")).toBeVisible();
  await expect(page.getByText("You haven't blocked anyone")).toBeVisible();
  expect(await blocksBy(guest.id)).toEqual([]);

  await page.goto(`/slots/${slots.other}`);
  await waitForHydration(page);
  await page.getByRole("button", { name: "Join this table" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Joined this table" })).toBeVisible();
  await expect.poll(async () => (await participantRows(slots.other, guest.id)).length).toBe(1);
});

test("signed out: the blocked list asks to sign in", async ({ page }) => {
  await page.goto("/me/blocks");
  await expect(page.getByText("Sign in to see who you blocked")).toBeVisible();
  await expect(page.getByRole("main").getByRole("button", { name: "Sign in" })).toBeVisible();
});
