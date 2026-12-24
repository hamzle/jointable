import { expect, test, type Browser, type Page } from "@playwright/test";

import { hideDevOverlay, translator } from "./scenarios/support";
import { expectAccessible } from "./support/a11y";
import { grantOperator, signInOperatorContext } from "./support/operator";
import { skipIntro } from "./support/page";
import { adminClient, createTestUser, deleteTestUser, markOnboarded, signInContext } from "./support/supabase";

// JT-809: 숙소 등록·로비 QR. 운영자는 숙소를 추가하고, 로비 QR을 내려받거나 인쇄하고, 필요하면 코드를
// 재발급하고 숙소를 숨긴다. 손님이 로비 QR 주소로 들어오면 피드 머리에 숙소가 보인다. 모든 쓰기는 감사 로그에 남는다.
test.describe.configure({ mode: "serial" });
// 한 테스트가 목록·추가·상세 화면을 처음 열고(개발 서버가 그때 컴파일) axe를 두 번 돌린다. 전체 실행에서 다른 worker와
// 서버를 나눠 쓰면 기본 30초를 넘긴다(다른 운영자 스펙과 같은 값)
test.setTimeout(90_000);

type User = { id: string; email: string; password: string };
let operator: User;
let member: User;
let hotelId = "";
const t = translator("en");
const SUFFIX = Date.now() % 100000;
const NAME = `Lobby Test Hotel ${SUFFIX}`;
const RENAMED = `Lobby Test Inn ${SUFFIX}`;
const SEED_HOTEL = "00000000-0000-4000-8000-000000000101";

/** 운영자 폼은 하이드레이션 뒤에만 입력한다(그 전에 누르면 브라우저 기본 제출이 된다) */
async function formsReady(page: Page) {
  for (const form of await page.locator("form[data-testid]").all()) await expect(form).toHaveAttribute("data-hydrated", "true");
}

/** 처음 온 손님처럼 로비 QR 주소로 들어가 피드 머리를 읽는다 */
async function scanAsGuest(browser: Browser, lobbyUrl: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await skipIntro(page);
  await page.goto(new URL(lobbyUrl).pathname + new URL(lobbyUrl).search);
  expect(new URL(page.url()).search).toBe("");
  const header = page.getByTestId("feed-context");
  const text = (await header.count()) > 0 ? await header.textContent() : null;
  await context.close();
  return text;
}

async function lobbyCode(): Promise<string> {
  const { data } = await adminClient().from("hotels").select("qr_code").eq("id", hotelId).single().throwOnError();
  return data!.qr_code;
}

test.beforeAll(async () => {
  [operator, member] = await Promise.all([createTestUser(), createTestUser()]);
  await Promise.all([operator, member].map((u) => markOnboarded(u.id)));
  await grantOperator(operator.id);
});

test.afterAll(async () => {
  if (hotelId) {
    await adminClient().from("users").update({ current_hotel_id: null }).eq("current_hotel_id", hotelId);
    await adminClient().from("hotels").delete().eq("id", hotelId);
  }
  for (const u of [operator, member]) if (u) await deleteTestUser(u.id);
});

test("members get 403 on the hotel pages and the QR download", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, member);
  expect((await page.goto("/admin/hotels"))?.status()).toBe(403);
  expect((await page.goto(`/admin/hotels/${SEED_HOTEL}`))?.status()).toBe(403);
  expect((await page.goto(`/admin/hotels/${SEED_HOTEL}/qr`))?.status()).toBe(403);
  const download = await context.request.get(`/api/admin/hotels/${SEED_HOTEL}/qr`);
  expect(download.status()).toBe(403);
  expect(download.headers()["cache-control"]).toBe("private, no-store");
  expect(await download.text()).toBe("");
});

test("an operator adds a hotel and its lobby link opens the feed near it", async ({ page, context, baseURL, browser }) => {
  await hideDevOverlay(page);
  await signInOperatorContext(context, baseURL!, operator);
  await page.goto("/admin/hotels");
  await expect(page.getByRole("navigation", { name: t("admin.nav.label") }).getByRole("link", { name: t("admin.nav.hotels") })).toHaveAttribute(
    "aria-current",
    "page",
  );
  // 시드 숙소는 장소 4곳까지 도보 시간이 있다
  await expect(page.locator(`[data-hotel-id="${SEED_HOTEL}"] td`).nth(2)).toHaveText("4");
  await expectAccessible(page, "admin hotels", "en");

  await page.getByRole("link", { name: t("admin.hotels.add") }).click();
  await expect(page).toHaveURL(/\/admin\/hotels\/new$/);
  await formsReady(page);
  const form = page.getByTestId("hotel-form");
  // 필수 칸이 비면 서버에 보내지 않고 알린다
  await form.getByRole("button", { name: t("admin.hotels.form.submitCreate") }).click();
  await expect(form.getByRole("alert")).toHaveText(t("admin.hotels.form.invalid"));

  await form.getByLabel(t("admin.hotels.form.name")).fill(NAME);
  await form.getByLabel(t("admin.hotels.form.area")).selectOption("hongdae");
  await form.getByLabel(t("admin.hotels.form.address")).fill("Seoul Mapo-gu (e2e)");
  await form.getByLabel(t("admin.hotels.form.latitude")).fill("37.5560");
  await form.getByLabel(t("admin.hotels.form.longitude")).fill("126.9230");
  await expectAccessible(page, "admin new hotel", "en");
  await form.getByRole("button", { name: t("admin.hotels.form.submitCreate") }).click();

  await expect(page).toHaveURL(/\/admin\/hotels\/[0-9a-f-]{36}$/);
  hotelId = page.url().split("/").pop()!;
  await expect(page.getByRole("heading", { level: 1, name: NAME })).toBeVisible();
  const section = page.getByTestId("hotel-qr-section");
  await expect(section.getByTestId("venue-qr")).toBeVisible();
  await expect(page.getByTestId("hotel-walk-times")).toHaveText(t("admin.hotels.walkTimes", { count: 0 }));
  await expectAccessible(page, "admin hotel detail", "en");

  const code = await lobbyCode();
  expect(code).toMatch(/^h-[A-Za-z0-9_-]{16}$/);
  const lobbyUrl = `${baseURL}/?h=${code}`;
  await expect(section.getByTestId("hotel-lobby-url")).toHaveText(lobbyUrl);

  const { data: hotel } = await adminClient()
    .from("hotels")
    .select("name, area_code, address, active")
    .eq("id", hotelId)
    .single()
    .throwOnError();
  expect(hotel).toEqual({ name: NAME, area_code: "hongdae", address: "Seoul Mapo-gu (e2e)", active: true });
  const { data: audit } = await adminClient()
    .from("admin_audit_log")
    .select("action, target_type, target_id, result, detail")
    .eq("operator_id", operator.id)
    .eq("action", "hotel.create")
    .throwOnError();
  expect(audit).toEqual([{ action: "hotel.create", target_type: "hotel", target_id: hotelId, result: "ok", detail: { active: true } }]);

  expect(await scanAsGuest(browser, lobbyUrl)).toBe(`Near ${NAME}, Hongdae / Yeonnam`);
});

test("renaming shows the new name to guests right away", async ({ page, context, baseURL, browser }) => {
  await hideDevOverlay(page);
  await signInOperatorContext(context, baseURL!, operator);
  await page.goto(`/admin/hotels/${hotelId}`);
  await formsReady(page);
  const form = page.getByTestId("hotel-form");
  await form.getByLabel(t("admin.hotels.form.name")).fill(RENAMED);
  await form.getByRole("button", { name: t("admin.hotels.form.submitUpdate") }).click();
  await expect(page.getByText(t("admin.hotels.form.saved"))).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: RENAMED })).toBeVisible();
  expect(await scanAsGuest(browser, `${baseURL}/?h=${await lobbyCode()}`)).toBe(`Near ${RENAMED}, Hongdae / Yeonnam`);
});

test("the lobby QR downloads as SVG and prints, and reissuing retires the old code", async ({ page, context, baseURL, browser }) => {
  await hideDevOverlay(page);
  await signInOperatorContext(context, baseURL!, operator);

  const download = await context.request.get(`/api/admin/hotels/${hotelId}/qr`);
  expect(download.status()).toBe(200);
  expect(download.headers()["content-type"]).toContain("image/svg+xml");
  expect(download.headers()["content-disposition"]).toContain("attachment");
  expect(download.headers()["cache-control"]).toBe("private, no-store");
  const svg = await download.text();
  expect(svg).toContain("<svg");
  expect(svg).toContain(RENAMED);
  expect((await context.request.get("/api/admin/hotels/not-a-uuid/qr")).status()).toBe(404);

  await page.goto(`/admin/hotels/${hotelId}/qr`);
  const card = page.getByTestId("hotel-qr-card");
  await expect(card.getByTestId("venue-qr")).toBeVisible();
  await expect(card).toContainText(translator("en")("admin.hotels.print.heading"));
  await expect(card).toContainText(translator("ko")("admin.hotels.print.heading"));
  await expectAccessible(page, "admin hotel QR print", "en");
  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("navigation", { name: t("admin.nav.label") })).toBeHidden();
  await expect(card).toBeVisible();
  await page.emulateMedia({ media: "screen" });

  const before = await lobbyCode();
  await page.goto(`/admin/hotels/${hotelId}`);
  await formsReady(page);
  const rotate = page.getByTestId("rotate-hotel-code-form");
  const submit = rotate.getByRole("button", { name: t("admin.hotels.qr.rotateSubmit") });
  await expect(submit).toBeDisabled();
  await rotate.getByLabel(t("admin.hotels.qr.rotateConfirm")).check();
  await submit.click();
  await expect(page.getByText(t("admin.hotels.qr.rotated"))).toBeVisible();
  const after = await lobbyCode();
  expect(after).not.toBe(before);
  await expect(page.getByTestId("hotel-lobby-url")).toHaveText(`${baseURL}/?h=${after}`);

  expect(await scanAsGuest(browser, `${baseURL}/?h=${before}`)).toBeNull();
  expect(await scanAsGuest(browser, `${baseURL}/?h=${after}`)).toBe(`Near ${RENAMED}, Hongdae / Yeonnam`);
  const { data: audit } = await adminClient()
    .from("admin_audit_log")
    .select("action, target_id, result")
    .eq("operator_id", operator.id)
    .eq("action", "hotel.rotate_code")
    .throwOnError();
  expect(audit).toEqual([{ action: "hotel.rotate_code", target_id: hotelId, result: "ok" }]);
});

test("hiding a hotel keeps it listed as hidden and its lobby code stops working", async ({ page, context, baseURL, browser }) => {
  await hideDevOverlay(page);
  await signInOperatorContext(context, baseURL!, operator);
  await page.goto(`/admin/hotels/${hotelId}`);
  await formsReady(page);
  const form = page.getByTestId("hotel-form");
  await form.getByLabel(t("admin.hotels.form.active")).uncheck();
  await form.getByRole("button", { name: t("admin.hotels.form.submitUpdate") }).click();
  await expect(page.getByText(t("admin.hotels.form.saved"))).toBeVisible();
  await expect(page.locator("h1 + [data-testid=venue-status]")).toHaveAttribute("data-active", "false");
  await expect(page.getByTestId("hotel-qr-section")).toContainText(t("admin.hotels.qr.inactive"));

  await page.goto("/admin/hotels");
  await expect(page.locator(`[data-hotel-id="${hotelId}"]`).getByTestId("venue-status")).toHaveAttribute("data-active", "false");

  expect(await scanAsGuest(browser, `${baseURL}/?h=${await lobbyCode()}`)).toBeNull();
  const { data: audit } = await adminClient()
    .from("admin_audit_log")
    .select("action, detail")
    .eq("operator_id", operator.id)
    .eq("action", "hotel.update")
    .order("id")
    .throwOnError();
  expect(audit).toEqual([
    { action: "hotel.update", detail: { active: true } },
    { action: "hotel.update", detail: { active: false } },
  ]);
});
