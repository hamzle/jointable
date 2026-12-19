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
  userClient,
} from "./support/supabase";

// JT-601: 알림 센터. 알림은 서버가 만든 것(join_slot → refresh_slot_status)과 테스트가 넣은 것으로 확인한다.
test.describe.configure({ mode: "serial" });

type User = { id: string; email: string; password: string };
let me: User; // 호스트
let guest: User;
let other: User; // 다른 사용자: 모두 읽음이 이 사람 알림을 건드리지 않는다
let promotedSlot: string;
let openSlot: string;
const TITLE = "E2E alerts table";

test.beforeAll(async () => {
  [me, guest, other] = await Promise.all([createTestUser(), createTestUser(), createTestUser()]);
  for (const user of [me, guest, other]) await markOnboarded(user.id);
  promotedSlot = await createSlotFixture({ hostId: me.id, max: 6, title: "E2E promoted table", hoursFromNow: 50 });
  // 확정 전(min 2, 호스트 1명): 게스트가 합류하면 확정되어 slot_confirmed 알림이 생긴다
  openSlot = await createSlotFixture({
    hostId: me.id,
    max: 6,
    min: 2,
    title: TITLE,
    hoursFromNow: 74,
    status: "open",
    joinedCount: 1,
    venueId: "00000000-0000-4000-8000-000000000202",
  });
  const admin = adminClient();
  await admin
    .from("notifications")
    .insert([
      { user_id: me.id, type: "host_promoted", payload: { slot_id: promotedSlot }, created_at: new Date(Date.now() - 120_000).toISOString() },
      { user_id: me.id, type: "brand_new_type", payload: {}, created_at: new Date(Date.now() - 60_000).toISOString() },
      { user_id: other.id, type: "reminder", payload: { slot_id: promotedSlot }, created_at: new Date().toISOString() },
    ])
    .throwOnError();
});

test.afterAll(async () => {
  for (const id of [promotedSlot, openSlot]) if (id) await deleteSlotFixture(id);
  for (const user of [me, guest, other]) if (user) await deleteTestUser(user.id);
});

test.beforeEach(async ({ page }) => {
  await skipIntro(page);
});

test("lists my alerts newest first with unread marks and a tab badge", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, me);
  await page.goto("/notifications");
  await waitForHydration(page);
  const items = page.getByRole("main").getByTestId("notification");
  await expect(items).toHaveCount(2);
  await expect(items.nth(0)).toContainText("You have an update.");
  await expect(items.nth(1)).toContainText("You're now the host of E2E promoted table.");
  await expect(items.nth(1)).toHaveAttribute("href", `/slots/${promotedSlot}`);
  await expect(items.nth(1)).toHaveAttribute("data-unread", "true");
  await expect(page.getByTestId("unread-badge")).toHaveText("2");
  await expect(page.getByRole("link", { name: "Alerts 2 unread alerts" })).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test("a confirmed table shows up live at the top", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, me);
  await page.goto("/notifications");
  await waitForHydration(page);
  const main = page.getByRole("main");
  await expect(main.locator('[data-live="subscribed"]')).toBeVisible();
  await expect(main.getByTestId("notification")).toHaveCount(2);

  const client = await userClient(guest);
  const { data, error } = await client.rpc("join_slot", { p_slot_id: openSlot, p_swap: false, p_share_social: false });
  expect(error).toBeNull();
  expect(data).toMatchObject({ ok: true });

  await expect(main.getByTestId("notification")).toHaveCount(3);
  await expect(main.getByTestId("notification").first()).toContainText(`Your table is confirmed: ${TITLE}`);
  await expect(main.getByTestId("notification").first()).toHaveAttribute("href", `/slots/${openSlot}`);
  await expect(page.getByTestId("unread-badge")).toHaveText("3");
});

test("Mark all as read fills only read_at, only for me", async ({ page, context, baseURL }) => {
  const admin = adminClient();
  const before = await admin
    .from("notifications")
    .select("id, type, payload, created_at")
    .eq("user_id", me.id)
    .order("created_at")
    .throwOnError();

  await signInContext(context, baseURL!, me);
  await page.goto("/notifications");
  await waitForHydration(page);
  const main = page.getByRole("main");
  await main.getByRole("button", { name: "Mark all as read" }).click();
  await expect(main.getByRole("button", { name: "Mark all as read" })).toHaveCount(0);
  await expect(main.locator('[data-unread="true"]')).toHaveCount(0);
  await expect(page.getByTestId("unread-badge")).toHaveCount(0);

  const after = await admin
    .from("notifications")
    .select("id, type, payload, created_at, read_at")
    .eq("user_id", me.id)
    .order("created_at")
    .throwOnError();
  expect(after.data.map((row) => ({ id: row.id, type: row.type, payload: row.payload, created_at: row.created_at }))).toEqual(
    before.data,
  );
  expect(after.data.every((row) => row.read_at !== null)).toBe(true);
  const others = await admin.from("notifications").select("read_at").eq("user_id", other.id).throwOnError();
  expect(others.data).toEqual([{ read_at: null }]);
});

test("empty and signed-out states", async ({ page, context, baseURL }) => {
  await page.goto("/notifications");
  await expect(page.getByText("Sign in to see your alerts")).toBeVisible();

  await signInContext(context, baseURL!, guest);
  await clearNotifications(guest.id);
  await page.goto("/notifications");
  await expect(page.getByText("No alerts yet. We'll tell you when a table is confirmed or changes.")).toBeVisible();
});

async function clearNotifications(userId: string) {
  await adminClient().from("notifications").delete().eq("user_id", userId).throwOnError();
}
