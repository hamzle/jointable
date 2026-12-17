import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { skipIntro } from "./support/intro";
import {
  createSlotFixture,
  createTestUser,
  deleteSlotFixture,
  deleteTestUser,
  latestOtp,
  markOnboarded,
  participantRows,
} from "./support/supabase";

// JT-102 인수 조건: 로그인 후 의도(join) 실행 1회, 마감이면 SLOT_FULL 문구와 재시도 없음,
// OTP rate limit 문구, 온보딩 전 사용자는 의도를 남긴 채 온보딩으로.
// 로컬 Supabase와 Mailpit을 쓴다. Google·Apple은 제공자 설정이 필요해 여기서는 버튼만 확인한다.
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

test.beforeEach(async ({ page }) => skipIntro(page));

async function openSignIn(page: Page) {
  await page.goto("/");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "My" }).click();
  await expect(page.getByRole("dialog", { name: "Sign in to continue" })).toBeVisible();
}

/** 참여 버튼(JT-206)이 생기기 전까지는 버튼이 쓰는 것과 같은 의도 쿠키를 직접 넣는다. */
async function setJoinIntent(context: BrowserContext, baseURL: string, slotId: string) {
  await context.addCookies([
    { name: "jt_intent", value: encodeURIComponent(JSON.stringify({ kind: "join", slotId })), url: baseURL },
  ]);
}

async function signInWithEmail(page: Page, email: string) {
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Continue with email" }).click();
  await expect(page.getByRole("dialog", { name: "Sign in with email" })).toBeVisible();
  await dialog.getByLabel("Email").fill(email);
  const sentAt = Date.now();
  await dialog.getByRole("button", { name: "Send code" }).click();
  await expect(page.getByRole("dialog", { name: "Enter your code" })).toBeVisible();
  await dialog.getByLabel("Code").fill(await latestOtp(email, sentAt));
  await dialog.getByRole("button", { name: "Sign in" }).click();
}

async function intentCookie(context: BrowserContext) {
  return (await context.cookies()).find((c) => c.name === "jt_intent");
}

test("sign-in sheet offers Google, Apple and email with no axe violations", async ({ page }) => {
  await openSignIn(page);
  const dialog = page.getByRole("dialog");
  for (const name of ["Continue with Google", "Continue with Apple", "Continue with email"]) {
    await expect(dialog.getByRole("button", { name })).toBeVisible();
  }
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(violations.map((v) => v.id)).toEqual([]);

  await dialog.getByRole("button", { name: "Continue with email" }).click();
  await dialog.getByLabel("Email").fill("not-an-email");
  await dialog.getByRole("button", { name: "Send code" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Enter a valid email address.");
  await expect(dialog.getByLabel("Email")).toHaveAttribute("aria-invalid", "true");
});

test("signed-out join: after sign-in join_slot runs once and shows the result", async ({ page, context, baseURL }) => {
  const host = await createTestUser();
  const guest = await createTestUser();
  const slotId = await createSlotFixture({ hostId: host.id, max: 6, hoursFromNow: 27 });
  try {
    await markOnboarded(guest.id);
    await openSignIn(page);
    await setJoinIntent(context, baseURL!, slotId);
    await signInWithEmail(page, guest.email);

    await expect(page.getByRole("status").filter({ hasText: "Joined this table" })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await participantRows(slotId, guest.id)).toEqual([{ status: "joined" }]);
    expect(await intentCookie(context)).toBeUndefined();

    // 다시 이어서 실행해도 아무 일도 없다(의도는 한 번만 실행)
    await page.goto("/auth/continue");
    await expect(page).toHaveURL(/\/$/);
    expect(await participantRows(slotId, guest.id)).toEqual([{ status: "joined" }]);
  } finally {
    await deleteSlotFixture(slotId);
    await deleteTestUser(guest.id);
    await deleteTestUser(host.id);
  }
});

test("table filled up in the meantime: SLOT_FULL message and no retry", async ({ page, context, baseURL }) => {
  const host = await createTestUser();
  const other = await createTestUser();
  const guest = await createTestUser();
  const slotId = await createSlotFixture({ hostId: host.id, guestIds: [other.id], max: 2, hoursFromNow: 28 });
  try {
    await markOnboarded(guest.id);
    await openSignIn(page);
    await setJoinIntent(context, baseURL!, slotId);
    await signInWithEmail(page, guest.email);

    await expect(page.getByRole("status").filter({ hasText: "This table just filled up. Try another one." })).toBeVisible();
    expect(await participantRows(slotId, guest.id)).toEqual([]);
    expect(await intentCookie(context)).toBeUndefined();
  } finally {
    await deleteSlotFixture(slotId);
    for (const user of [guest, other, host]) await deleteTestUser(user.id);
  }
});

test("new user goes to onboarding with the intent kept, then the intent runs", async ({ page, context, baseURL }) => {
  const host = await createTestUser();
  const slotId = await createSlotFixture({ hostId: host.id, max: 6, hoursFromNow: 29 });
  const email = `e2e-new-${Date.now()}@example.test`;
  try {
    await openSignIn(page);
    await setJoinIntent(context, baseURL!, slotId);
    await signInWithEmail(page, email);

    await expect(page.getByRole("dialog", { name: "Tell us a little about you" })).toBeVisible();
    expect(await intentCookie(context)).toBeDefined();

    // 온보딩 화면은 JT-103. 여기서는 완료 상태를 만든 뒤 복귀 지점으로 이어서 실행한다
    const { adminClient } = await import("./support/supabase");
    const { data } = await adminClient().from("users").select("id").eq("email", email).single().throwOnError();
    await markOnboarded(data.id);
    await page.goto("/auth/continue");
    await expect(page.getByRole("status").filter({ hasText: "Joined this table" })).toBeVisible();
    expect(await participantRows(slotId, data.id)).toEqual([{ status: "joined" }]);
    await deleteTestUser(data.id);
  } finally {
    await deleteSlotFixture(slotId);
    await deleteTestUser(host.id);
  }
});

test("tab intent: signing in from My lands on My", async ({ page }) => {
  const user = await createTestUser();
  try {
    await markOnboarded(user.id);
    await openSignIn(page);
    await signInWithEmail(page, user.email);
    await expect(page).toHaveURL(/\/my$/);
    await expect(page.getByRole("link", { name: "My" })).toHaveAttribute("aria-current", "page");
  } finally {
    await deleteTestUser(user.id);
  }
});

test("wrong code shows a reason; Supabase rate limit shows RATE_LIMITED copy", async ({ page }) => {
  const user = await createTestUser();
  try {
    await openSignIn(page);
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Continue with email" }).click();
    await dialog.getByLabel("Email").fill(user.email);
    await dialog.getByRole("button", { name: "Send code" }).click();
    await dialog.getByLabel("Code").fill("000000");
    await dialog.getByRole("button", { name: "Sign in" }).click();
    await expect(dialog.getByRole("alert")).toHaveText("That code didn't work. Check the latest email and try again.");

    // 실제 제한(IP당 5분 30회)을 테스트에서 채우면 같은 IP의 다른 테스트가 막히므로 429 응답을 흉내 낸다
    await page.route("**/auth/v1/verify**", (route) =>
      route.fulfill({
        status: 429,
        contentType: "application/json",
        body: JSON.stringify({ code: "over_request_rate_limit", msg: "rate limit" }),
      }),
    );
    await dialog.getByRole("button", { name: "Sign in" }).click();
    await expect(dialog.getByRole("alert")).toHaveText("Too many attempts. Wait a minute and try again.");
  } finally {
    await deleteTestUser(user.id);
  }
});
