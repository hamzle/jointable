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
  participantRows,
  signInContext,
} from "./support/supabase";

// JT-804: 모임 강제 취소. 운영자는 신고에서 모임 관리 화면으로 가서 사유 코드와 메모로 취소한다.
// 참가자는 joined → cancelled(시간대 해제)되고, 사유 없는 slot_cancelled 알림을 받는다. 감사 로그에 남는다.
test.describe.configure({ mode: "serial" });

type User = { id: string; email: string; password: string };
let operator: User;
let host: User;
let guestA: User;
let guestB: User;
let tableId = "";
let reportId = "";
const t = translator("en");
const TITLE = `Force cancel ${Date.now() % 100000}`;

test.beforeAll(async () => {
  [operator, host, guestA, guestB] = await Promise.all([createTestUser(), createTestUser(), createTestUser(), createTestUser()]);
  await Promise.all([operator, host, guestA, guestB].map((u) => markOnboarded(u.id)));
  await grantOperator(operator.id);
  tableId = await createSlotFixture({ hostId: host.id, guestIds: [guestA.id, guestB.id], max: 6, min: 2, status: "confirmed", joinedCount: 3, title: TITLE });
  const { data } = await adminClient()
    .from("reports")
    .insert({ reporter_id: guestA.id, target_user_id: host.id, slot_id: tableId, reason: "unsafe" })
    .select("id")
    .single()
    .throwOnError();
  reportId = data!.id;
});

test.afterAll(async () => {
  if (reportId) await adminClient().from("reports").delete().eq("id", reportId);
  if (tableId) await deleteSlotFixture(tableId);
  for (const u of [operator, host, guestA, guestB]) if (u) await deleteTestUser(u.id);
});

test("members get 403 on the table pages", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, guestA);
  expect((await page.goto("/admin/tables"))?.status()).toBe(403);
  expect((await page.goto(`/admin/tables/${tableId}`))?.status()).toBe(403);
});

test("the tables page lists upcoming tables and opens one by id", async ({ page, context, baseURL }) => {
  await hideDevOverlay(page);
  await signInOperatorContext(context, baseURL!, operator);
  await page.goto("/admin/tables");
  await expect(page.getByRole("navigation", { name: t("admin.nav.label") }).getByRole("link", { name: t("admin.nav.tables") })).toHaveAttribute(
    "aria-current",
    "page",
  );
  const row = page.locator(`[data-table-id="${tableId}"]`);
  await expect(row).toContainText(TITLE);
  await expect(row.getByTestId("table-status")).toHaveAttribute("data-status", "confirmed");
  await expectAccessible(page, "admin tables", "en");

  const lookup = page.getByTestId("table-lookup");
  await lookup.getByLabel(t("admin.tables.lookup.label")).fill("not-an-id");
  await lookup.getByRole("button", { name: t("admin.tables.lookup.submit") }).click();
  await expect(lookup.getByRole("alert")).toHaveText(t("admin.tables.lookup.invalid"));
  await lookup.getByLabel(t("admin.tables.lookup.label")).fill(tableId);
  await lookup.getByRole("button", { name: t("admin.tables.lookup.submit") }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/tables/${tableId}$`));
  await expect(page.getByRole("heading", { level: 1, name: TITLE })).toBeVisible();
});

test("an operator cancels a table from a report: everyone is released and notified, and it is audited", async ({ page, context, baseURL }) => {
  await hideDevOverlay(page);
  await signInOperatorContext(context, baseURL!, operator);
  await page.goto(`/admin/reports/${reportId}`);
  await page.getByTestId("report-table-link").click();
  await expect(page).toHaveURL(new RegExp(`/admin/tables/${tableId}\\?report=${reportId}`));
  await expect(page.getByTestId("table-roster").getByRole("listitem")).toHaveCount(3);
  const form = page.getByTestId("cancel-slot-form");
  await expect(form.getByTestId("cancel-effect")).toHaveText(t("admin.tables.form.warning", { count: 3 }));
  await expectAccessible(page, "admin table detail", "en");

  // 사유 코드와 메모가 모두 있어야 보낼 수 있다
  const submit = form.getByRole("button", { name: t("admin.tables.form.submit") });
  await expect(submit).toBeDisabled();
  await form.getByLabel(t("admin.tables.reasons.venue_unavailable")).check();
  await expect(submit).toBeDisabled();
  await form.getByLabel(t("admin.tables.form.noteLabel")).fill("Restaurant closed for a private event");
  await submit.click();
  await expect(page.getByText(t("admin.tables.form.done", { count: 3 }))).toBeVisible();
  await expect(page.locator("h1 + [data-testid=table-status]")).toHaveAttribute("data-status", "cancelled");
  await expect(page.getByTestId("table-cancellation")).toContainText("Restaurant closed for a private event");
  await expect(page.getByTestId("cancel-slot-form")).toHaveAttribute("data-mode", "closed");

  const { data: slot } = await adminClient().from("slots").select("status").eq("id", tableId).single().throwOnError();
  expect(slot?.status).toBe("cancelled");
  for (const u of [host, guestA, guestB]) expect(await participantRows(tableId, u.id)).toEqual([{ status: "cancelled" }]);
  const { data: record } = await adminClient()
    .from("slot_cancellations")
    .select("operator_id, reason, note, report_id, previous_status, cancelled_participants, checked_in_kept")
    .eq("slot_id", tableId)
    .single()
    .throwOnError();
  expect(record).toEqual({
    operator_id: operator.id,
    reason: "venue_unavailable",
    note: "Restaurant closed for a private event",
    report_id: reportId,
    previous_status: "confirmed",
    cancelled_participants: 3,
    checked_in_kept: 0,
  });
  const { data: notes } = await adminClient()
    .from("notifications")
    .select("user_id")
    .eq("type", "slot_cancelled")
    .eq("payload->>slot_id", tableId)
    .throwOnError();
  expect(notes?.map((n) => n.user_id).sort()).toEqual([host.id, guestA.id, guestB.id].sort());
  const { data: audit } = await adminClient()
    .from("admin_audit_log")
    .select("action, target_type, target_id, result, detail")
    .eq("operator_id", operator.id)
    .eq("action", "slot.cancel")
    .throwOnError();
  expect(audit).toEqual([
    { action: "slot.cancel", target_type: "slot", target_id: tableId, result: "ok", detail: { reason: "venue_unavailable", has_report: true } },
  ]);
});

test("a guest sees a plain cancellation alert without the reason (ko)", async ({ page, context, baseURL }) => {
  const ko = translator("ko");
  await hideDevOverlay(page);
  await setLocaleCookie(context, baseURL!, "ko");
  await signInContext(context, baseURL!, guestA);
  await page.goto("/notifications");
  const alert = page.getByRole("link").filter({ hasText: "계획이 바뀌어 죄송해요" });
  await expect(alert).toHaveCount(1);
  await expect(page.getByText(/private event|장소에서 받을 수 없음/)).toHaveCount(0);
  await expectAccessible(page, "alerts with a cancellation", "ko");
  expect(ko("notifications.types.slot_cancelled", { title: TITLE })).toContain(TITLE);
});

test("a cancelled table can't be cancelled again (ko)", async ({ page, context, baseURL }) => {
  const ko = translator("ko");
  await hideDevOverlay(page);
  await setLocaleCookie(context, baseURL!, "ko");
  await signInOperatorContext(context, baseURL!, operator);
  await page.goto(`/admin/tables/${tableId}`);
  const form = page.getByTestId("cancel-slot-form");
  await expect(form).toHaveAttribute("data-mode", "closed");
  await expect(form).toContainText(ko("admin.tables.form.closed"));
  await expect(page.getByTestId("table-cancellation")).toContainText(ko("admin.tables.reasons.venue_unavailable"));
  await expectAccessible(page, "admin table cancelled", "ko");
  // 취소된 모임은 목록에서 빠진다
  await page.goto("/admin/tables");
  await expect(page.locator(`[data-table-id="${tableId}"]`)).toHaveCount(0);
});
