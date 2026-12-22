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
  participantRows,
  signInContext,
} from "./support/supabase";

// 탈퇴(01 BR-14, 04 S10): Me → 확인 시트 → 익명화, 시작 전 모임에서 빠짐, 로그아웃, 같은 이메일로 새 계정
test.describe.configure({ mode: "serial" });

type User = { id: string; email: string; password: string };
let user: User;
let host: User;
let suspended: User;
const slots: string[] = [];

test.beforeAll(async () => {
  [user, host, suspended] = await Promise.all([createTestUser(), createTestUser(), createTestUser()]);
  await Promise.all([markOnboarded(user.id), markOnboarded(host.id), markOnboarded(suspended.id)]);
  await adminClient().from("users").update({ display_name: "Dana Kim" }).eq("id", user.id).throwOnError();
  await adminClient().from("users").update({ is_suspended: true }).eq("id", suspended.id).throwOnError();
});

test.afterAll(async () => {
  for (const id of slots) await deleteSlotFixture(id);
  for (const u of [user, host, suspended]) if (u) await deleteTestUser(u.id);
});

test.beforeEach(async ({ page }) => {
  await skipIntro(page);
});

test("a suspended account can't be deleted here", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, suspended);
  await page.goto("/me");
  await waitForHydration(page);
  await page.getByRole("button", { name: "Delete account" }).click();
  await page.getByRole("checkbox", { name: "I understand this can't be undone." }).check();
  await page.getByTestId("delete-account-confirm").click();
  await expect(page.getByRole("alert")).toContainText("Contact support to delete it.");
  const { data } = await adminClient().from("users").select("deleted_at").eq("id", suspended.id).single().throwOnError();
  expect(data.deleted_at).toBeNull();
});

test("deleting the account anonymizes it, leaves upcoming tables and signs out", async ({ page, context, baseURL }) => {
  const upcoming = await createSlotFixture({ hostId: host.id, guestIds: [user.id], max: 6, title: "E2E delete guest" });
  slots.push(upcoming);

  await signInContext(context, baseURL!, user);
  await page.goto("/me");
  await waitForHydration(page);
  await page.getByRole("button", { name: "Delete account" }).click();

  const sheet = page.getByRole("dialog", { name: "Delete your account?" });
  await expect(sheet.getByTestId("delete-account-sheet")).toContainText("without your name");
  expect((await new AxeBuilder({ page }).include('[role="dialog"]').analyze()).violations).toEqual([]);

  // 확인 체크 전에는 보낼 수 없다
  await expect(sheet.getByTestId("delete-account-confirm")).toHaveAttribute("aria-disabled", "true");
  await expect(sheet.getByText("Check the box to delete your account.")).toBeVisible();
  await sheet.getByRole("checkbox", { name: "I understand this can't be undone." }).check();
  await sheet.getByTestId("delete-account-confirm").click();

  await expect(page.getByRole("dialog", { name: "Your account is deleted" })).toBeVisible();
  await page.getByRole("button", { name: "OK" }).click();
  await expect(page).toHaveURL(/\/$/);

  // 로그인 상태가 아니다
  await page.goto("/me");
  await expect(page.getByText("Sign in to see your profile")).toBeVisible();

  const { data } = await adminClient()
    .from("users")
    .select("email, display_name, nationality, gender, is_onboarded, deleted_at")
    .eq("id", user.id)
    .single()
    .throwOnError();
  expect(data).toMatchObject({ email: null, display_name: "Traveler", nationality: null, gender: null, is_onboarded: false });
  expect(data.deleted_at).not.toBeNull();
  expect(await participantRows(upcoming, user.id)).toEqual([{ status: "cancelled" }]);

  // 비밀번호로도 다시 로그인할 수 없고, 같은 이메일로 새 계정(새 id)을 만들 수 있다
  await expect(signInContext(context, baseURL!, user)).rejects.toBeTruthy();
  const { data: again, error } = await adminClient().auth.admin.createUser({ email: user.email, password: user.password, email_confirm: true });
  expect(error).toBeNull();
  expect(again.user?.id).not.toBe(user.id);
  if (again.user) await deleteTestUser(again.user.id);
});
