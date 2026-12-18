import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { skipIntro, waitForHydration } from "./support/page";
import {
  createSlotFixture,
  createTestUser,
  deleteSlotFixture,
  deleteTestUser,
  markOnboarded,
  participantRows,
  signInContext,
} from "./support/supabase";

// JT-209: 교체 대화상자의 "Swap and join" → join_slot(p_swap=true). 거절 코드별 결과는 단위·pgTAP 테스트가 맡는다.
test.describe.configure({ mode: "serial" });

const run = randomUUID().slice(0, 8);
type User = { id: string; email: string; password: string };
let guest: User;
const hosts: User[] = [];
const slots: string[] = [];
const titles = { booked: `Booked ${run}`, target: `Target ${run}`, hosting: `Hosting ${run}`, other: `Other ${run}` };

test.beforeAll(async () => {
  guest = await createTestUser();
  await markOnboarded(guest.id);
  for (let i = 0; i < 3; i += 1) {
    const host = await createTestUser();
    await markOnboarded(host.id);
    hosts.push(host);
  }
  const base = new Date(Date.now() + 48 * 60 * 60 * 1000);
  base.setUTCMinutes(0, 0, 0);
  const at = (hours: number) => new Date(base.getTime() + hours * 60 * 60 * 1000);
  // 이미 참여한 모임과 30분 겹치는 모임(각 90분)
  slots.push(await createSlotFixture({ hostId: hosts[0]!.id, guestIds: [guest.id], title: titles.booked, start: at(0), min: 4, max: 6, joinedCount: 2 }));
  slots.push(await createSlotFixture({ hostId: hosts[1]!.id, title: titles.target, start: at(1), min: 4, max: 6, joinedCount: 1 }));
  // 내가 호스트인 모임과 겹치는 모임
  slots.push(await createSlotFixture({ hostId: guest.id, title: titles.hosting, start: at(6), min: 4, max: 6, joinedCount: 1 }));
  slots.push(await createSlotFixture({ hostId: hosts[2]!.id, title: titles.other, start: at(7), min: 4, max: 6, joinedCount: 1 }));
});

test.afterAll(async () => {
  for (const id of slots) await deleteSlotFixture(id);
  for (const user of [guest, ...hosts]) await deleteTestUser(user.id);
});

test.beforeEach(async ({ page }) => skipIntro(page));

function card(page: Page, title: string) {
  return page.locator('[data-slot="slot-card"]').filter({ has: page.getByRole("link", { name: title, exact: true }) });
}

async function openFeed(page: Page) {
  await page.goto("/?date=week");
  await expect(card(page, titles.target)).toBeVisible();
  await waitForHydration(page);
}

test("Swap and join moves the booking and both meters update", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, guest);
  await openFeed(page);
  await expect(card(page, titles.booked)).toContainText("2 of 6 seats taken");
  await expect(card(page, titles.target)).toContainText("1 of 6 seats taken");

  await card(page, titles.target).getByRole("button", { name: "Swap and join" }).click();
  const dialog = page.getByRole("dialog", { name: "Swap to this table?" });
  await expect(dialog.getByText(`“${titles.booked}”`)).toBeVisible();
  const axe = await new AxeBuilder({ page }).include('[role="dialog"]').analyze();
  expect(axe.violations).toEqual([]);

  await dialog.getByRole("button", { name: "Swap and join" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Swapped to this table" })).toBeVisible();
  await expect(dialog).toHaveCount(0);

  await expect(card(page, titles.target).getByRole("button", { name: "You're in" })).toHaveAttribute("aria-disabled", "true");
  await expect(card(page, titles.target)).toContainText("2 of 6 seats taken");
  await expect(card(page, titles.booked)).toContainText("1 of 6 seats taken");
  // 이제 기존 모임이 새 일정과 겹친다
  await expect(card(page, titles.booked).getByRole("button", { name: "Swap and join" })).toBeVisible();
  expect(await participantRows(slots[0]!, guest.id)).toEqual([{ status: "cancelled" }]);
  expect(await participantRows(slots[1]!, guest.id)).toEqual([{ status: "joined" }]);
});

test("a host cannot swap out: the copy shows and nothing changes", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, guest);
  await openFeed(page);
  await card(page, titles.other).getByRole("button", { name: "Swap and join" }).click();
  const dialog = page.getByRole("dialog", { name: "Swap to this table?" });
  await dialog.getByRole("button", { name: "Swap and join" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "You're hosting your other table, so you can't swap out of it." }),
  ).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await expect(card(page, titles.other).getByRole("button", { name: "Swap and join" })).toBeVisible();
  expect(await participantRows(slots[2]!, guest.id)).toEqual([{ status: "joined" }]);
  expect(await participantRows(slots[3]!, guest.id)).toEqual([]);
});
