import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import { fakeCamera, setStaffPin, venuePayload } from "./support/check-in";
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

// JT-406: 체크인 성공 화면(인원 + 혜택 카드). 제휴 장소 203(seed 혜택: 4명 이상, "Free side dish for the table").
// 다른 참가자의 체크인은 서버(perform_check_in, service role)로 만들고, 화면은 slots Realtime으로 바뀌는지 본다.
test.describe.configure({ mode: "serial" });

const VENUE = "00000000-0000-4000-8000-000000000203";
const BENEFIT = "Free side dish for the table";
const MIN = 60_000;
const PIN = "482915";
const WRONG = "482916";
let restorePin: (() => Promise<void>) | null = null;

type User = { id: string; email: string; password: string };
const users: User[] = [];
let slot: string;
let me: User;

async function checkIn(userId: string) {
  const { data } = await adminClient()
    .rpc("perform_check_in", { p_user_id: userId, p_slot_id: slot })
    .throwOnError();
  expect(data).toMatchObject({ ok: true });
}

test.beforeAll(async () => {
  for (let i = 0; i < 4; i++) {
    const user = await createTestUser();
    await markOnboarded(user.id);
    users.push(user);
  }
  const [host, a, b, c] = users;
  me = a!;
  slot = await createSlotFixture({
    hostId: host!.id,
    guestIds: [a!.id, b!.id, c!.id],
    max: 6,
    start: new Date(Date.now() + 10 * MIN),
    status: "confirmed",
    joinedCount: 4,
    venueId: VENUE,
    title: "E2E check-in success",
  });
  // 호스트와 게스트 b는 먼저 체크인(2명)
  await checkIn(host!.id);
  await checkIn(b!.id);
  restorePin = await setStaffPin(VENUE, PIN);
});

test.afterAll(async () => {
  await restorePin?.();
  await deleteSlotFixture(slot);
  for (const user of users) await deleteTestUser(user.id);
});

test.beforeEach(async ({ page }) => {
  await skipIntro(page);
});

test("after scanning, the count updates live and the benefit unlocks", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, me);
  await fakeCamera(page, [await venuePayload(VENUE)]);
  await page.goto(`/slots/${slot}/check-in`);
  await waitForHydration(page);

  const main = page.getByRole("main");
  await expect(main.getByTestId("checked-in-count")).toHaveText("3 of 4 checked in");
  const card = main.getByTestId("benefit-card");
  await expect(card).toHaveAttribute("data-state", "locked");
  await expect(card).toContainText(BENEFIT);
  await expect(card.getByTestId("benefit-locked")).toHaveText("Check in with 1 more person to unlock this benefit.");
  await expect(main.getByRole("button", { name: "Show to staff" })).toHaveCount(0);
  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations).toEqual([]);

  // 구독이 붙은 뒤 마지막 게스트가 체크인하면 인원과 카드가 바뀐다(새로고침 없이)
  await expect(main.locator('[data-live="subscribed"]')).toBeVisible();
  await checkIn(users[3]!.id);
  await expect(main.getByTestId("checked-in-count")).toHaveText("4 of 4 checked in");
  await expect(card).toHaveAttribute("data-state", "active");

  await main.getByRole("button", { name: "Show to staff" }).click();
  const staff = page.getByRole("dialog", { name: "Show this screen to the staff" });
  await expect(staff).toContainText(BENEFIT);
  await expect(staff).toContainText("Seogyo Chicken Pub");
  const clock = staff.getByTestId("staff-clock");
  await expect(clock).toHaveText(/^\d{2}:\d{2}:\d{2}$/);
  const first = await clock.textContent();
  await expect(clock).not.toHaveText(first!);
  const staffAxe = await new AxeBuilder({ page }).analyze();
  expect(staffAxe.violations).toEqual([]);
  await staff.getByRole("button", { name: "Close" }).click();
  await expect(staff).toHaveCount(0);
});

async function redeemedAt(userId: string) {
  const admin = adminClient();
  const { data: part } = await admin.from("participants").select("id").eq("slot_id", slot).eq("user_id", userId).single().throwOnError();
  const { data } = await admin.from("benefit_redemptions").select("redeemed_at").eq("participant_id", part.id).single().throwOnError();
  return data.redeemed_at;
}

// JT-407(D-14): 직원이 참가자 화면에서 장소 PIN을 넣어 사용 처리한다
test("staff confirm with the place PIN; a second open view then says it was used", async ({ context, baseURL }) => {
  await signInContext(context, baseURL!, me);
  const [first, second] = [await context.newPage(), await context.newPage()];
  for (const page of [first, second]) {
    await skipIntro(page);
    await page.goto(`/slots/${slot}/check-in`);
    await waitForHydration(page);
    await page.getByRole("main").getByRole("button", { name: "Show to staff" }).click();
  }

  const staff = first.getByRole("dialog", { name: "Show this screen to the staff" });
  const pin = staff.getByLabel(/Staff PIN/);
  await expect(pin).toHaveAttribute("type", "password");
  await pin.fill(WRONG);
  await staff.getByRole("button", { name: "Confirm" }).click();
  await expect(staff.getByRole("alert")).toHaveText("That PIN isn't right. Staff can try again.");
  expect(await redeemedAt(me.id)).toBeNull();
  expect((await new AxeBuilder({ page: first }).analyze()).violations).toEqual([]);

  await pin.fill(PIN);
  await staff.getByRole("button", { name: "Confirm" }).click();
  await expect(staff.getByTestId("staff-confirmed")).toHaveText("Confirmed. This benefit is now used.");
  expect(await redeemedAt(me.id)).not.toBeNull();
  await staff.getByRole("button", { name: "Done" }).click();
  await expect(first.getByRole("main").getByTestId("benefit-card")).toHaveAttribute("data-state", "used");

  // 다른 탭에 열려 있던 같은 혜택을 다시 확인하면 이미 사용됨
  const again = second.getByRole("dialog", { name: "Show this screen to the staff" });
  await again.getByLabel(/Staff PIN/).fill(PIN);
  await again.getByRole("button", { name: "Confirm" }).click();
  await expect(again.getByRole("alert")).toHaveText("This benefit was already used or isn't valid.");
});

test("wrong PINs in a row lock the staff check for a while", async ({ page, context, baseURL }) => {
  const guest = users[3]!;
  await signInContext(context, baseURL!, guest);
  await page.goto(`/slots/${slot}/check-in`);
  await waitForHydration(page);
  await page.getByRole("main").getByRole("button", { name: "Show to staff" }).click();
  const staff = page.getByRole("dialog", { name: "Show this screen to the staff" });
  const pin = staff.getByLabel(/Staff PIN/);
  for (let i = 0; i < 5; i++) {
    await pin.fill(`10000${i}`);
    await staff.getByRole("button", { name: "Confirm" }).click();
    await expect(staff.getByRole("alert")).toHaveText("That PIN isn't right. Staff can try again.");
    await expect(pin).toHaveValue("");
  }
  // 한도를 넘으면 맞는 PIN도 잠시 받지 않는다
  await pin.fill(PIN);
  await staff.getByRole("button", { name: "Confirm" }).click();
  await expect(staff.getByRole("alert")).toHaveText("Too many tries. Wait a few minutes and try again.");
  expect(await redeemedAt(guest.id)).toBeNull();
});

test("a used benefit shows when it was used and no Show to staff", async ({ page, context, baseURL }) => {
  const admin = adminClient();
  const { data: part } = await admin
    .from("participants")
    .select("id")
    .eq("slot_id", slot)
    .eq("user_id", me.id)
    .single()
    .throwOnError();
  const { data: redemption } = await admin
    .from("benefit_redemptions")
    .select("id")
    .eq("participant_id", part.id)
    .single()
    .throwOnError();
  await admin.rpc("redeem_benefit", { p_redemption_id: redemption.id }).throwOnError();
  const { data: used } = await admin
    .from("benefit_redemptions")
    .select("redeemed_at")
    .eq("id", redemption.id)
    .single()
    .throwOnError();
  const time = new Intl.DateTimeFormat("en", {
    timeZone: "Asia/Seoul",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(used.redeemed_at!));

  await signInContext(context, baseURL!, me);
  await page.goto(`/slots/${slot}/check-in`);
  const main = page.getByRole("main");
  const card = main.getByTestId("benefit-card");
  await expect(card).toHaveAttribute("data-state", "used");
  await expect(card.getByTestId("benefit-used")).toHaveText(`Used at ${time}`);
  await expect(main.getByRole("button", { name: "Show to staff" })).toHaveCount(0);
});
