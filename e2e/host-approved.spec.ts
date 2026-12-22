import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { skipIntro, waitForHydration } from "./support/page";
import { adminClient, createTestUser, deleteTestUser, markOnboarded, signInContext } from "./support/supabase";

// JT-703: My 요청 카드의 "Host a table here"로 승인 요청 장소에서 개설한다(실제 create_slot)
test.describe.configure({ mode: "serial" });

type User = { id: string; email: string; password: string };
let host: User;

const HOUR = 3_600_000;
const MANGWON = "00000000-0000-4000-8000-000000000301"; // 시드의 비제휴(curated) 장소, 상시 허용 없음
const STEP = 30 * 60_000;

/** 지금부터 hours 뒤의 30분 경계부터 span시간짜리 승인 요청 */
async function approve(placeName: string, hours: number, span = 4, partyMax = 6) {
  const start = Math.ceil((Date.now() + hours * HOUR) / STEP) * STEP;
  const { data } = await adminClient()
    .from("venue_requests")
    .insert({
      user_id: host.id,
      category_code: "dining_meal",
      place_name: placeName,
      desired_start: new Date(start).toISOString(),
      party_size: 4,
      status: "approved",
      approved_venue_id: MANGWON,
      approved_start: new Date(start).toISOString(),
      approved_end: new Date(start + span * HOUR).toISOString(),
      approved_party_max: partyMax,
      resolved_at: new Date().toISOString(),
    })
    .select("id")
    .single()
    .throwOnError();
  return { id: data.id as string, start };
}

test.beforeAll(async () => {
  host = await createTestUser();
  await markOnboarded(host.id);
  await adminClient()
    .from("social_links")
    .insert({ user_id: host.id, platform: "instagram", handle: `a${host.id.slice(0, 8)}`, verification: "verified_manual" })
    .throwOnError();
});

test.afterAll(async () => {
  if (!host) return;
  await adminClient().from("venue_requests").delete().eq("user_id", host.id);
  await adminClient().from("slots").delete().eq("host_id", host.id);
  await deleteTestUser(host.id);
});

test.beforeEach(async ({ page, context, baseURL }) => {
  await skipIntro(page);
  await signInContext(context, baseURL!, host);
});

// 테스트가 끝나면 만든 요청과 모임을 지운다. 비제휴 장소는 같은 시각에 모임 하나만 열 수 있어(VENUE_BUSY)
// 남겨 두면 다음 테스트(반복 실행 포함)가 같은 시각에 열지 못한다
test.afterEach(async () => {
  await adminClient().from("venue_requests").delete().eq("user_id", host.id).throwOnError();
  await adminClient().from("slots").delete().eq("host_id", host.id).throwOnError();
});

/** 2단계(장소가 골라진 상태)에서 5단계까지 */
async function toReview(page: Page, title: string) {
  await expect(page.getByText("Step 2 of 5")).toBeVisible();
  await expect(page.getByRole("tab", { name: "Confirmed places" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("venue-panel").getByRole("radio", { name: /Mangwon Noodle House/ })).toBeChecked();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByTestId("approved-window")).toContainText("up to 6 people");
  const first = await page.getByTestId("start-time").locator("option:not([disabled])").first().getAttribute("value");
  await page.getByTestId("start-time").selectOption(first!);
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("textbox", { name: "Title" }).fill(title);
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByText("Step 5 of 5")).toBeVisible();
  return first!;
}

test("hosting from an approved request uses it once, with host-code check-in", async ({ page }) => {
  // 비제휴 장소는 같은 시각에 모임 하나만 열린다. 동시에 도는 worker(--repeat-each 회차 포함)끼리 겹치지 않게 시각을 나눈다
  const { id } = await approve("Mangwon Noodle House", 20 + 3 * test.info().parallelIndex);
  const title = `E2E noodles ${Date.now()}`;

  await page.goto("/my");
  await waitForHydration(page);
  const card = page.getByTestId("request-card").filter({ hasText: "Mangwon Noodle House" });
  await card.getByRole("link", { name: "Host a table here" }).click();
  await waitForHydration(page);
  const start = await toReview(page, title);

  // 비제휴 규칙: 3시간 전 자동 취소, 호스트 코드 체크인, 1회용 승인
  await expect(page.getByTestId("review-auto-cancel")).toHaveText(
    "If fewer than 4 people join by 3 hours before the start, this table is cancelled automatically.",
  );
  await expect(page.getByTestId("review-host-code")).toContainText("check in with a code you show them");
  // 호스트 역할 안내와 약관 링크
  await expect(page.getByTestId("review-host-note")).toContainText("not a guide or a business");
  await expect(page.getByTestId("review-host-note").getByRole("link", { name: "Read the Terms" })).toHaveAttribute("href", "/terms");
  await expect(page.getByTestId("review-approval")).toHaveText(
    "This uses your approved place request. It works for one table.",
  );
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  await page.getByRole("button", { name: "Host this table" }).click();
  await expect(page).toHaveURL(/\/slots\/[0-9a-f-]{36}$/);

  const { data: slot } = await adminClient()
    .from("slots")
    .select("id, start_time, checkin_method, venue_source, approval_id, venue_id, confirm_deadline")
    .eq("host_id", host.id)
    .eq("title", title)
    .single()
    .throwOnError();
  expect(slot).toMatchObject({ checkin_method: "host_code", venue_source: "curated", approval_id: id, venue_id: MANGWON });
  expect(Date.parse(slot.start_time)).toBe(Date.parse(start));
  expect(Date.parse(slot.start_time) - Date.parse(slot.confirm_deadline)).toBe(3 * HOUR);
  const { data: request } = await adminClient().from("venue_requests").select("used_slot_id").eq("id", id).single().throwOnError();
  expect(request.used_slot_id).toBe(slot.id);

  // My 카드가 "Table created"로 바뀌고, 같은 요청으로는 다시 열 수 없다(불변식 11)
  await page.goto("/my");
  await waitForHydration(page);
  await expect(card.getByText("Table created")).toBeVisible();
  await expect(card.getByRole("link", { name: "See your table" })).toHaveAttribute("href", `/slots/${slot.id}`);
  await expect(card.getByRole("link", { name: "Host a table here" })).toHaveCount(0);

  await page.goto(`/slots/new?request=${id}`);
  await waitForHydration(page);
  await expect(page.getByText("Step 1 of 5")).toBeVisible();
  await expect(page.getByTestId("request-unavailable")).toBeVisible();
  await page.getByRole("radio", { name: "Korean Meal" }).check();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("tab", { name: "Confirmed places" }).click();
  await expect(page.getByTestId("venue-panel").getByRole("radio", { name: /Mangwon Noodle House/ })).toHaveCount(0);
});

test("a value outside the approval shows APPROVAL_OUT_OF_RANGE with the range", async ({ page }) => {
  const { id, start } = await approve("Mangwon Noodle House", 50);
  await page.goto(`/slots/new?request=${id}`);
  await waitForHydration(page);
  await toReview(page, `E2E range ${Date.now()}`);

  // 확인 화면을 보는 사이 운영자가 승인 시간대를 6시간 뒤로 옮겼다: 고른 시각이 서버에서 범위를 벗어난다
  await adminClient()
    .from("venue_requests")
    .update({
      approved_start: new Date(start + 6 * HOUR).toISOString(),
      approved_end: new Date(start + 10 * HOUR).toISOString(),
    })
    .eq("id", id)
    .throwOnError();
  await page.getByRole("button", { name: "Host this table" }).click();

  await expect(page.getByText("Step 3 of 5")).toBeVisible();
  const error = page.getByTestId("start-error");
  await expect(error).toContainText("This place was confirmed for");
  await expect(error).toContainText("up to 6 people. Adjust your table to fit.");
  const { count } = await adminClient()
    .from("slots")
    .select("id", { count: "exact", head: true })
    .eq("host_id", host.id)
    .like("title", "E2E range%");
  expect(count).toBe(0);
});
