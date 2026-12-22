import { expect, test } from "@playwright/test";

import { hideDevOverlay, setLocaleCookie, translator } from "./scenarios/support";
import { expectAccessible } from "./support/a11y";
import { grantOperator, signInOperatorContext } from "./support/operator";
import {
  adminClient,
  createSlotFixture,
  createTestUser,
  deleteSlotFixture,
  deleteTestUser,
  markOnboarded,
  signInContext,
} from "./support/supabase";

// JT-802: 신고 큐. 운영자는 처리할 신고를 보고, 사람별로 거르고, 상태와 메모를 바꾼다. 바꾸면 감사 로그가 남는다.
test.describe.configure({ mode: "serial" });

type User = { id: string; email: string; password: string };
let operator: User;
let reporter: User;
let target: User;
let other: User;
let reportA = "";
let reportB = "";
const t = translator("en");
const TARGET_NAME = `Target ${Date.now() % 100000}`;
const REPORTER_NAME = `Reporter ${Date.now() % 100000}`;

test.beforeAll(async () => {
  [operator, reporter, target, other] = await Promise.all([createTestUser(), createTestUser(), createTestUser(), createTestUser()]);
  await Promise.all([operator, reporter, target, other].map((u) => markOnboarded(u.id)));
  await adminClient().from("users").update({ display_name: TARGET_NAME }).eq("id", target.id).throwOnError();
  await adminClient().from("users").update({ display_name: REPORTER_NAME }).eq("id", reporter.id).throwOnError();
  await grantOperator(operator.id);
  const { data } = await adminClient()
    .from("reports")
    .insert([
      { reporter_id: reporter.id, target_user_id: target.id, reason: "harassment", detail: "Kept messaging after I said no" },
      { reporter_id: other.id, target_user_id: target.id, reason: "spam" },
    ])
    .select("id, reason")
    .throwOnError();
  reportA = data!.find((r) => r.reason === "harassment")!.id;
  reportB = data!.find((r) => r.reason === "spam")!.id;
});

test.afterAll(async () => {
  await adminClient().from("reports").delete().in("id", [reportA, reportB]);
  for (const u of [operator, reporter, target, other]) if (u) await deleteTestUser(u.id);
});

test("members get 403 on the report queue and a report page", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, reporter);
  expect((await page.goto("/admin/reports"))?.status()).toBe(403);
  expect((await page.goto(`/admin/reports/${reportA}`))?.status()).toBe(403);
});

test("the queue lists open reports and filters by person", async ({ page, context, baseURL }) => {
  await hideDevOverlay(page);
  await signInOperatorContext(context, baseURL!, operator);
  await page.goto("/admin/reports");
  await expect(page.getByRole("heading", { level: 1, name: t("admin.reports.title") })).toBeVisible();
  await expect(page.getByRole("navigation", { name: t("admin.nav.label") }).getByRole("link", { name: t("admin.nav.reports") })).toHaveAttribute(
    "aria-current",
    "page",
  );
  const rowA = page.locator(`[data-report-id="${reportA}"]`);
  await expect(rowA).toContainText(t("report.reasons.harassment"));
  await expect(rowA).toContainText(TARGET_NAME);
  await expect(rowA).toContainText(REPORTER_NAME);
  await expect(rowA.getByText(t("admin.reports.status.new"))).toBeVisible();
  await expectAccessible(page, "admin reports", "en");

  // 신고자를 누르면 그 사람이 관련된 신고만 남는다
  await rowA.getByTestId("report-person").filter({ hasText: REPORTER_NAME }).click();
  await expect(page).toHaveURL(new RegExp(`user=${reporter.id}`));
  await expect(page.getByTestId("report-user-filter")).toContainText(REPORTER_NAME);
  await expect(page.locator(`[data-report-id="${reportA}"]`)).toBeVisible();
  await expect(page.locator(`[data-report-id="${reportB}"]`)).toHaveCount(0);
  // 대상으로 거르면 두 건 다
  await page.goto(`/admin/reports?user=${target.id}`);
  await expect(page.getByTestId("report-row")).toHaveCount(2);
});

test("an operator moves a report through review with a note, and it is audited", async ({ page, context, baseURL }) => {
  await hideDevOverlay(page);
  await signInOperatorContext(context, baseURL!, operator);
  await page.goto(`/admin/reports/${reportA}`);
  await expect(page.getByTestId("report-detail-text")).toHaveText("Kept messaging after I said no");
  await expect(page.getByText(t("admin.reports.otherReportsCount", { count: 1 }))).toBeVisible();
  await expect(page.getByText(t("admin.reports.notHandled"))).toBeVisible();
  await expectAccessible(page, "admin report detail", "en");

  const form = page.getByTestId("report-status-form");
  await form.getByLabel(t("admin.reports.status.reviewing")).check();
  await form.getByLabel(t("admin.reports.form.noteLabel")).fill("Asked the host for context");
  await form.getByRole("button", { name: t("admin.reports.form.submit") }).click();
  await expect(page.getByText(t("admin.reports.form.saved", { status: t("admin.reports.status.reviewing") }))).toBeVisible();
  await expect(page.locator("h1 + [data-status]")).toHaveAttribute("data-status", "reviewing");
  // 다음 선택지는 reviewing에서 갈 수 있는 것만
  await expect(form.getByRole("radio")).toHaveCount(2);
  await expect(form.getByLabel(t("admin.reports.form.noteLabel"))).toHaveValue("Asked the host for context");

  const { data: row } = await adminClient().from("reports").select("status, handled_by, resolution_note").eq("id", reportA).single().throwOnError();
  expect(row).toEqual({ status: "reviewing", handled_by: operator.id, resolution_note: "Asked the host for context" });
  const { data: audit } = await adminClient()
    .from("admin_audit_log")
    .select("action, target_type, target_id, result, detail")
    .eq("operator_id", operator.id)
    .eq("action", "report.set_status")
    .throwOnError();
  expect(audit).toEqual([
    { action: "report.set_status", target_type: "report", target_id: reportA, result: "ok", detail: { from: "new", to: "reviewing", has_note: true } },
  ]);

  // 그사이 다른 운영자가 바꿨으면 덮어쓰지 않는다
  await adminClient().from("reports").update({ status: "resolved" }).eq("id", reportA).throwOnError();
  await form.getByLabel(t("admin.reports.status.dismissed")).check();
  await form.getByRole("button", { name: t("admin.reports.form.submit") }).click();
  await expect(form.getByRole("alert")).toHaveText(t("errors.rpc.REPORT_STALE"));
  expect((await adminClient().from("reports").select("status").eq("id", reportA).single()).data?.status).toBe("resolved");
});

test("closed reports leave the open view and can be reopened (ko)", async ({ page, context, baseURL }) => {
  const ko = translator("ko");
  await hideDevOverlay(page);
  await setLocaleCookie(context, baseURL!, "ko");
  await signInOperatorContext(context, baseURL!, operator);
  await page.goto("/admin/reports");
  await expect(page.locator(`[data-report-id="${reportA}"]`)).toHaveCount(0);
  await page.getByTestId("report-view-resolved").click();
  await expect(page.locator(`[data-report-id="${reportA}"]`)).toBeVisible();
  await expectAccessible(page, "admin reports resolved", "ko");

  await page.goto(`/admin/reports/${reportA}`);
  const form = page.getByTestId("report-status-form");
  await expect(form.getByRole("radio")).toHaveCount(1);
  await form.getByLabel(ko("admin.reports.status.reviewing")).check();
  await form.getByRole("button", { name: ko("admin.reports.form.submit") }).click();
  await expect(page.locator("h1 + [data-status]")).toHaveAttribute("data-status", "reviewing");
  await expectAccessible(page, "admin report detail", "ko");
});

test("people who deleted their account carry a Deleted tag in reports and tables", async ({ page, context, baseURL }) => {
  const gone = await createTestUser();
  await markOnboarded(gone.id);
  let reportId = "";
  let tableId = "";
  try {
    tableId = await createSlotFixture({ hostId: other.id, guestIds: [gone.id], max: 6, title: "Deleted guest table" });
    const { data } = await adminClient()
      .from("reports")
      .insert({ reporter_id: reporter.id, target_user_id: gone.id, reason: "spam" })
      .select("id")
      .single()
      .throwOnError();
    reportId = data!.id;
    await adminClient().rpc("delete_account", { p_user: gone.id }).throwOnError();

    await hideDevOverlay(page);
    await signInOperatorContext(context, baseURL!, operator);
    await page.goto("/admin/reports");
    const row = page.locator(`[data-report-id="${reportId}"]`);
    await expect(row.getByTestId("person-deleted")).toHaveCount(1);
    await expect(row.getByTestId("person-deleted")).toHaveText(t("admin.people.deleted"));
    // 신고자는 탈퇴하지 않았다
    await expect(page.locator(`[data-report-id="${reportA}"]`).getByTestId("person-deleted")).toHaveCount(0);

    await page.goto(`/admin/reports/${reportId}`);
    await expect(page.getByTestId("person-deleted")).toHaveCount(1);
    await expectAccessible(page, "admin report with deleted person", "en");

    // 탈퇴로 빠진 참가자도 모임 상세 참가자 목록에서 꼬리표가 붙는다
    await page.goto(`/admin/tables/${tableId}`);
    await expect(page.getByTestId("table-roster").getByTestId("person-deleted")).toHaveCount(1);
  } finally {
    if (reportId) await adminClient().from("reports").delete().eq("id", reportId);
    if (tableId) await deleteSlotFixture(tableId);
    await deleteTestUser(gone.id);
  }
});
