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
} from "./support/supabase";

// JT-602: 신고 시트(참가자 행, ⋯ 메뉴) → reports insert(본인 reporter_id, 상태 new)
test.describe.configure({ mode: "serial" });

type User = { id: string; email: string; password: string };
let host: User;
let guest: User;
let slot: string;

async function reportsBy(userId: string) {
  const { data } = await adminClient()
    .from("reports")
    .select("reporter_id, target_user_id, slot_id, reason, detail, status")
    .eq("reporter_id", userId)
    .order("created_at")
    .throwOnError();
  return data;
}

test.beforeAll(async () => {
  [host, guest] = await Promise.all([createTestUser(), createTestUser()]);
  for (const user of [host, guest]) await markOnboarded(user.id);
  await adminClient().from("users").update({ display_name: "Mina Park" }).eq("id", host.id).throwOnError();
  await adminClient().from("users").update({ display_name: "Leo Kim" }).eq("id", guest.id).throwOnError();
  slot = await createSlotFixture({
    hostId: host.id,
    guestIds: [guest.id],
    max: 6,
    hoursFromNow: 98,
    venueId: "00000000-0000-4000-8000-000000000202",
    title: "E2E report table",
  });
});

test.afterAll(async () => {
  if (slot) await deleteSlotFixture(slot);
  for (const user of [host, guest]) if (user) await deleteTestUser(user.id);
});

test.beforeEach(async ({ page }) => {
  await skipIntro(page);
});

test("reporting a person from their row sends a new report", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, guest);
  await page.goto(`/slots/${slot}`);
  await waitForHydration(page);
  const detail = page.getByTestId("slot-detail");
  // 내 행에는 신고 버튼이 없다
  await expect(detail.getByRole("button", { name: "Report Leo" })).toHaveCount(0);
  await detail.getByRole("button", { name: "Report Mina" }).click();

  const sheet = page.getByRole("dialog", { name: "Report Mina" });
  const send = sheet.getByRole("button", { name: "Send report" });
  await expect(send).toHaveAttribute("aria-disabled", "true");
  expect((await new AxeBuilder({ page }).include('[role="dialog"]').analyze()).violations).toEqual([]);

  await sheet.getByRole("radio", { name: "Social media misuse" }).check();
  await sheet.getByLabel("Tell us more (optional)").fill("Kept sending messages after the table");
  await send.click();
  await expect(sheet.getByRole("status")).toHaveText("Thanks. We'll review this.");

  expect(await reportsBy(guest.id)).toEqual([
    {
      reporter_id: guest.id,
      target_user_id: host.id,
      slot_id: slot,
      reason: "sns_misuse",
      detail: "Kept sending messages after the table",
      status: "new",
    },
  ]);
  await sheet.getByRole("button", { name: "Done" }).click();
  await expect(sheet).toHaveCount(0);
});

test("reporting the table from the menu has no target person", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, host);
  await page.goto(`/slots/${slot}`);
  await waitForHydration(page);
  await page.getByRole("button", { name: "More options" }).click();
  await page.getByRole("menuitem", { name: "Report" }).click();

  const sheet = page.getByRole("dialog", { name: "Report this table" });
  await sheet.getByRole("radio", { name: "Spam" }).check();
  await sheet.getByRole("button", { name: "Send report" }).click();
  await expect(sheet.getByRole("status")).toHaveText("Thanks. We'll review this.");
  expect(await reportsBy(host.id)).toEqual([
    { reporter_id: host.id, target_user_id: null, slot_id: slot, reason: "spam", detail: null, status: "new" },
  ]);
});

test("signed out: no report buttons on participant rows", async ({ page }) => {
  await page.goto(`/slots/${slot}`);
  await expect(page.getByTestId("slot-detail")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Report / })).toHaveCount(0);
});
