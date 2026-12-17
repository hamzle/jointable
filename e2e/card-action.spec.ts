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
  participantRows,
  signInContext,
} from "./support/supabase";

// JT-206: 로그인 사용자의 카드 버튼(사전 감지 포함). 서버 결과 분기는 단위 테스트가 맡는다.
test.describe.configure({ mode: "serial" });

const run = randomUUID().slice(0, 8);
type User = { id: string; email: string; password: string };
let viewer: User;
let man: User;
const hosts: User[] = [];
const slots: string[] = [];
const titles = {
  mine: `Mine ${run}`,
  overlap: `Overlap ${run}`,
  full: `Full ${run}`,
  women: `Women ${run}`,
  open: `Open ${run}`,
};

test.beforeAll(async () => {
  viewer = await createTestUser();
  man = await createTestUser();
  await markOnboarded(viewer.id); // female
  await markOnboarded(man.id);
  await adminClient().from("users").update({ gender: "male" }).eq("id", man.id).throwOnError();
  for (let i = 0; i < 5; i += 1) {
    const host = await createTestUser();
    await markOnboarded(host.id);
    hosts.push(host);
  }
  const base = new Date(Date.now() + 60 * 60 * 60 * 1000);
  base.setUTCMinutes(0, 0, 0);
  const at = (hours: number) => new Date(base.getTime() + hours * 60 * 60 * 1000);
  // 내가 이미 참여한 모임과, 그와 30분 겹치는 모임(종료 90분)
  slots.push(await createSlotFixture({ hostId: hosts[0]!.id, guestIds: [viewer.id], title: titles.mine, start: at(0), min: 4, max: 6, joinedCount: 2 }));
  slots.push(await createSlotFixture({ hostId: hosts[1]!.id, title: titles.overlap, start: at(1), min: 4, max: 6, joinedCount: 1 }));
  slots.push(await createSlotFixture({ hostId: hosts[2]!.id, title: titles.full, start: at(5), min: 2, max: 2, joinedCount: 2, status: "full" }));
  slots.push(await createSlotFixture({ hostId: hosts[3]!.id, title: titles.women, start: at(8), min: 4, max: 6, joinedCount: 1, womenOnly: true }));
  slots.push(await createSlotFixture({ hostId: hosts[4]!.id, title: titles.open, start: at(11), min: 4, max: 6, joinedCount: 1 }));
});

test.afterAll(async () => {
  for (const id of slots) await deleteSlotFixture(id);
  for (const user of [viewer, man, ...hosts]) await deleteTestUser(user.id);
});

test.beforeEach(async ({ page }) => skipIntro(page));

function card(page: Page, title: string) {
  return page.locator('[data-slot="slot-card"]').filter({ has: page.getByRole("link", { name: title, exact: true }) });
}

async function openFeed(page: Page) {
  await page.goto("/?date=week");
  await expect(card(page, titles.open)).toBeVisible();
  await waitForHydration(page);
}

test("buttons follow the S2 table for a signed-in guest", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, viewer);
  await openFeed(page);

  const mine = card(page, titles.mine).getByRole("button", { name: "You're in" });
  await expect(mine).toHaveAttribute("aria-disabled", "true");
  await expect(mine).toHaveAccessibleDescription("You've joined this table.");

  const full = card(page, titles.full).getByRole("button", { name: "Table is full" });
  await expect(full).toHaveAttribute("aria-disabled", "true");
  await expect(full).toHaveAccessibleDescription("All seats are taken.");

  await expect(card(page, titles.women).getByRole("button", { name: "Join this table" })).toBeVisible();

  const swap = card(page, titles.overlap).getByRole("button", { name: "Swap and join" });
  await expect(swap).toHaveAccessibleDescription(`Overlaps with “${titles.mine}”, which you've joined.`);
  await swap.click();
  const dialog = page.getByRole("dialog", { name: "Swap to this table?" });
  await expect(dialog.getByText(`“${titles.mine}”`)).toBeVisible();
  // 교체 실행은 JT-209. 지금은 기존 일정을 유지한다
  await dialog.getByRole("button", { name: "Keep my table" }).click();
  await expect(dialog).toHaveCount(0);
  expect(await participantRows(slots[1]!, viewer.id)).toEqual([]);

  const axe = await new AxeBuilder({ page }).include("main").analyze();
  expect(axe.violations).toEqual([]);
});

test("joining from the card goes through join_slot and turns into You're in", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, viewer);
  await openFeed(page);
  await card(page, titles.open).getByRole("button", { name: "Join this table" }).click();
  await expect(card(page, titles.open).getByRole("button", { name: "You're in" })).toHaveAttribute("aria-disabled", "true");
  expect(await participantRows(slots[4]!, viewer.id)).toEqual([{ status: "joined" }]);
});

test("a women-only table is disabled with a reason for a male user", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, man);
  await openFeed(page);
  const button = card(page, titles.women).getByRole("button", { name: "Women-only table" });
  await expect(button).toHaveAttribute("aria-disabled", "true");
  await expect(button).toHaveAccessibleDescription("Women-only tables are open to people who chose Female.");
});

test("signed-out visitors get the sign-in sheet from Join this table", async ({ page }) => {
  await openFeed(page);
  await card(page, titles.open).getByRole("button", { name: "Join this table" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
});
