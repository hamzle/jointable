import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { skipIntro, waitForHydration } from "./support/page";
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
  await waitForHydration(page);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "My" }).click();
  await expect(page.getByRole("dialog", { name: "Sign in to continue" })).toBeVisible();
}

/** 버튼이 쓰는 것과 같은 의도 쿠키를 직접 넣는다(로그인 시트 열기와 분리해 검증). */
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

/** 참여 기록이 없는 사용자는 재개된 참여도 첫 참여 안내를 거친다(JT-208) */
async function confirmFirstJoin(page: Page, slotId: string, userId: string) {
  const safety = page.getByRole("dialog", { name: "Before your first table" });
  await expect(safety).toBeVisible();
  expect(await participantRows(slotId, userId)).toEqual([]);
  await safety.getByRole("button", { name: "Got it, join this table" }).click();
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
    await confirmFirstJoin(page, slotId, guest.id);
    // 의도는 안내를 띄우기 전에 이미 소비됐다
    expect(await intentCookie(context)).toBeUndefined();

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
    await confirmFirstJoin(page, slotId, guest.id);

    await expect(page.getByRole("status").filter({ hasText: "This table just filled up. Try another one." })).toBeVisible();
    expect(await participantRows(slotId, guest.id)).toEqual([]);
    expect(await intentCookie(context)).toBeUndefined();
  } finally {
    await deleteSlotFixture(slotId);
    for (const user of [guest, other, host]) await deleteTestUser(user.id);
  }
});

test("new user completes onboarding, skips social, then the kept intent runs", async ({ page, context, baseURL }) => {
  const host = await createTestUser();
  const slotId = await createSlotFixture({ hostId: host.id, max: 6, hoursFromNow: 29 });
  const email = `e2e-new-${Date.now()}@example.test`;
  let userId: string | null = null;
  try {
    await openSignIn(page);
    await setJoinIntent(context, baseURL!, slotId);
    await signInWithEmail(page, email);

    const sheet = page.getByRole("dialog", { name: "Tell us a little about you" });
    await expect(sheet).toBeVisible();
    expect(await intentCookie(context)).toBeDefined();
    const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(violations.map((v) => v.id)).toEqual([]);

    // 이메일 코드로 가입하면 이름이 비어 있다
    const name = sheet.getByRole("textbox", { name: "Name" });
    await expect(name).toHaveValue("");
    await name.fill("Anna Lee");
    const country = sheet.getByRole("combobox", { name: "Country" });
    await country.fill("united kingdom");
    await expect(sheet.getByRole("option", { name: /United Kingdom/ })).toBeVisible();
    // Esc는 목록만 닫고 시트는 그대로
    await country.press("Escape");
    await expect(country).toHaveAttribute("aria-expanded", "false");
    await expect(sheet).toBeVisible();
    await country.press("ArrowDown");
    await sheet.getByRole("option", { name: /United Kingdom/ }).click();
    await expect(sheet.getByTestId("country-selected")).toContainText("GB");

    await sheet.getByText("30s", { exact: true }).click();
    await sheet.getByText("Female", { exact: true }).click();
    await sheet.getByRole("button", { name: "English" }).click();
    const continueButton = sheet.getByRole("button", { name: "Continue" });
    await expect(continueButton).toHaveAttribute("aria-disabled", "true");
    await expect(sheet.getByText("Check all three boxes to continue.")).toBeVisible();
    for (const name of ["I'm 19 or older", "I accept the Terms", "I accept the Privacy Policy"]) {
      await sheet.getByRole("checkbox", { name }).check();
    }

    const rpcRequest = page.waitForRequest("**/rest/v1/rpc/complete_onboarding");
    await continueButton.click();
    expect((await rpcRequest).postDataJSON()).toMatchObject({ p_nationality: "GB", p_languages: ["EN"], p_display_name: "Anna Lee" });

    // 2단계(SNS)는 건너뛴다 → 보존한 의도가 실행된다
    const social = page.getByRole("dialog", { name: "Add a social account" });
    await expect(social).toBeVisible();
    await social.getByRole("button", { name: "Skip for now" }).click();

    const safety = page.getByRole("dialog", { name: "Before your first table" });
    await expect(safety).toBeVisible();
    await safety.getByRole("button", { name: "Got it, join this table" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Joined this table" })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const { adminClient } = await import("./support/supabase");
    const { data } = await adminClient()
      .from("users")
      .select("id, display_name, nationality, age_group, gender, languages, is_onboarded")
      .eq("email", email)
      .single()
      .throwOnError();
    userId = data.id;
    expect(data).toMatchObject({ display_name: "Anna Lee", nationality: "GB", age_group: "30s", gender: "female", languages: ["EN"], is_onboarded: true });
    expect(await participantRows(slotId, data.id)).toEqual([{ status: "joined" }]);
  } finally {
    await deleteSlotFixture(slotId);
    if (userId) await deleteTestUser(userId);
    await deleteTestUser(host.id);
  }
});

test("onboarding sheet: touch targets are at least 44px", async ({ page }) => {
  const email = `e2e-touch-${Date.now()}@example.test`;
  await openSignIn(page);
  await signInWithEmail(page, email);
  const sheet = page.getByRole("dialog", { name: "Tell us a little about you" });
  await expect(sheet).toBeVisible();
  const small = await sheet.evaluate((root) =>
    [...root.querySelectorAll<HTMLElement>("button, label:has(input), [role=combobox]")]
      .map((el) => ({ text: el.textContent?.trim() ?? el.tagName, ...el.getBoundingClientRect().toJSON() }))
      .filter(({ height }) => height < 44),
  );
  expect(small).toEqual([]);
  const { adminClient } = await import("./support/supabase");
  const { data } = await adminClient().from("users").select("id").eq("email", email).single().throwOnError();
  await deleteTestUser(data.id);
});

test("social step: @handle is saved without @, bad IDs are explained, then the intent runs", async ({ page }) => {
  const email = `e2e-social-${Date.now()}@example.test`;
  let userId: string | null = null;
  try {
    await openSignIn(page);
    await signInWithEmail(page, email);
    const sheet = page.getByRole("dialog", { name: "Tell us a little about you" });
    await sheet.getByRole("textbox", { name: "Name" }).fill("Yuki");
    await sheet.getByRole("combobox", { name: "Country" }).fill("japan");
    await sheet.getByRole("option", { name: /Japan/ }).click();
    await sheet.getByText("20s", { exact: true }).click();
    await sheet.getByText("Prefer not to say", { exact: true }).click();
    await sheet.getByRole("button", { name: "Japanese" }).click();
    for (const name of ["I'm 19 or older", "I accept the Terms", "I accept the Privacy Policy"]) {
      await sheet.getByRole("checkbox", { name }).check();
    }
    await sheet.getByRole("button", { name: "Continue" }).click();

    const social = page.getByRole("dialog", { name: "Add a social account" });
    await expect(social).toBeVisible();
    const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(violations.map((v) => v.id)).toEqual([]);

    const add = social.getByRole("button", { name: "Add account" });
    await expect(add).toHaveAttribute("aria-disabled", "true");
    await expect(social.getByText("Please accept to continue.")).toBeVisible();

    await social.getByRole("button", { name: "Instagram" }).click();
    const handle = social.getByLabel("Account ID", { exact: true });
    await handle.fill("anna kr!");
    await social.getByRole("checkbox").check();
    await add.click();
    await expect(handle).toHaveAttribute("aria-invalid", "true");
    const describedBy = await handle.getAttribute("aria-describedby");
    await expect(page.locator(`[id="${describedBy}"]`)).toHaveText(
      "Use letters, numbers, dots, underscores or hyphens (up to 64).",
    );

    await handle.fill("@anna.kr");
    const rpcRequest = page.waitForRequest("**/rest/v1/rpc/upsert_social_link");
    await add.click();
    expect((await rpcRequest).postDataJSON()).toEqual({ p_platform: "instagram", p_handle: "anna.kr", p_consent: true });

    // 의도: My 탭으로 이동
    await expect(page).toHaveURL(/\/my$/);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const { adminClient } = await import("./support/supabase");
    const admin = adminClient();
    const { data: user } = await admin.from("users").select("id").eq("email", email).single().throwOnError();
    userId = user.id;
    const { data: links } = await admin
      .from("social_links")
      .select("platform, handle, verification")
      .eq("user_id", user.id)
      .throwOnError();
    expect(links).toEqual([{ platform: "instagram", handle: "anna.kr", verification: "unverified" }]);
  } finally {
    if (userId) await deleteTestUser(userId);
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
