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
} from "./support/supabase";

// JT-501: 신뢰 인증 화면(/me/trust). 쓰기는 화면에서 RPC로, 확인은 로컬 DB로 한다.
test.describe.configure({ mode: "serial" });

type User = { id: string; email: string; password: string };
let verifiedUser: User; // verified_oauth Instagram 하나 + 공개를 켠 참가 행
let unverifiedUser: User; // 주소만 입력한 TikTok 하나
let freshUser: User; // 연결 없음
let slot: string;

async function link(userId: string, platform: string, handle: string, verification: string) {
  await adminClient().from("social_links").insert({ user_id: userId, platform, handle, verification }).throwOnError();
}

async function sharing(userId: string): Promise<boolean[]> {
  const { data } = await adminClient().from("participants").select("share_social").eq("user_id", userId).throwOnError();
  return data.map((row) => row.share_social);
}

test.beforeAll(async () => {
  [verifiedUser, unverifiedUser, freshUser] = await Promise.all([createTestUser(), createTestUser(), createTestUser()]);
  for (const user of [verifiedUser, unverifiedUser, freshUser]) await markOnboarded(user.id);
  await link(verifiedUser.id, "instagram", "jt.verified", "verified_oauth");
  await link(unverifiedUser.id, "tiktok", "jt.unverified", "unverified");
  slot = await createSlotFixture({
    hostId: unverifiedUser.id,
    guestIds: [verifiedUser.id],
    max: 6,
    venueId: "00000000-0000-4000-8000-000000000202",
    title: "E2E trust sharing",
  });
  await adminClient().from("participants").update({ share_social: true }).eq("user_id", verifiedUser.id).throwOnError();
});

test.afterAll(async () => {
  if (slot) await deleteSlotFixture(slot);
  for (const user of [verifiedUser, unverifiedUser, freshUser]) if (user) await deleteTestUser(user.id);
});

test.beforeEach(async ({ page }) => {
  await skipIntro(page);
});

test("only an unverified account: you can host, shown as not verified (D-21)", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, unverifiedUser);
  await page.goto("/me/trust");
  const main = page.getByRole("main");
  await expect(main.getByTestId("host-eligibility")).toHaveText(
    'You can host tables. Guests see "Account not verified" until you verify.',
  );
  await expect(main.getByTestId("account-tiktok")).toContainText("Not verified");
  await expect(main.getByTestId("unverified-note")).toHaveText("Verify an account to show a verified badge to guests.");
  await expect(main.getByText("We don't store your ID details, only that you passed.")).toBeVisible();
  await expect(main.getByText("Only people at a table where you turned on sharing.")).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test("changing a verified account's ID resets it to Not verified", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, verifiedUser);
  await page.goto("/me/trust");
  await waitForHydration(page);
  const main = page.getByRole("main");
  await expect(main.getByTestId("host-eligibility")).toHaveText("You can host tables. Guests see a verified badge.");
  await expect(main.getByTestId("account-instagram")).toContainText("Verified");

  await main.getByRole("button", { name: "Edit Instagram account" }).click();
  const sheet = page.getByRole("dialog", { name: "Edit your Instagram account" });
  await expect(sheet.getByText("If you change the account ID, it goes back to Not verified.")).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await sheet.getByRole("textbox", { name: "Account ID" }).fill("jt.renamed");
  await sheet.getByRole("checkbox").check();
  await sheet.getByRole("button", { name: "Save account" }).click();

  await expect(sheet).toHaveCount(0);
  await expect(main.getByTestId("account-instagram")).toContainText("@jt.renamed");
  await expect(main.getByTestId("account-instagram")).toContainText("Not verified");
  await expect(main.getByTestId("host-eligibility")).toHaveText(/until you verify/);
  const { data } = await adminClient()
    .from("social_links")
    .select("handle, verification")
    .eq("user_id", verifiedUser.id)
    .throwOnError();
  expect(data).toEqual([{ handle: "jt.renamed", verification: "unverified" }]);
});

test("removing the last account turns sharing off at every table", async ({ page, context, baseURL }) => {
  expect(await sharing(verifiedUser.id)).toEqual([true]);
  await signInContext(context, baseURL!, verifiedUser);
  await page.goto("/me/trust");
  await waitForHydration(page);
  const main = page.getByRole("main");

  await main.getByRole("button", { name: "Remove Instagram account" }).click();
  const sheet = page.getByRole("dialog", { name: "Remove your Instagram account?" });
  await expect(sheet).toContainText("This is your only account, so sharing turns off at every table.");
  await sheet.getByRole("button", { name: "Remove account" }).click();

  await expect(main.getByText("No accounts yet.")).toBeVisible();
  expect(await sharing(verifiedUser.id)).toEqual([false]);
});

test("adding an account needs consent and shows it as Not verified", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, freshUser);
  await page.goto("/me/trust");
  await waitForHydration(page);
  const main = page.getByRole("main");
  await expect(main.getByText("No accounts yet.")).toBeVisible();

  await main.getByRole("button", { name: "Add an account" }).click();
  const sheet = page.getByRole("dialog", { name: "Add a social account" });
  await sheet.getByRole("button", { name: "X", exact: true }).click();
  await sheet.getByRole("textbox", { name: "Account ID" }).fill("@jt_fresh");
  // 동의 전에는 저장 버튼이 비활성(사유 문구와 연결)
  await expect(sheet.getByRole("button", { name: "Save account" })).toHaveAttribute("aria-disabled", "true");
  await sheet.getByRole("checkbox").check();
  await sheet.getByRole("button", { name: "Save account" }).click();

  await expect(main.getByTestId("account-x")).toContainText("@jt_fresh");
  await expect(main.getByTestId("account-x")).toContainText("Not verified");
});

test("signed out: asks to sign in", async ({ page }) => {
  await page.goto("/me/trust");
  await expect(page.getByText("Sign in to manage verification")).toBeVisible();
  await expect(page.getByRole("main").getByRole("button", { name: "Sign in" })).toBeVisible();
});
