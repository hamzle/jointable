import { expect, test } from "@playwright/test";

import { hideDevOverlay, setLocaleCookie, translator } from "./scenarios/support";
import { expectAccessible } from "./support/a11y";
import { grantOperator, signInOperatorContext } from "./support/operator";
import { waitForHydration } from "./support/page";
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

// JT-803: 사용자 정지·해제. 신고에서 사용자 화면으로 가서 사유와 함께 정지하면 시작 전 모임에서 빠지고(호스트면 승계),
// 정지된 사용자는 개설·참여 대신 일반 안내를 본다(정지라는 말은 없다). 해제는 플래그만 되돌린다. 모두 감사 로그에 남는다.
test.describe.configure({ mode: "serial" });

type User = { id: string; email: string; password: string };
let operator: User;
let target: User;
let guest: User;
let host: User;
let reportId = "";
const tables = { hosted: "", joined: "", open: "" };
const t = translator("en");
const TARGET_NAME = `Suspendee ${Date.now() % 100000}`;

test.beforeAll(async () => {
  [operator, target, guest, host] = await Promise.all([createTestUser(), createTestUser(), createTestUser(), createTestUser()]);
  await Promise.all([operator, target, guest, host].map((u) => markOnboarded(u.id)));
  await adminClient().from("users").update({ display_name: TARGET_NAME }).eq("id", target.id).throwOnError();
  await grantOperator(operator.id);
  // 서로 시간이 겹치지 않게 하루씩 띄운다
  tables.hosted = await createSlotFixture({ hostId: target.id, guestIds: [guest.id], max: 6, hoursFromNow: 30, title: "Hosted by suspendee" });
  tables.joined = await createSlotFixture({ hostId: host.id, guestIds: [target.id], max: 6, hoursFromNow: 54, title: "Suspendee is a guest" });
  tables.open = await createSlotFixture({ hostId: host.id, max: 6, hoursFromNow: 78, title: "Open table" });
  const { data } = await adminClient()
    .from("reports")
    .insert({ reporter_id: guest.id, target_user_id: target.id, reason: "harassment" })
    .select("id")
    .single()
    .throwOnError();
  reportId = data!.id;
});

test.afterAll(async () => {
  for (const id of Object.values(tables)) if (id) await deleteSlotFixture(id);
  if (reportId) await adminClient().from("reports").delete().eq("id", reportId);
  for (const u of [operator, target, guest, host]) if (u) await deleteTestUser(u.id);
});

test("members get 403 on the user pages", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, guest);
  expect((await page.goto("/admin/users"))?.status()).toBe(403);
  expect((await page.goto(`/admin/users/${target.id}`))?.status()).toBe(403);
});

test("an operator suspends from a report: removed from upcoming tables, host handed over, audited", async ({ page, context, baseURL }) => {
  await hideDevOverlay(page);
  await signInOperatorContext(context, baseURL!, operator);
  await page.goto(`/admin/reports/${reportId}`);
  await page.getByTestId("report-manage-user").first().click();
  await expect(page).toHaveURL(new RegExp(`/admin/users/${target.id}\\?report=${reportId}`));
  await expect(page.getByRole("heading", { level: 1, name: TARGET_NAME })).toBeVisible();
  await expect(page.getByTestId("user-status")).toHaveAttribute("data-suspended", "false");
  await expect(page.getByTestId("user-reports-about")).toHaveText(t("admin.users.reportCount", { count: 1 }));
  await expect(page.getByTestId("user-upcoming").getByRole("listitem")).toHaveCount(2);
  const form = page.getByTestId("suspension-form");
  await expect(form.getByTestId("suspension-effect")).toHaveText(t("admin.users.form.suspendWarning", { count: 2 }));
  await expectAccessible(page, "admin user detail", "en");

  // 사유 없이는 보낼 수 없다
  const submit = form.getByRole("button", { name: t("admin.users.form.submitSuspend") });
  await expect(submit).toBeDisabled();
  await form.getByLabel(t("admin.users.form.noteLabel")).fill("Harassed a guest after the table");
  await submit.click();
  await expect(page.getByText(t("admin.users.form.doneSuspend", { left: 2 }))).toBeVisible();
  await expect(page.getByTestId("user-status")).toHaveAttribute("data-suspended", "true");
  await expect(page.getByTestId("user-upcoming")).toHaveCount(0);
  await expect(page.getByTestId("user-history").getByRole("listitem")).toHaveCount(1);
  await expect(page.getByTestId("user-history")).toContainText("Harassed a guest after the table");
  await expect(page.getByTestId("suspension-form")).toHaveAttribute("data-mode", "unsuspend");

  const { data: user } = await adminClient().from("users").select("is_suspended").eq("id", target.id).single().throwOnError();
  expect(user?.is_suspended).toBe(true);
  const { data: history } = await adminClient()
    .from("user_suspensions")
    .select("action, operator_id, note, report_id, left_tables, cancelled_tables")
    .eq("user_id", target.id)
    .throwOnError();
  expect(history).toEqual([
    { action: "suspend", operator_id: operator.id, note: "Harassed a guest after the table", report_id: reportId, left_tables: 2, cancelled_tables: 0 },
  ]);
  expect(await participantRows(tables.hosted, target.id)).toEqual([{ status: "cancelled" }]);
  expect(await participantRows(tables.joined, target.id)).toEqual([{ status: "cancelled" }]);
  const { data: hosted } = await adminClient().from("slots").select("host_id, status").eq("id", tables.hosted).single().throwOnError();
  expect(hosted).toEqual({ host_id: guest.id, status: "open" });

  const { data: audit } = await adminClient()
    .from("admin_audit_log")
    .select("action, target_type, target_id, result, detail")
    .eq("operator_id", operator.id)
    .like("action", "user.%")
    .throwOnError();
  expect(audit).toEqual([{ action: "user.suspend", target_type: "user", target_id: target.id, result: "ok", detail: { has_report: true } }]);
});

test("a suspended person sees a plain notice instead of hosting or joining", async ({ page, context, baseURL }) => {
  await hideDevOverlay(page);
  await signInContext(context, baseURL!, target);
  await page.goto("/slots/new");
  await expect(page.getByText(t("errors.accountRestricted.title"))).toBeVisible();
  await expect(page.getByText(/suspend/i)).toHaveCount(0);
  await expectAccessible(page, "create restricted", "en");

  await page.goto(`/slots/${tables.open}`);
  await waitForHydration(page);
  await page.getByRole("button", { name: "Join this table" }).click();
  await expect(page.getByText(t("errors.accountRestricted.body"))).toBeVisible();
  // 온보딩 시트를 열지 않는다
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await participantRows(tables.open, target.id)).toEqual([]);
});

test("the users page lists suspended people, opens by id, and lifts a suspension (ko)", async ({ page, context, baseURL }) => {
  const ko = translator("ko");
  await hideDevOverlay(page);
  await setLocaleCookie(context, baseURL!, "ko");
  await signInOperatorContext(context, baseURL!, operator);
  await page.goto("/admin/users");
  await expect(page.getByRole("navigation", { name: ko("admin.nav.label") }).getByRole("link", { name: ko("admin.nav.users") })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(page.locator(`[data-user-id="${target.id}"]`)).toContainText(TARGET_NAME);
  await expectAccessible(page, "admin users", "ko");

  const lookup = page.getByTestId("user-lookup");
  await lookup.getByLabel(ko("admin.users.lookup.label")).fill(target.id.slice(0, 8));
  await lookup.getByRole("button", { name: ko("admin.users.lookup.submit") }).click();
  await expect(lookup.getByRole("alert")).toHaveText(ko("admin.users.lookup.invalid"));
  await expectAccessible(page, "admin users lookup error", "ko");
  await lookup.getByLabel(ko("admin.users.lookup.label")).fill(target.id);
  await lookup.getByRole("button", { name: ko("admin.users.lookup.submit") }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/users/${target.id}$`));

  const form = page.getByTestId("suspension-form");
  await expect(form.getByTestId("suspension-effect")).toHaveText(ko("admin.users.form.unsuspendHint"));
  await form.getByLabel(ko("admin.users.form.noteLabel")).fill("이의 제기 확인");
  await form.getByRole("button", { name: ko("admin.users.form.submitUnsuspend") }).click();
  await expect(page.getByText(ko("admin.users.form.doneUnsuspend"))).toBeVisible();
  await expect(page.getByTestId("user-status")).toHaveAttribute("data-suspended", "false");
  await expect(page.getByTestId("user-history").getByRole("listitem")).toHaveCount(2);
  await expectAccessible(page, "admin user detail", "ko");
  // 빠진 모임은 되돌리지 않는다
  expect(await participantRows(tables.joined, target.id)).toEqual([{ status: "cancelled" }]);
  const { data: user } = await adminClient().from("users").select("is_suspended").eq("id", target.id).single().throwOnError();
  expect(user?.is_suspended).toBe(false);
});

test("an operator can't suspend themselves", async ({ page, context, baseURL }) => {
  await hideDevOverlay(page);
  await signInOperatorContext(context, baseURL!, operator);
  await page.goto(`/admin/users/${operator.id}`);
  const form = page.getByTestId("suspension-form");
  await expect(form.getByTestId("suspension-effect")).toHaveText(t("admin.users.form.selfHint"));
  await expect(form.getByRole("button", { name: t("admin.users.form.submitSuspend") })).toBeDisabled();
});

test("a deleted account shows as deleted, without the suspension form", async ({ page, context, baseURL }) => {
  const gone = await createTestUser();
  await markOnboarded(gone.id);
  try {
    await adminClient().rpc("delete_account", { p_user: gone.id }).throwOnError();
    await hideDevOverlay(page);
    await signInOperatorContext(context, baseURL!, operator);
    await page.goto(`/admin/users/${gone.id}`);
    await expect(page.getByTestId("user-status")).toHaveAttribute("data-state", "deleted");
    await expect(page.getByTestId("user-status")).toHaveText(t("admin.users.status.deleted"));
    await expect(page.getByTestId("user-profile-state")).toContainText("Deleted their account on");
    await expect(page.getByTestId("user-deleted-note")).toContainText(t("admin.users.deleted.title"));
    await expect(page.getByTestId("suspension-form")).toHaveCount(0);
    await expectAccessible(page, "admin deleted user", "en");
  } finally {
    await deleteTestUser(gone.id);
  }
});
