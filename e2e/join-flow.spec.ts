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

// JT-208: 첫 참여 안내 → join_slot, 낙관적 UI 없음, 차단은 드러내지 않는다
test.describe.configure({ mode: "serial" });

const run = randomUUID().slice(0, 8);
type User = { id: string; email: string; password: string };
let guest: User;
let blocker: User;
const hosts: User[] = [];
const slots: string[] = [];
const FIRST_JOIN_SEEN_KEY = "jt_first_join_seen";

test.beforeAll(async () => {
  guest = await createTestUser();
  blocker = await createTestUser();
  await markOnboarded(guest.id);
  await markOnboarded(blocker.id);
  for (let i = 0; i < 3; i += 1) {
    const host = await createTestUser();
    await markOnboarded(host.id);
    hosts.push(host);
  }
  const base = new Date(Date.now() + 40 * 60 * 60 * 1000);
  base.setUTCMinutes(0, 0, 0);
  const at = (hours: number) => new Date(base.getTime() + hours * 60 * 60 * 1000);
  slots.push(await createSlotFixture({ hostId: hosts[0]!.id, title: `First ${run}`, start: at(0), min: 4, max: 6, joinedCount: 1 }));
  slots.push(await createSlotFixture({ hostId: hosts[1]!.id, title: `Second ${run}`, start: at(4), min: 4, max: 6, joinedCount: 1 }));
  // 차단한 사람이 이미 참여한 모임
  slots.push(
    await createSlotFixture({ hostId: hosts[2]!.id, guestIds: [blocker.id], title: `Third ${run}`, start: at(8), min: 4, max: 6, joinedCount: 2 }),
  );
  await adminClient().from("blocks").insert({ blocker_id: blocker.id, blocked_id: guest.id }).throwOnError();
});

test.afterAll(async () => {
  await adminClient().from("blocks").delete().eq("blocker_id", blocker.id);
  for (const id of slots) await deleteSlotFixture(id);
  for (const user of [guest, blocker, ...hosts]) await deleteTestUser(user.id);
});

test.beforeEach(async ({ page }) => skipIntro(page));

async function openDetail(page: Page, slotId: string) {
  await page.goto(`/slots/${slotId}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await waitForHydration(page);
}

function meter(page: Page) {
  return page.locator('[data-slot="table-meter"]').first();
}

test("first join shows the safety sheet and joins only after Got it", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, guest);
  await openDetail(page, slots[0]!);
  await page.getByRole("button", { name: "Join this table" }).click();

  const sheet = page.getByRole("dialog", { name: "Before your first table" });
  await expect(sheet).toBeVisible();
  const list = sheet.getByTestId("first-join-safety");
  await expect(list).toContainText("Meet at the public venue shown here.");
  await expect(list).toContainText("Tell a friend where you're going.");
  await expect(list).toContainText(/You can cancel free until .+ \d{2}:\d{2}\./);
  expect(await participantRows(slots[0]!, guest.id)).toEqual([]);
  const axe = await new AxeBuilder({ page }).include('[role="dialog"]').analyze();
  expect(axe.violations).toEqual([]);

  await sheet.getByRole("button", { name: "Got it, join this table" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Joined this table" })).toBeVisible();
  // 상세에서는 참여 중이면 나가기 버튼으로 바뀐다(JT-210)
  await expect(page.getByRole("button", { name: "Leave this table" })).toBeVisible();
  expect(await participantRows(slots[0]!, guest.id)).toEqual([{ status: "joined" }]);
  expect(await page.evaluate((key) => localStorage.getItem(key), FIRST_JOIN_SEEN_KEY)).toBe("1");
});

test("later joins skip the sheet (server record, even on a new device) and never move the meter early", async ({
  page,
  context,
  baseURL,
}) => {
  // 새 컨텍스트라 기기 표시는 없다. 참여 기록만으로 안내를 건너뛴다
  await signInContext(context, baseURL!, guest);
  await openDetail(page, slots[1]!);
  const before = await meter(page).textContent();

  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/*", async (route) => {
    const request = route.request();
    if (request.method() === "POST" && request.headers()["next-action"]) await held;
    await route.fallback();
  });

  const button = page.getByRole("button", { name: "Join this table" });
  await button.click();
  await expect(button).toHaveAttribute("aria-busy", "true");
  await expect(button).toHaveAttribute("aria-disabled", "true");
  // 응답 전: 미터는 그대로, 시트도 없다
  expect(await meter(page).textContent()).toBe(before);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  release();

  await expect(page.getByRole("status").filter({ hasText: "Joined this table" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Leave this table" })).toBeVisible();
  await expect(meter(page)).not.toHaveText(before!);
  await expect(page.getByRole("dialog", { name: "Before your first table" })).toHaveCount(0);
  expect(await participantRows(slots[1]!, guest.id)).toEqual([{ status: "joined" }]);
});

test("a block shows the neutral NOT_AVAILABLE copy and reveals nothing", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, guest);
  await openDetail(page, slots[2]!);
  await page.getByRole("button", { name: "Join this table" }).click();
  const toast = page.getByRole("status").filter({ hasText: "This table isn't available to you." });
  await expect(toast).toBeVisible();
  await expect(page.getByText(/block/i)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Join this table" })).toBeVisible();
  expect(await participantRows(slots[2]!, guest.id)).toEqual([]);
});
