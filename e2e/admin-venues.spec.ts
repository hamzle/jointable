import { expect, test, type Page } from "@playwright/test";

import { hideDevOverlay, translator } from "./scenarios/support";
import { expectAccessible } from "./support/a11y";
import { grantOperator, signInOperatorContext } from "./support/operator";
import { adminClient, createTestUser, deleteTestUser, markOnboarded, signInContext } from "./support/supabase";

// JT-807: 제휴 장소·혜택·직원 PIN·테이블 QR 관리. 운영자는 장소를 추가하고, 혜택과 PIN을 설정하고,
// QR을 내려받거나 인쇄하고, 필요하면 키를 재발급하고 장소를 숨긴다. 모든 쓰기는 감사 로그에 남는다.
test.describe.configure({ mode: "serial" });
// 한 테스트가 목록·추가·상세 화면을 처음 열고(개발 서버가 그때 컴파일) axe를 두 번 돌린다. 전체 실행에서 다른 worker와
// 서버를 나눠 쓰면 기본 30초를 넘긴다(다른 운영자 스펙과 같은 값)
test.setTimeout(90_000);

type User = { id: string; email: string; password: string };
let operator: User;
let member: User;
let venueId = "";
const t = translator("en");
const NAME_KO = `제휴 테스트 ${Date.now() % 100000}`;
const NAME_EN = `Partner test ${Date.now() % 100000}`;
const SEED_VENUE = "00000000-0000-4000-8000-000000000201";

/** 운영자 폼은 하이드레이션 뒤에만 입력한다(그 전에 누르면 브라우저 기본 제출이 된다) */
async function formsReady(page: Page) {
  for (const form of await page.locator("form[data-testid]").all()) await expect(form).toHaveAttribute("data-hydrated", "true");
}

test.beforeAll(async () => {
  [operator, member] = await Promise.all([createTestUser(), createTestUser()]);
  await Promise.all([operator, member].map((u) => markOnboarded(u.id)));
  await grantOperator(operator.id);
});

test.afterAll(async () => {
  // 장소를 지우면 키·혜택도 함께 지워진다(CASCADE). 감사 기록은 남는다.
  if (venueId) await adminClient().from("venues").delete().eq("id", venueId);
  for (const u of [operator, member]) if (u) await deleteTestUser(u.id);
});

test("members get 403 on the place pages and the QR download", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, member);
  expect((await page.goto("/admin/venues"))?.status()).toBe(403);
  expect((await page.goto(`/admin/venues/${SEED_VENUE}`))?.status()).toBe(403);
  expect((await page.goto(`/admin/venues/${SEED_VENUE}/qr`))?.status()).toBe(403);
  const download = await context.request.get(`/api/admin/venues/${SEED_VENUE}/qr`);
  expect(download.status()).toBe(403);
  expect(download.headers()["cache-control"]).toBe("private, no-store");
  expect(await download.text()).toBe("");
});

test("an operator adds a partner place and lands on its page", async ({ page, context, baseURL }) => {
  await hideDevOverlay(page);
  await signInOperatorContext(context, baseURL!, operator);
  await page.goto("/admin/venues");
  await expect(page.getByRole("navigation", { name: t("admin.nav.label") }).getByRole("link", { name: t("admin.nav.venues") })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(page.locator(`[data-venue-id="${SEED_VENUE}"]`)).toBeVisible();
  await expectAccessible(page, "admin places", "en");

  await page.getByRole("link", { name: t("admin.venues.add") }).click();
  await expect(page).toHaveURL(/\/admin\/venues\/new$/);
  await formsReady(page);
  const form = page.getByTestId("venue-form");
  // 필수 칸이 비면 서버에 보내지 않고 알린다
  await form.getByRole("button", { name: t("admin.venues.form.submitCreate") }).click();
  await expect(form.getByRole("alert")).toHaveText(t("admin.venues.form.invalid"));

  await form.getByLabel(t("admin.venues.form.nameKo")).fill(NAME_KO);
  await form.getByLabel(t("admin.venues.form.nameEn")).fill(NAME_EN);
  await form.getByLabel(t("admin.venues.form.type")).selectOption("bar");
  await form.getByLabel(t("admin.venues.form.area")).selectOption("hongdae");
  await form.getByLabel(t("admin.venues.form.address")).fill("Seoul Mapo-gu (e2e)");
  await form.getByLabel(t("admin.venues.form.latitude")).fill("37.5555");
  await form.getByLabel(t("admin.venues.form.longitude")).fill("126.9222");
  await form.getByLabel(t("admin.venues.form.maxConcurrent")).fill("3");
  await expectAccessible(page, "admin new place", "en");
  await form.getByRole("button", { name: t("admin.venues.form.submitCreate") }).click();

  await expect(page).toHaveURL(/\/admin\/venues\/[0-9a-f-]{36}$/);
  venueId = page.url().split("/").pop()!;
  await expect(page.getByRole("heading", { level: 1, name: NAME_KO })).toBeVisible();
  await expect(page.getByTestId("venue-qr")).toBeVisible();
  await expect(page.getByTestId("staff-pin-form")).toHaveAttribute("data-pin-set", "false");
  await expectAccessible(page, "admin place detail", "en");

  const { data: venue } = await adminClient()
    .from("venues")
    .select("source, verification_status, venue_type, area_code, name_en, max_concurrent_slots, active")
    .eq("id", venueId)
    .single()
    .throwOnError();
  expect(venue).toEqual({
    source: "partner",
    verification_status: "approved",
    venue_type: "bar",
    area_code: "hongdae",
    name_en: NAME_EN,
    max_concurrent_slots: 3,
    active: true,
  });
  const { data: audit } = await adminClient()
    .from("admin_audit_log")
    .select("action, target_type, target_id, result")
    .eq("operator_id", operator.id)
    .eq("action", "venue.create")
    .throwOnError();
  expect(audit).toEqual([{ action: "venue.create", target_type: "venue", target_id: venueId, result: "ok" }]);
});

test("an operator adds a perk and sets a staff PIN", async ({ page, context, baseURL }) => {
  await hideDevOverlay(page);
  await signInOperatorContext(context, baseURL!, operator);
  await page.goto(`/admin/venues/${venueId}`);
  await formsReady(page);

  const perk = page.getByTestId("new-benefit-form");
  await perk.getByLabel(t("admin.venues.benefits.text.en")).fill("Free soft drink");
  await perk.getByLabel(t("admin.venues.benefits.text.ko")).fill("음료 한 잔 무료");
  await perk.getByLabel(t("admin.venues.benefits.minCheckedIn")).fill("3");
  await perk.getByRole("button", { name: t("admin.venues.benefits.submitCreate") }).click();
  await expect(page.getByText(t("admin.venues.benefits.created"))).toBeVisible();
  const saved = page.getByTestId("benefit-form");
  await expect(saved).toHaveCount(1);
  await expect(saved.getByLabel(t("admin.venues.benefits.text.en"))).toHaveValue("Free soft drink");
  await expect(saved.getByTestId("benefit-usage")).toHaveText(t("admin.venues.benefits.usage", { issued: 0, redeemed: 0 }));
  await expect(perk.getByLabel(t("admin.venues.benefits.text.en"))).toHaveValue("");

  const pin = page.getByTestId("staff-pin-form");
  await pin.getByLabel(t("admin.venues.pin.label")).fill("123456");
  await pin.getByRole("button", { name: t("admin.venues.pin.submit") }).click();
  await expect(pin.getByRole("alert")).toHaveText(t("admin.venues.pin.invalid"));
  await pin.getByLabel(t("admin.venues.pin.label")).fill("482915");
  await pin.getByRole("button", { name: t("admin.venues.pin.submit") }).click();
  await expect(page.getByText(t("admin.venues.pin.done"))).toBeVisible();
  await expect(pin).toHaveAttribute("data-pin-set", "true");
  await expect(pin.getByLabel(t("admin.venues.pin.label"))).toHaveValue("");

  const { data: benefits } = await adminClient()
    .from("venue_benefits")
    .select("benefit_text, min_checked_in, valid_from, valid_to, active")
    .eq("venue_id", venueId)
    .throwOnError();
  expect(benefits).toEqual([
    { benefit_text: { en: "Free soft drink", ko: "음료 한 잔 무료" }, min_checked_in: 3, valid_from: null, valid_to: null, active: true },
  ]);
  const { data: secret } = await adminClient().from("venue_secrets").select("staff_pin_hash").eq("venue_id", venueId).single().throwOnError();
  expect(secret?.staff_pin_hash).toMatch(/^scrypt\$/);
  expect(secret?.staff_pin_hash).not.toContain("482915");
  const { data: audit } = await adminClient()
    .from("admin_audit_log")
    .select("action, result, detail")
    .eq("operator_id", operator.id)
    .in("action", ["benefit.create", "venue.set_pin"])
    .order("id")
    .throwOnError();
  expect(audit?.map((row) => [row.action, row.result])).toEqual([
    ["benefit.create", "ok"],
    ["venue.set_pin", "ok"],
  ]);
  expect(JSON.stringify(audit)).not.toContain("482915");
});

test("the QR code downloads as SVG and prints, and reissuing changes the key", async ({ page, context, baseURL }) => {
  await hideDevOverlay(page);
  await signInOperatorContext(context, baseURL!, operator);

  const download = await context.request.get(`/api/admin/venues/${venueId}/qr`);
  expect(download.status()).toBe(200);
  expect(download.headers()["content-type"]).toContain("image/svg+xml");
  expect(download.headers()["content-disposition"]).toContain("attachment");
  expect(download.headers()["cache-control"]).toBe("private, no-store");
  const svg = await download.text();
  expect(svg).toContain("<svg");
  expect(svg).toContain(NAME_EN);
  const { data: before } = await adminClient().from("venue_secrets").select("qr_secret").eq("venue_id", venueId).single().throwOnError();
  expect(svg).not.toContain(before!.qr_secret);

  await page.goto(`/admin/venues/${venueId}/qr`);
  const card = page.getByTestId("venue-qr-card");
  await expect(card.getByTestId("venue-qr")).toBeVisible();
  await expect(card).toContainText(translator("en")("admin.venues.print.heading"));
  await expect(card).toContainText(translator("ko")("admin.venues.print.heading"));
  await expect(page.getByRole("button", { name: t("admin.venues.print.printButton") })).toBeVisible();
  await expectAccessible(page, "admin place QR print", "en");
  // 인쇄할 때는 운영자 메뉴와 안내가 빠지고 카드만 남는다
  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("navigation", { name: t("admin.nav.label") })).toBeHidden();
  await expect(page.getByRole("button", { name: t("admin.venues.print.printButton") })).toBeHidden();
  await expect(card).toBeVisible();
  await page.emulateMedia({ media: "screen" });

  await page.goto(`/admin/venues/${venueId}`);
  await formsReady(page);
  const rotate = page.getByTestId("rotate-qr-form");
  const submit = rotate.getByRole("button", { name: t("admin.venues.qr.rotateSubmit") });
  await expect(submit).toBeDisabled();
  await rotate.getByLabel(t("admin.venues.qr.rotateConfirm")).check();
  await submit.click();
  await expect(page.getByText(t("admin.venues.qr.rotated"))).toBeVisible();
  const { data: after } = await adminClient().from("venue_secrets").select("qr_secret").eq("venue_id", venueId).single().throwOnError();
  expect(after!.qr_secret).not.toBe(before!.qr_secret);
  const reissued = await context.request.get(`/api/admin/venues/${venueId}/qr`);
  expect(await reissued.text()).not.toBe(svg);
});

test("hiding a place keeps it listed as hidden", async ({ page, context, baseURL }) => {
  await hideDevOverlay(page);
  await signInOperatorContext(context, baseURL!, operator);
  await page.goto(`/admin/venues/${venueId}`);
  await formsReady(page);
  const form = page.getByTestId("venue-form");
  await form.getByLabel(t("admin.venues.form.active")).uncheck();
  await form.getByRole("button", { name: t("admin.venues.form.submitUpdate") }).click();
  await expect(page.getByText(t("admin.venues.form.saved"))).toBeVisible();
  await expect(page.locator("h1 + [data-testid=venue-status]")).toHaveAttribute("data-active", "false");

  await page.goto("/admin/venues");
  await expect(page.locator(`[data-venue-id="${venueId}"]`).getByTestId("venue-status")).toHaveAttribute("data-active", "false");

  const { data: visible } = await adminClient().from("venues").select("active").eq("id", venueId).single().throwOnError();
  expect(visible?.active).toBe(false);
  const { data: audit } = await adminClient()
    .from("admin_audit_log")
    .select("action, detail")
    .eq("operator_id", operator.id)
    .eq("action", "venue.update")
    .throwOnError();
  expect(audit).toEqual([{ action: "venue.update", detail: { active: false } }]);
});
