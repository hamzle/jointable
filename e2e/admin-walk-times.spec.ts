import { expect, test, type Page } from "@playwright/test";

import { hideDevOverlay, translator } from "./scenarios/support";
import { expectAccessible } from "./support/a11y";
import { grantOperator, signInOperatorContext } from "./support/operator";
import { adminClient, createTestUser, deleteTestUser, markOnboarded, signInContext } from "./support/supabase";

// JT-808(D-7): 운영자가 숙소 상세에서 도보 시간 양식(CSV)을 내려받아 지도 앱으로 잰 분을 채워 올린다.
// 확인하면 오류 줄 또는 바뀌는 내용(추가·변경·삭제)이 보이고, 저장하면 그 숙소의 도보 시간이 파일 내용으로 바뀐다.
test.describe.configure({ mode: "serial" });
test.setTimeout(90_000);

type User = { id: string; email: string; password: string };
let operator: User;
let member: User;
let hotelId = "";
const venues: string[] = [];
const t = translator("en");
const SUFFIX = Date.now() % 100000;
const NAMES = [`Walk Alpha ${SUFFIX}`, `Walk "Bravo", Bar ${SUFFIX}`, `=Walk Charlie ${SUFFIX}`];

async function formsReady(page: Page) {
  for (const form of await page.locator("form[data-testid]").all()) await expect(form).toHaveAttribute("data-hydrated", "true");
}

async function upload(page: Page, csv: string) {
  await page.getByLabel(t("admin.hotels.walk.file")).setInputFiles({ name: "walk.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await page.getByRole("button", { name: t("admin.hotels.walk.check") }).click();
}

async function stored(): Promise<Record<string, number>> {
  const { data } = await adminClient().from("venue_walk_times").select("venue_id, walk_minutes").eq("hotel_id", hotelId).throwOnError();
  return Object.fromEntries(data!.map((row) => [row.venue_id, row.walk_minutes]));
}

test.beforeAll(async () => {
  [operator, member] = await Promise.all([createTestUser(), createTestUser()]);
  await Promise.all([operator, member].map((u) => markOnboarded(u.id)));
  await grantOperator(operator.id);
  const { data: hotel } = await adminClient()
    .from("hotels")
    .insert({ name: `Walk Test Hotel ${SUFFIX}`, area_code: "jongno_euljiro", address: "Seoul", latitude: 37.57, longitude: 126.99, qr_code: `h-walk-${SUFFIX}` })
    .select("id")
    .single()
    .throwOnError();
  hotelId = hotel!.id;
  for (const name of NAMES) {
    const { data } = await adminClient()
      .from("venues")
      .insert({
        venue_type: "restaurant",
        source: "partner",
        verification_status: "approved",
        name_ko: name,
        name_en: name,
        area_code: "jongno_euljiro",
        address: "Seoul",
        latitude: 37.57,
        longitude: 126.99,
      } as never)
      .select("id")
      .single()
      .throwOnError();
    venues.push(data!.id as string);
  }
  // 처음 값: Alpha 5분, Charlie 20분
  await adminClient()
    .from("venue_walk_times")
    .insert([
      { hotel_id: hotelId, venue_id: venues[0]!, walk_minutes: 5 },
      { hotel_id: hotelId, venue_id: venues[2]!, walk_minutes: 20 },
    ])
    .throwOnError();
});

test.afterAll(async () => {
  if (hotelId) await adminClient().from("hotels").delete().eq("id", hotelId);
  if (venues.length) await adminClient().from("venues").delete().in("id", venues);
  for (const u of [operator, member]) if (u) await deleteTestUser(u.id);
});

test("members can't download the sheet", async ({ context, baseURL }) => {
  await signInContext(context, baseURL!, member);
  const response = await context.request.get(`/api/admin/hotels/${hotelId}/walk-times`);
  expect(response.status()).toBe(403);
  expect(await response.text()).toBe("");
});

test("the sheet lists current times and nearby places, safe for spreadsheets", async ({ page, context, baseURL }) => {
  await hideDevOverlay(page);
  await signInOperatorContext(context, baseURL!, operator);
  await page.goto(`/admin/hotels/${hotelId}`);
  const section = page.getByTestId("walk-times-section");
  await expect(section.getByTestId("walk-times-table").locator("tbody tr")).toHaveCount(2);
  await expect(section.locator(`tr[data-venue-id="${venues[0]}"]`)).toContainText(t("admin.hotels.walk.minutes", { count: 5 }));

  const response = await context.request.get(`/api/admin/hotels/${hotelId}/walk-times`);
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("text/csv");
  expect(response.headers()["cache-control"]).toBe("private, no-store");
  const text = (await response.text()).replace(/^\uFEFF/, "");
  const lines = text.trim().split("\r\n");
  expect(lines[0]).toBe("hotel_id,venue_id,minutes,venue_name,area");
  expect(lines).toContain(`${hotelId},${venues[0]},5,${NAMES[0]},jongno_euljiro`);
  expect(lines).toContain(`${hotelId},${venues[1]},,"Walk ""Bravo"", Bar ${SUFFIX}",jongno_euljiro`);
  expect(lines).toContain(`${hotelId},${venues[2]},20,'${NAMES[2]},jongno_euljiro`);
  await expectAccessible(page, "admin hotel walk times", "en");
});

test("a file with bad rows shows each row and saves nothing", async ({ page, context, baseURL }) => {
  await hideDevOverlay(page);
  await signInOperatorContext(context, baseURL!, operator);
  await page.goto(`/admin/hotels/${hotelId}`);
  await formsReady(page);
  await upload(page, `hotel_id,venue_id,minutes\n${hotelId},${venues[0]},61\n${hotelId},00000000-0000-4000-8000-00000000dead,5\n`);
  const errors = page.getByTestId("walk-times-line-errors");
  await expect(errors).toContainText(t("admin.hotels.walk.lineErrorsTitle", { count: 2 }));
  await expect(errors).toContainText(
    t("admin.hotels.walk.lineError", { line: 2, reason: t("admin.hotels.walk.lineErrors.invalid_minutes", { min: 1, max: 60 }) }),
  );
  await expect(errors).toContainText(t("admin.hotels.walk.lineError", { line: 3, reason: t("admin.hotels.walk.lineErrors.unknown_venue") }));
  await upload(page, "venue,minutes\n");
  await expect(page.getByTestId("walk-times-file-error")).toHaveText(t("admin.hotels.walk.fileErrors.bad_header"));
  expect(await stored()).toEqual({ [venues[0]!]: 5, [venues[2]!]: 20 });
});

test("checking shows the changes, and saving replaces this hotel's walk times", async ({ page, context, baseURL }) => {
  await hideDevOverlay(page);
  await signInOperatorContext(context, baseURL!, operator);
  await page.goto(`/admin/hotels/${hotelId}`);
  await formsReady(page);
  // Alpha 5 → 7(변경), Bravo 새로 12, Charlie는 비움(삭제). 내려받은 양식 그대로 이름 열을 둔다
  await upload(
    page,
    `\uFEFFhotel_id,venue_id,minutes,venue_name,area\r\n${hotelId},${venues[0]},7,A,x\r\n${hotelId},${venues[1]},12,"B, b",x\r\n${hotelId},${venues[2]},,C,x\r\n`,
  );
  const preview = page.getByTestId("walk-times-preview");
  await expect(preview.getByTestId("walk-times-summary")).toHaveText(
    t("admin.hotels.walk.summary", { added: 1, updated: 1, removed: 1, unchanged: 0 }),
  );
  await expect(preview.getByTestId("walk-times-updated")).toContainText(
    t("admin.hotels.walk.changeUpdated", { name: NAMES[0], before: 5, after: 7 }),
  );
  await expect(preview.getByTestId("walk-times-removed")).toContainText(t("admin.hotels.walk.changeRemoved", { name: NAMES[2], before: 20 }));
  await expectAccessible(page, "admin hotel walk times preview", "en");
  await preview.getByRole("button", { name: t("admin.hotels.walk.save", { count: 2 }) }).click();

  await expect(page.getByTestId("walk-times-preview")).toHaveCount(0);
  const table = page.getByTestId("walk-times-table");
  await expect(table.locator("tbody tr")).toHaveCount(2);
  await expect(table.locator(`tr[data-venue-id="${venues[1]}"]`)).toContainText(t("admin.hotels.walk.minutes", { count: 12 }));
  await expect(page.getByTestId("hotel-walk-times")).toHaveText(t("admin.hotels.walkTimes", { count: 2 }));
  expect(await stored()).toEqual({ [venues[0]!]: 7, [venues[1]!]: 12 });

  const { data: audit } = await adminClient().from("admin_audit_log").select("action, target_type, detail").eq("target_id", hotelId).throwOnError();
  expect(audit).toEqual([{ action: "hotel.walk_times", target_type: "hotel", detail: { added: 1, updated: 1, removed: 1, total: 2 } }]);

  // 같은 파일을 다시 확인하면 바뀌는 것이 없다
  await upload(page, `hotel_id,venue_id,minutes\n${hotelId},${venues[0]},7\n${hotelId},${venues[1]},12\n`);
  await expect(page.getByTestId("walk-times-preview")).toContainText(t("admin.hotels.walk.nothing"));
});
