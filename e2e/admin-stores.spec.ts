import { expect, test, type Page } from "@playwright/test";

import { hideDevOverlay } from "./scenarios/support";
import { expectAccessible } from "./support/a11y";
import { grantOperator, signInOperatorContext } from "./support/operator";
import { skipIntro, waitForHydration } from "./support/page";
import { adminClient, createTestUser, deleteTestUser, markOnboarded, signInContext } from "./support/supabase";

// JT-312b(D-21i~k): 운영자가 점포 계정을 제휴 장소에 연결하면 점포는 그 장소에서 QR 체크인으로 열고,
// 그 계정이 호스트인 모임에 "Partner store" 배지가 보인다. 해제하면 배지가 없어지고 자기 장소가 다시 열린다.
test.describe.configure({ mode: "serial" });
test.setTimeout(90_000);

type User = { id: string; email: string; password: string };
let operator: User;
let store: User;
let viewer: User;
let ownVenue = "";
let partnerVenue = "";
let slotPath = "";
const run = Date.now().toString(36);
const STORE_NAME = `E2E Link Store ${run}`;
const PARTNER_NAME = `E2E Link Partner ${run}`;

async function formsReady(page: Page) {
  for (const form of await page.locator("form[data-testid]").all()) await expect(form).toHaveAttribute("data-hydrated", "true");
}

test.beforeAll(async () => {
  [operator, store, viewer] = await Promise.all([createTestUser(), createTestUser(), createTestUser()]);
  await Promise.all([operator, store, viewer].map((u) => markOnboarded(u.id)));
  await grantOperator(operator.id);
  const admin = adminClient();
  // 점포 계정(SNS 없음)과 자기 장소. 앱의 전환 화면은 store-host.spec.ts가 본다
  const { data: own } = await admin
    .from("venues")
    .insert({
      venue_type: "restaurant",
      source: "store",
      verification_status: "approved",
      name_ko: STORE_NAME,
      name_en: STORE_NAME,
      area_code: "hongdae",
      address: "Seoul Mapo-gu (e2e store)",
      max_concurrent_slots: 1,
      owner_user_id: store.id,
    })
    .select("id")
    .single()
    .throwOnError();
  ownVenue = own!.id;
  await admin
    .from("store_hosts")
    .insert({ user_id: store.id, venue_id: ownVenue, store_url: `https://map.naver.com/p/e2e-${run}`, url_kind: "naver_map" })
    .throwOnError();
  const { data: partner } = await admin
    .from("venues")
    .insert({
      venue_type: "restaurant",
      source: "partner",
      verification_status: "approved",
      name_ko: PARTNER_NAME,
      name_en: PARTNER_NAME,
      area_code: "hongdae",
      address: "Seoul Mapo-gu (e2e partner)",
      latitude: 37.556,
      longitude: 126.921,
      max_concurrent_slots: 2,
    })
    .select("id")
    .single()
    .throwOnError();
  partnerVenue = partner!.id;
});

test.afterAll(async () => {
  const admin = adminClient();
  if (store) await admin.from("slots").delete().eq("host_id", store.id);
  for (const u of [operator, store, viewer]) if (u) await deleteTestUser(u.id);
  if (partnerVenue) await admin.from("venues").delete().eq("id", partnerVenue);
});

test.beforeEach(async ({ page }) => {
  await skipIntro(page);
});

test("the operator links a store to a partner place, and it's audited", async ({ page, context, baseURL }) => {
  await hideDevOverlay(page);
  await signInOperatorContext(context, baseURL!, operator);
  await page.goto("/admin/stores");
  const row = page.locator(`[data-testid="store-row"][data-user-id="${store.id}"]`);
  await expect(row).toContainText(STORE_NAME);
  await expect(row).toContainText("Not linked");
  await expectAccessible(page, "admin stores", "en");

  await row.getByRole("link", { name: STORE_NAME }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(STORE_NAME);
  await formsReady(page);
  const form = page.getByTestId("store-link-form");
  await form.getByRole("button", { name: "Link store" }).click();
  await expect(form.getByRole("alert")).toHaveText("Choose a partner place.");
  await form.getByLabel("Partner place").selectOption({ label: `${PARTNER_NAME} (Hongdae / Yeonnam)` });
  await expectAccessible(page, "admin store detail", "en");
  await form.getByRole("button", { name: "Link store" }).click();
  await expect(page.getByTestId("store-partner-place")).toContainText(PARTNER_NAME);
  await expect(page.getByTestId("store-unlink-form")).toBeVisible();

  const { data } = await adminClient().from("store_hosts").select("partner_venue_id").eq("user_id", store.id).single().throwOnError();
  expect(data).toEqual({ partner_venue_id: partnerVenue });
  const { data: own } = await adminClient().from("venues").select("active").eq("id", ownVenue).single().throwOnError();
  expect(own).toEqual({ active: false });
  const { data: audit } = await adminClient()
    .from("admin_audit_log")
    .select("action, target_type, target_id, result, detail")
    .eq("operator_id", operator.id)
    .eq("action", "store.link")
    .throwOnError();
  expect(audit).toEqual([{ action: "store.link", target_type: "user", target_id: store.id, result: "ok", detail: { venue_id: partnerVenue } }]);
});

test("the linked store hosts at the partner place with QR check-in", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, store);
  await page.goto("/me/trust");
  await waitForHydration(page);
  await expect(page.getByTestId("store-partner")).toContainText(PARTNER_NAME);
  await expect(page.getByTestId("host-eligibility")).toHaveAttribute("data-verified", "true");

  await page.goto("/slots/new");
  await waitForHydration(page);
  await page.getByRole("radio", { name: "Korean Meal" }).check();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByTestId("venue-tabs").getByRole("tab", { name: "Your store" }).click();
  const panel = page.getByTestId("venue-panel");
  await expect(panel.getByRole("radio")).toHaveCount(1);
  await panel.getByRole("radio", { name: new RegExp(PARTNER_NAME) }).check();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  const first = await page.getByTestId("start-time").locator("option:not([disabled])").first().getAttribute("value");
  await page.getByTestId("start-time").selectOption(first!);
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("textbox", { name: "Title" }).fill(`Partner store table ${run}`);
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Host this table" }).click();
  await expect(page).toHaveURL(/\/slots\/[0-9a-f-]{36}$/);
  slotPath = new URL(page.url()).pathname;

  const { data } = await adminClient().from("slots").select("venue_id, checkin_method, venue_source").eq("host_id", store.id).throwOnError();
  expect(data).toEqual([{ venue_id: partnerVenue, checkin_method: "venue_qr", venue_source: "partner" }]);
});

test("guests see the Partner store badge instead of Account not verified", async ({ page, context, baseURL }) => {
  expect(slotPath).not.toBe("");
  await signInContext(context, baseURL!, viewer);
  await page.goto(slotPath);
  await waitForHydration(page);
  const host = page.getByTestId("host");
  await expect(host.getByText("Partner store")).toBeVisible();
  await expect(host.getByText("Account not verified")).toHaveCount(0);
});

test("unlinking removes the badge and reopens the store's own place", async ({ page, context, baseURL }) => {
  await hideDevOverlay(page);
  await signInOperatorContext(context, baseURL!, operator);
  await page.goto(`/admin/stores/${store.id}`);
  await formsReady(page);
  const form = page.getByTestId("store-unlink-form");
  await expect(form.getByRole("button", { name: "Unlink store" })).toBeDisabled();
  await form.getByLabel("I understand").check();
  await form.getByRole("button", { name: "Unlink store" }).click();
  await expect(page.getByTestId("store-link-form")).toBeVisible();
  await expect(page.getByTestId("store-partner-place")).toHaveText("Not linked");

  const { data: own } = await adminClient().from("venues").select("active").eq("id", ownVenue).single().throwOnError();
  expect(own).toEqual({ active: true });
  await page.goto(slotPath);
  await expect(page.getByTestId("host").getByText("Account not verified")).toBeVisible();
});
