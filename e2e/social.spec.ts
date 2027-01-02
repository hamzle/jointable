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

// JT-211: 상세의 SNS 영역(get_slot_social_links 결과만)과 공개 토글
test.describe.configure({ mode: "serial" });

const run = randomUUID().slice(0, 8);
type User = { id: string; email: string; password: string };
let host: User;
let sharer: User; // 공개를 켠 게스트
let viewer: User; // 계정은 있지만 아직 참여하지 않은 사용자
let noLink: User; // 계정이 없는 참가자
const slots: Record<"open" | "started" | "startedShared", string> = { open: "", started: "", startedShared: "" };

async function addLink(userId: string, platform: string, handle: string, verification = "unverified") {
  await adminClient().from("social_links").insert({ user_id: userId, platform, handle, verification }).throwOnError();
}

async function setShare(slotId: string, userId: string, share: boolean) {
  await adminClient().from("participants").update({ share_social: share }).eq("slot_id", slotId).eq("user_id", userId).throwOnError();
}

async function shareOf(slotId: string, userId: string) {
  const { data } = await adminClient()
    .from("participants")
    .select("share_social")
    .eq("slot_id", slotId)
    .eq("user_id", userId)
    .single()
    .throwOnError();
  return data.share_social;
}

test.beforeAll(async () => {
  [host, sharer, viewer, noLink] = await Promise.all([createTestUser(), createTestUser(), createTestUser(), createTestUser()]);
  for (const user of [host, sharer, viewer, noLink]) await markOnboarded(user.id);
  await addLink(host.id, "instagram", `host_${run}`, "verified_manual");
  await addLink(host.id, "kakaotalk", `hostk_${run}`);
  await addLink(sharer.id, "x", `sharer_${run}`);
  await addLink(viewer.id, "threads", `viewer_${run}`);

  slots.open = await createSlotFixture({ hostId: host.id, guestIds: [sharer.id, noLink.id], title: `Social ${run}`, max: 6, hoursFromNow: 44, joinedCount: 3 });
  // 호스트는 공개를 켜지 않아도 계정이 공개된다(D-21, JT-311)
  await setShare(slots.open, host.id, false);
  await setShare(slots.open, sharer.id, true);

  // 시작 10분 뒤(진행 중): 공개를 켤 수는 없고 끌 수는 있다.
  // 2명(min 2)이라 확정 상태로 둔다(open이면 크론이 마감 지난 모임으로 자동 취소한다)
  const startedAt = new Date(Date.now() - 10 * 60 * 1000);
  // 같은 시간대라 사람이 겹치지 않게 나눈다(participants_no_overlap)
  slots.started = await createSlotFixture({ hostId: host.id, guestIds: [sharer.id], title: `Started ${run}`, max: 6, start: startedAt, joinedCount: 2, status: "confirmed" });
  slots.startedShared = await createSlotFixture({ hostId: noLink.id, guestIds: [viewer.id], title: `Started shared ${run}`, max: 6, start: startedAt, joinedCount: 2, status: "confirmed" });
  await setShare(slots.startedShared, viewer.id, true);
});

test.afterAll(async () => {
  for (const id of Object.values(slots)) if (id) await deleteSlotFixture(id);
  for (const user of [host, sharer, viewer, noLink]) if (user) await deleteTestUser(user.id);
});

test.beforeEach(async ({ page }) => {
  await skipIntro(page);
  await page.addInitScript(() => window.localStorage.setItem("jt_first_join_seen", "1"));
});

async function openDetail(page: Page, slotId: string) {
  await page.goto(`/slots/${slotId}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await waitForHydration(page);
}

const shareToggle = (page: Page) => page.getByRole("checkbox", { name: "Share my social accounts with this table" });

test("signed out: no accounts, only the badges", async ({ page }) => {
  await openDetail(page, slots.open);
  await expect(page.getByTestId("host").getByRole("button", { name: "Account verified" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^View accounts/ })).toHaveCount(0);
  await expect(page.getByTestId("share-toggle")).toHaveCount(0);
  await expect(page.getByText(`host_${run}`)).toHaveCount(0);
});

test("before joining: the host's shared accounts open after the leaving notice", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, viewer);
  await openDetail(page, slots.open);
  // 게스트끼리는 상호 공개라 아직 sharer의 계정은 보이지 않는다
  await expect(page.getByTestId("guests").getByRole("button", { name: /^View accounts/ })).toHaveCount(0);
  await page.getByTestId("host").getByRole("button", { name: /^View accounts/ }).click();

  const sheet = page.getByRole("dialog", { name: /accounts$/ });
  await expect(sheet.getByText(`host_${run}`)).toBeVisible();
  await expect(sheet.getByText(`hostk_${run}`)).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Copy ID for KakaoTalk" })).toBeVisible();
  expect((await new AxeBuilder({ page }).include('[role="dialog"]').analyze()).violations).toEqual([]);

  await sheet.getByRole("button", { name: "Open Instagram profile" }).click();
  const notice = page.getByRole("dialog", { name: "You're leaving JoinTable" });
  const link = notice.getByRole("link", { name: "Continue to Instagram" });
  await expect(link).toHaveAttribute("href", `https://www.instagram.com/host_${run}/`);
  await expect(link).toHaveAttribute("target", "_blank");
});

test("joining with the toggle on shares this table and reveals other sharing guests", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, viewer);
  await openDetail(page, slots.open);
  await expect(shareToggle(page)).not.toBeChecked();
  await shareToggle(page).check();
  await page.getByRole("button", { name: "Join this table" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Joined this table" })).toBeVisible();
  await expect.poll(() => shareOf(slots.open, viewer.id)).toBe(true);

  // 다시 조회하면 상호 공개로 sharer의 계정이 보인다
  await expect(page.getByTestId("guests").getByRole("button", { name: /^View accounts/ })).toBeVisible();
  await expect(shareToggle(page)).toBeChecked();

  // 참여 후 끄기는 set_social_sharing. 응답 뒤에 값이 바뀐다(낙관적 UI 없음)
  await shareToggle(page).click();
  await expect(page.getByRole("status").filter({ hasText: "Your accounts are no longer shared with this table" })).toBeVisible();
  await expect.poll(() => shareOf(slots.open, viewer.id)).toBe(false);
  await expect(page.getByTestId("guests").getByRole("button", { name: /^View accounts/ })).toHaveCount(0);
});

test("without a social account the toggle is disabled and points to Me", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, noLink);
  await openDetail(page, slots.open);
  await expect(shareToggle(page)).toBeDisabled();
  await expect(page.getByRole("link", { name: "Add an account in Me" })).toHaveAttribute("href", "/me");
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect(await shareOf(slots.open, noLink.id)).toBe(false);
});

test("after the start sharing cannot be turned on", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, sharer);
  await openDetail(page, slots.started);
  await expect(shareToggle(page)).toBeDisabled();
  await expect(page.getByText("Sharing can't be turned on after the table starts.")).toBeVisible();
  expect(await shareOf(slots.started, sharer.id)).toBe(false);
});

test("after the start sharing can still be turned off", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, viewer);

  await openDetail(page, slots.startedShared);
  await expect(shareToggle(page)).toBeChecked();
  await shareToggle(page).click();
  await expect.poll(() => shareOf(slots.startedShared, viewer.id)).toBe(false);
  await expect(shareToggle(page)).toBeDisabled();
});
