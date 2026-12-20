import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { skipIntro, waitForHydration } from "./support/page";
import {
  adminClient,
  createSlotFixture,
  createTestUser,
  deleteSlotFixture,
  deleteTestUser,
  markOnboarded,
  signInContext,
} from "./support/supabase";

// JT-702: My 상단의 장소 요청 카드. 상태별 표시·행동(04 S4b 표)과 취소
test.describe.configure({ mode: "serial" });

type User = { id: string; email: string; password: string };
let host: User;
let slotId: string;

const HOUR = 3_600_000;
const MANGWON = "00000000-0000-4000-8000-000000000301"; // 시드의 비제휴(curated) 장소
const at = (hours: number) => new Date(Date.now() + hours * HOUR).toISOString();

async function insertRequest(placeName: string, extra: Record<string, unknown>) {
  const { data } = await adminClient()
    .from("venue_requests")
    .insert({ user_id: host.id, category_code: "dining_meal", place_name: placeName, desired_start: at(40), party_size: 4, ...extra })
    .select("id")
    .single()
    .throwOnError();
  return data.id as string;
}

const status = async (id: string) =>
  (await adminClient().from("venue_requests").select("status").eq("id", id).single().throwOnError()).data.status;

const card = (page: Page, place: string) =>
  page.getByTestId("request-card").filter({ has: page.getByText(place, { exact: true }) });

test.beforeAll(async () => {
  host = await createTestUser();
  await markOnboarded(host.id);
  slotId = await createSlotFixture({ hostId: host.id, max: 6, venueId: MANGWON, venueSource: "curated", hoursFromNow: 50, title: "Noodle night" });
});

test.afterAll(async () => {
  await adminClient().from("venue_requests").delete().eq("user_id", host.id);
  if (slotId) await deleteSlotFixture(slotId);
  if (host) await deleteTestUser(host.id);
});

test.beforeEach(async ({ page, context, baseURL }) => {
  await adminClient().from("venue_requests").delete().eq("user_id", host.id);
  await skipIntro(page);
  await signInContext(context, baseURL!, host);
});

test("each request state shows its text and actions", async ({ page }) => {
  const approvedId = await insertRequest("Approved Place", {
    status: "approved",
    approved_venue_id: MANGWON,
    approved_start: at(30),
    approved_end: at(34),
    approved_party_max: 6,
    resolved_at: at(0),
  });
  await insertRequest("Waiting Place", { status: "new" });
  await insertRequest("Checking Place", { status: "contacting" });
  await insertRequest("Used Place", {
    status: "approved",
    approved_venue_id: MANGWON,
    approved_start: at(48),
    approved_end: at(54),
    approved_party_max: 6,
    used_slot_id: slotId,
  });
  await insertRequest("Rejected Place", { status: "rejected", reject_reason: "closed" });
  await insertRequest("Expired Place", { status: "expired" });
  await insertRequest("Cancelled Place", { status: "cancelled", cancelled_at: at(0) });
  // 처리 후 14일이 지난 요청은 보이지 않는다
  const old = await insertRequest("Old Place", { status: "rejected", reject_reason: "other" });
  await adminClient().from("venue_requests").update({ updated_at: at(-15 * 24) }).eq("id", old).throwOnError();

  await page.goto("/my");
  await waitForHydration(page);
  const section = page.getByTestId("place-requests");
  await expect(section.getByRole("heading", { name: "Place requests" })).toBeVisible();
  await expect(section.getByTestId("request-card")).toHaveCount(7);
  await expect(card(page, "Old Place")).toHaveCount(0);

  const approved = card(page, "Approved Place");
  await expect(approved.getByText("Approved", { exact: true })).toBeVisible();
  await expect(approved.getByTestId("request-approved")).toContainText("Mangwon Noodle House");
  await expect(approved.getByTestId("request-approved")).toContainText("up to 6 people");
  await expect(approved.getByTestId("request-approved")).toContainText(/Host before .*left\)/);
  await expect(approved.getByRole("link", { name: "Host a table here" })).toHaveAttribute(
    "href",
    `/slots/new?request=${approvedId}`,
  );
  await expect(approved.getByRole("button", { name: "Cancel request for Approved Place" })).toBeVisible();

  await expect(card(page, "Waiting Place").getByText("Waiting for review")).toBeVisible();
  await expect(card(page, "Checking Place").getByText("Checking with the venue")).toBeVisible();
  const used = card(page, "Used Place");
  await expect(used.getByText("Table created")).toBeVisible();
  await expect(used.getByRole("link", { name: "See your table" })).toHaveAttribute("href", `/slots/${slotId}`);
  await expect(used.getByRole("button", { name: /Cancel request/ })).toHaveCount(0);
  const rejected = card(page, "Rejected Place");
  await expect(rejected.getByText("The place is closed at that time.")).toBeVisible();
  await expect(rejected.getByRole("link", { name: "Browse partner places" })).toHaveAttribute("href", "/slots/new");
  await expect(card(page, "Expired Place").getByText("Expired", { exact: true })).toBeVisible();
  await expect(card(page, "Cancelled Place").getByText("Cancelled", { exact: true })).toBeVisible();

  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test("cancelling a waiting request", async ({ page }) => {
  const id = await insertRequest("Waiting Place", { status: "new" });
  await page.goto("/my");
  await waitForHydration(page);
  await card(page, "Waiting Place").getByRole("button", { name: /Cancel request/ }).click();
  const sheet = page.getByRole("dialog", { name: "Cancel this request?" });
  await expect(sheet).toContainText("We'll stop checking with the restaurant.");
  await sheet.getByRole("button", { name: "Cancel request" }).click();
  await expect(page.getByText("Your request is cancelled.")).toBeVisible();
  await expect(card(page, "Waiting Place").getByText("Cancelled", { exact: true })).toBeVisible();
  expect(await status(id)).toBe("cancelled");
});

test("a request used in the meantime can't be cancelled", async ({ page }) => {
  const id = await insertRequest("Approved Place", {
    status: "approved",
    approved_venue_id: MANGWON,
    approved_start: at(30),
    approved_end: at(34),
    approved_party_max: 6,
  });
  await page.goto("/my");
  await waitForHydration(page);
  await card(page, "Approved Place").getByRole("button", { name: /Cancel request/ }).click();
  const sheet = page.getByRole("dialog", { name: "Cancel this request?" });
  await expect(sheet).toContainText("We'll let the restaurant know.");
  // 시트를 연 사이에 같은 요청으로 모임을 만들었다
  await adminClient().from("venue_requests").update({ used_slot_id: slotId }).eq("id", id).throwOnError();
  await sheet.getByRole("button", { name: "Cancel request" }).click();
  await expect(page.getByText("This request can't be cancelled anymore.")).toBeVisible();
  await expect(card(page, "Approved Place").getByText("Table created")).toBeVisible();
  expect(await status(id)).toBe("approved");
});

test("without requests the section is hidden", async ({ page }) => {
  await page.goto("/my");
  await expect(page.getByRole("heading", { name: "Upcoming" })).toBeVisible();
  await expect(page.getByTestId("place-requests")).toHaveCount(0);
});
