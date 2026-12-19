import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import { skipIntro, waitForHydration } from "./support/page";
import {
  adminClient,
  createSlotFixture,
  createTestUser,
  deleteSlotFixture,
  deleteTestUser,
  markOnboarded,
  signInContext,
  userClient,
} from "./support/supabase";

// JT-604: 지난 모임의 "Rate people" → 별점·태그 → submit_review. 받은 사람은 매너 점수로만 안다
test.describe.configure({ mode: "serial" });

type User = { id: string; email: string; password: string };
let host: User;
let guest: User;
let other: User;
let late: User;
let slot: string;

const mannerOf = async (id: string) =>
  Number((await adminClient().from("users").select("manner_score").eq("id", id).single().throwOnError()).data.manner_score);

test.beforeAll(async () => {
  [host, guest, other, late] = await Promise.all([createTestUser(), createTestUser(), createTestUser(), createTestUser()]);
  for (const user of [host, guest, other, late]) await markOnboarded(user.id);
  const names: [User, string][] = [[host, "Mina Park"], [guest, "Leo Kim"], [other, "Sora Lee"], [late, "Noah Choi"]];
  for (const [user, name] of names) {
    await adminClient().from("users").update({ display_name: name }).eq("id", user.id).throwOnError();
  }
  // 3시간 전 시작(1시간 반 전 종료), 완료. Noah는 노쇼
  slot = await createSlotFixture({
    hostId: host.id,
    guestIds: [guest.id, other.id, late.id],
    max: 6,
    start: new Date(Date.now() - 3 * 60 * 60 * 1000),
    title: "E2E rated dinner",
  });
  await adminClient().from("slots").update({ status: "completed" }).eq("id", slot).throwOnError();
  await adminClient().from("participants").update({ status: "checked_in" }).eq("slot_id", slot).neq("user_id", late.id).throwOnError();
  await adminClient().from("participants").update({ status: "no_show" }).eq("slot_id", slot).eq("user_id", late.id).throwOnError();
});

test.afterAll(async () => {
  if (slot) await deleteSlotFixture(slot);
  for (const user of [host, guest, other, late]) if (user) await deleteTestUser(user.id);
});

test.beforeEach(async ({ page }) => {
  await skipIntro(page);
});

test("rating the host and skipping a guest", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, guest);
  const before = await mannerOf(host.id);
  await page.goto("/my");
  await waitForHydration(page);
  await page.getByRole("button", { name: "Rate people from E2E rated dinner" }).click();

  const sheet = page.getByRole("dialog", { name: "How was your table?" });
  await expect(sheet.getByTestId("review-target")).toHaveText([/^MinaHost/, /^Sora/]);
  await expect(sheet.getByText("Noah")).toHaveCount(0);
  await expect(sheet.getByRole("button", { name: "Send ratings" })).toHaveAttribute("aria-disabled", "true");

  const minaStars = sheet.getByRole("group", { name: "Rating for Mina" });
  await minaStars.locator("label").nth(4).click();
  await expect(minaStars.getByRole("radio", { name: "5 stars" })).toBeChecked();
  await sheet.getByRole("button", { name: "Friendly" }).click();
  await sheet.getByRole("button", { name: "On time" }).click();
  expect((await new AxeBuilder({ page }).include('[role="dialog"]').analyze()).violations).toEqual([]);
  await sheet.getByRole("button", { name: "Send ratings" }).click();
  await expect(sheet.getByRole("status")).toHaveText("Thanks. Your rating was sent.");

  const { data } = await adminClient().from("reviews").select("reviewee_id, rating, tags").eq("reviewer_id", guest.id).throwOnError();
  expect(data).toEqual([{ reviewee_id: host.id, rating: 5, tags: ["friendly", "on_time"] }]);
  expect(await mannerOf(host.id)).toBeCloseTo(before + 0.2, 5);

  // 건너뛴 Sora는 남아 있다
  await sheet.getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: "Rate people from E2E rated dinner" }).click();
  await expect(page.getByRole("dialog", { name: "How was your table?" }).getByTestId("review-target")).toHaveText([/^Sora/]);
});

test("the person rated can't read who rated them", async () => {
  const db = await userClient(host);
  const { data } = await db.from("reviews").select("id");
  expect(data).toEqual([]);
});

test("a no-show has nothing to rate", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, late);
  await page.goto("/my");
  await expect(page.getByTestId("my-past-item").filter({ hasText: "E2E rated dinner" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Rate people/ })).toHaveCount(0);
});
