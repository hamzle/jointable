import { expect, test, type Page } from "@playwright/test";

import { hideDevOverlay, translator } from "./scenarios/support";
import { expectAccessible } from "./support/a11y";
import { grantOperator, signInOperatorContext } from "./support/operator";
import { adminClient, createTestUser, deleteTestUser, markOnboarded, signInContext } from "./support/supabase";

// JT-805(D-13): 운영자는 장소 요청 대기열에서 요청을 맡고(확인 중), 점포에 전화로 확인한 장소를 추가하고,
// 승인하거나 사유와 함께 거절한다. 접수 후 12시간이 지난 요청은 강조되고, 승인 뒤 취소된 요청은 점포에 알릴 목록에 보인다.
test.describe.configure({ mode: "serial" });
test.setTimeout(90_000);

type User = { id: string; email: string; password: string };
let operator: User;
let member: User;
let venueId = "";
const t = translator("en");
const SUFFIX = Date.now() % 100000;
const PLACE_APPROVE = `Noodle Corner ${SUFFIX}`;
const PLACE_REJECT = `Rooftop Grill ${SUFFIX}`;
const VENUE_KO = `확인 식당 ${SUFFIX}`;
const HOUR = 60 * 60 * 1000;
const ids = { approve: "", reject: "" };

async function formsReady(page: Page) {
  for (const form of await page.locator("form[data-testid]").all()) await expect(form).toHaveAttribute("data-hydrated", "true");
}

test.beforeAll(async () => {
  [operator, member] = await Promise.all([createTestUser(), createTestUser()]);
  await Promise.all([operator, member].map((u) => markOnboarded(u.id)));
  await grantOperator(operator.id);
  const desired = new Date(Date.now() + 2 * 24 * HOUR).toISOString();
  // 승인할 요청은 13시간 전에 접수됐다(목표 12시간 초과), 거절할 요청은 방금 접수됐다
  // 키가 다른 행을 한 번에 넣으면 빠진 열이 NULL로 가므로 따로 넣는다
  const insert = async (row: Record<string, unknown>) => {
    const { data } = await adminClient()
      .from("venue_requests")
      .insert({ user_id: member.id, category_code: "dining_meal", desired_start: desired, ...row } as never)
      .select("id")
      .single()
      .throwOnError();
    return data!.id as string;
  };
  ids.approve = await insert({
    place_name: PLACE_APPROVE,
    party_size: 4,
    note: "Window seat if possible",
    created_at: new Date(Date.now() - 13 * HOUR).toISOString(),
  });
  ids.reject = await insert({ place_name: PLACE_REJECT, party_size: 5 });
});

test.afterAll(async () => {
  if (member) await adminClient().from("venue_requests").delete().eq("user_id", member.id);
  if (venueId) await adminClient().from("venues").delete().eq("id", venueId);
  for (const u of [operator, member]) if (u) await deleteTestUser(u.id);
});

test("members get 403 on the request pages", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, member);
  expect((await page.goto("/admin/requests"))?.status()).toBe(403);
  expect((await page.goto(`/admin/requests/${ids.approve}`))?.status()).toBe(403);
});

test("the home page and the queue highlight requests past the 12-hour target", async ({ page, context, baseURL }) => {
  await hideDevOverlay(page);
  await signInOperatorContext(context, baseURL!, operator);
  await page.goto("/admin");
  const summary = page.getByTestId("request-summary");
  await expect(summary.getByTestId("request-summary-overdue")).toBeVisible();
  await summary.getByRole("link", { name: t("admin.requests.summary.link") }).click();

  await expect(page).toHaveURL(/\/admin\/requests$/);
  await expect(page.getByRole("navigation", { name: t("admin.nav.label") }).getByRole("link", { name: t("admin.nav.requests") })).toHaveAttribute(
    "aria-current",
    "page",
  );
  const late = page.locator(`[data-request-id="${ids.approve}"]`);
  const fresh = page.locator(`[data-request-id="${ids.reject}"]`);
  await expect(late).toContainText(PLACE_APPROVE);
  await expect(late.getByTestId("request-overdue")).toHaveText(t("admin.requests.overdue", { hours: 12 }));
  await expect(fresh).toContainText(PLACE_REJECT);
  await expect(fresh.getByTestId("request-overdue")).toHaveCount(0);
  // 오래된 요청이 먼저
  const order = await page.getByTestId("request-row").evaluateAll((rows) => rows.map((r) => r.getAttribute("data-request-id")));
  expect(order.indexOf(ids.approve)).toBeLessThan(order.indexOf(ids.reject));
  await expectAccessible(page, "admin requests", "en");
});

test("an operator takes a request, adds the confirmed place and approves it", async ({ page, context, baseURL }) => {
  await hideDevOverlay(page);
  await signInOperatorContext(context, baseURL!, operator);
  await page.goto(`/admin/requests/${ids.approve}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(t("admin.requests.detailTitle", { place: PLACE_APPROVE }));
  await expect(page.getByTestId("request-fields")).toContainText("Window seat if possible");
  await formsReady(page);

  await page.getByRole("button", { name: t("admin.requests.contacting.submit") }).click();
  await expect(page.getByTestId("request-contacting-form")).toHaveCount(0);
  await expect(page.locator("h1 + [data-status]")).toHaveAttribute("data-status", "contacting");
  const { data: taken } = await adminClient().from("venue_requests").select("status, handled_by").eq("id", ids.approve).single().throwOnError();
  expect(taken).toEqual({ status: "contacting", handled_by: operator.id });

  // 확인된 장소 추가(점포가 전화로 동의한 곳)
  await page.getByTestId("curated-venue").locator("summary").click();
  const venueForm = page.getByTestId("curated-venue-form");
  await expect(venueForm).toHaveAttribute("data-hydrated", "true");
  await venueForm.getByLabel(t("admin.venues.form.nameKo")).fill(VENUE_KO);
  await venueForm.getByLabel(t("admin.venues.form.area")).selectOption("hongdae");
  await venueForm.getByLabel(t("admin.venues.form.address")).fill("Seoul Mapo-gu (e2e)");
  await venueForm.getByLabel(t("admin.venues.form.latitude")).fill("37.5560");
  await venueForm.getByLabel(t("admin.venues.form.longitude")).fill("126.9100");
  await venueForm.getByRole("button", { name: t("admin.requests.venueForm.submit") }).click();
  await expect(page).toHaveURL(/\?venue=/);
  venueId = new URL(page.url()).searchParams.get("venue")!;
  const { data: venue } = await adminClient()
    .from("venues")
    .select("source, verification_status, venue_type, standing_approval, max_party_size")
    .eq("id", venueId)
    .single()
    .throwOnError();
  expect(venue).toEqual({ source: "curated", verification_status: "approved", venue_type: "restaurant", standing_approval: false, max_party_size: null });

  const approve = page.getByTestId("request-approve-form");
  await expect(approve).toHaveAttribute("data-hydrated", "true");
  await expect(approve.getByLabel(t("admin.requests.approve.venue"))).toHaveValue(venueId);
  await expect(approve.getByLabel(t("admin.requests.approve.partyMax"))).toHaveValue("4");
  await approve.getByLabel(t("admin.requests.approve.partyMax")).fill("6");
  await expectAccessible(page, "admin request detail", "en");
  await approve.getByRole("button", { name: t("admin.requests.approve.submit") }).click();

  await expect(page.getByTestId("request-approved")).toContainText(VENUE_KO);
  await expect(page.getByTestId("request-approve-form")).toHaveCount(0);
  const { data: done } = await adminClient()
    .from("venue_requests")
    .select("status, approved_venue_id, approved_party_max, approved_start, desired_start")
    .eq("id", ids.approve)
    .single()
    .throwOnError();
  expect(done).toMatchObject({ status: "approved", approved_venue_id: venueId, approved_party_max: 6 });
  // 기본 시간대는 희망 시각부터(서울 시각 그대로 왕복)
  expect(Date.parse(done!.approved_start!)).toBe(Date.parse(done!.desired_start) - (Date.parse(done!.desired_start) % 60000));

  const { data: audit } = await adminClient()
    .from("admin_audit_log")
    .select("action, target_type, target_id, detail")
    .eq("operator_id", operator.id)
    .in("action", ["venue_request.contacting", "venue.create_curated", "venue_request.approve"])
    .order("id")
    .throwOnError();
  expect(audit).toEqual([
    { action: "venue_request.contacting", target_type: "venue_request", target_id: ids.approve, detail: {} },
    { action: "venue.create_curated", target_type: "curated_venue", target_id: venueId, detail: { active: true, standing_approval: false, request_id: ids.approve } },
    { action: "venue_request.approve", target_type: "venue_request", target_id: ids.approve, detail: { venue_id: venueId, party_max: 6 } },
  ]);
  const { count } = await adminClient()
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("user_id", member.id)
    .eq("type", "venue_request_approved")
    .throwOnError();
  expect(count).toBe(1);
});

test("an operator declines a request with a reason", async ({ page, context, baseURL }) => {
  await hideDevOverlay(page);
  await signInOperatorContext(context, baseURL!, operator);
  await page.goto(`/admin/requests/${ids.reject}`);
  await formsReady(page);
  const reject = page.getByTestId("request-reject-form");
  await reject.getByRole("button", { name: t("admin.requests.reject.submit") }).click();
  await expect(reject.getByRole("alert")).toHaveText(t("admin.requests.reject.invalid"));
  await reject.getByLabel(t("admin.requests.reasons.no_answer")).check();
  await reject.getByRole("button", { name: t("admin.requests.reject.submit") }).click();
  await expect(page.getByTestId("request-declined")).toHaveText(t("admin.requests.reasons.no_answer"));
  const { data } = await adminClient().from("venue_requests").select("status, reject_reason, handled_by").eq("id", ids.reject).single().throwOnError();
  expect(data).toEqual({ status: "rejected", reject_reason: "no_answer", handled_by: operator.id });
});

test("a cancellation after approval shows up in the tell-the-place list", async ({ page, context, baseURL }) => {
  // 요청자가 승인 뒤 취소한 것처럼(cancel_venue_request와 같은 결과: resolved_at은 남는다)
  await adminClient().from("venue_requests").update({ status: "cancelled", cancelled_at: new Date().toISOString() }).eq("id", ids.approve).throwOnError();
  await hideDevOverlay(page);
  await signInOperatorContext(context, baseURL!, operator);
  await page.goto("/admin/requests?status=notify");
  const row = page.locator(`[data-request-id="${ids.approve}"]`);
  await expect(row.getByTestId("request-notify")).toBeVisible();
  await expect(page.locator(`[data-request-id="${ids.reject}"]`)).toHaveCount(0);
  await row.getByRole("link").first().click();
  await expect(page.getByTestId("request-notify-panel")).toContainText(VENUE_KO);
  await expectAccessible(page, "admin request notify", "en");
});
