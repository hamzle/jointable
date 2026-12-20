import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import { skipIntro, waitForHydration } from "./support/page";
import {
  createSlotFixture,
  createTestUser,
  deleteSlotFixture,
  deleteTestUser,
  markOnboarded,
  participantRows,
  signInContext,
  userClient,
} from "./support/supabase";

// JT-404: 호스트 체크인 코드(host_code). 참가자 입력 화면(JT-405) 전이라 참가자 쪽은 RPC로 확인한다.
test.describe.configure({ mode: "serial" });

type User = { id: string; email: string; password: string };
const users: User[] = [];
const slots: string[] = [];
let host: User;
let openHost: User;
let guest: User;
let codeSlot: string;
const MIN = 60_000;

test.beforeAll(async () => {
  for (let i = 0; i < 3; i++) {
    const user = await createTestUser();
    await markOnboarded(user.id);
    users.push(user);
  }
  [host, openHost, guest] = users as [User, User, User];
  const start = new Date(Date.now() + 10 * MIN);
  codeSlot = await createSlotFixture({
    hostId: host.id,
    guestIds: [guest.id],
    max: 6,
    start,
    status: "confirmed",
    checkinMethod: "host_code",
    title: "E2E host code confirmed",
  });
  slots.push(
    codeSlot,
    await createSlotFixture({
      hostId: openHost.id,
      max: 6,
      min: 4,
      start,
      status: "open",
      // 크론(jt-slot-maintenance)이 테스트 중에 자동 취소하지 않도록 마감을 시작 시각으로 둔다
      confirmDeadline: start,
      checkinMethod: "host_code",
      // 종로·을지로(204 등)는 feed.spec이 빈 지역으로 쓰므로 피한다
      venueId: "00000000-0000-4000-8000-000000000202",
      title: "E2E host code open",
    }),
  );
});

test.afterAll(async () => {
  for (const id of slots) await deleteSlotFixture(id);
  for (const user of users) await deleteTestUser(user.id);
});

test.beforeEach(async ({ page }) => {
  await skipIntro(page);
});

test("no code button before the table is confirmed", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, openHost);
  await page.goto("/my");
  const card = page.getByTestId("my-card").filter({ hasText: "E2E host code open" });
  await expect(card).toBeVisible();
  await expect(card.getByRole("button", { name: "Show check-in code" })).toHaveCount(0);
});

test("guests don't get the code button", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, guest);
  await page.goto("/my");
  const card = page.getByTestId("my-card").filter({ hasText: "E2E host code confirmed" });
  await expect(card).toBeVisible();
  await expect(card.getByRole("button", { name: "Show check-in code" })).toHaveCount(0);
});

test("New code makes the previous code invalid", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, host);
  await page.goto("/my");
  await waitForHydration(page);
  const card = page.getByTestId("my-card").filter({ hasText: "E2E host code confirmed" });
  // 호스트에게는 Check in 대신 코드 버튼만(JT-404b)
  await expect(card.getByRole("link", { name: "Check in" })).toHaveCount(0);
  expect(await participantRows(codeSlot, host.id)).toEqual([{ status: "joined" }]);
  await card.getByRole("button", { name: "Show check-in code" }).click();

  const shown = page.getByTestId("host-code");
  await expect(shown).toHaveText(/^\d{6}$/);
  const first = (await shown.getAttribute("data-code"))!;
  await expect(page.getByTestId("host-code-timer")).toHaveText(/Expires in (10:00|9:5\d)/);
  expect((await new AxeBuilder({ page }).include('[role="dialog"]').analyze()).violations).toEqual([]);

  // 코드를 받으면 호스트도 체크인된다(JT-404b)
  await expect(page.getByTestId("host-code-checked-in")).toHaveText("You're checked in too.");
  expect(await participantRows(codeSlot, host.id)).toEqual([{ status: "checked_in" }]);

  await page.getByRole("button", { name: "New code" }).click();
  await expect(shown).not.toHaveAttribute("data-code", first);
  const second = (await shown.getAttribute("data-code"))!;

  const participant = await userClient(guest);
  const old = await participant.rpc("check_in_with_code", { p_slot_id: codeSlot, p_code: first });
  expect(old.data).toEqual({ ok: false, code: "INVALID_CODE" });
  expect(await participantRows(codeSlot, guest.id)).toEqual([{ status: "joined" }]);

  const fresh = await participant.rpc("check_in_with_code", { p_slot_id: codeSlot, p_code: second });
  expect(fresh.data).toMatchObject({ ok: true });
  expect(await participantRows(codeSlot, guest.id)).toEqual([{ status: "checked_in" }]);

  // 시트를 닫으면 카드에 체크인 완료가 보이고, 코드 버튼은 그대로(참가자 체크인용)
  await page.getByRole("button", { name: "Done" }).click();
  await expect(card.getByTestId("my-checked-in")).toHaveText("You're checked in");
  await expect(card.getByRole("button", { name: "Show check-in code" })).toBeVisible();
});

test("after 10 minutes the countdown is 0:00 and asks for a new code", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, host);
  await page.clock.install();
  await page.goto("/my");
  await waitForHydration(page);
  const card = page.getByTestId("my-card").filter({ hasText: "E2E host code confirmed" });
  await card.getByRole("button", { name: "Show check-in code" }).click();
  await expect(page.getByTestId("host-code")).toHaveText(/^\d{6}$/);

  await page.clock.fastForward("10:01");
  await expect(page.getByTestId("host-code-timer")).toHaveText("Expires in 0:00");
  await expect(page.getByText("This code has expired. Get a new code to keep checking people in.")).toBeVisible();
  await expect(page.getByRole("button", { name: "New code" })).toBeEnabled();
});
