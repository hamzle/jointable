import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

import { expectAccessible } from "./support/a11y";
import { skipIntro, waitForHydration } from "./support/page";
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
import { LEGAL_VERSION } from "../src/lib/legal/version";

// 약관·처리방침 화면, 바뀐 버전에 다시 동의(합류·개설 전)
test.describe.configure({ mode: "serial" });

const run = randomUUID().slice(0, 8);
type User = { id: string; email: string; password: string };
let host: User;
let guest: User;
let slotId: string;

async function setVersion(id: string, version: string | null) {
  await adminClient().from("users").update({ legal_version: version }).eq("id", id).throwOnError();
}
async function versionOf(id: string) {
  const { data } = await adminClient().from("users").select("legal_version").eq("id", id).single().throwOnError();
  return data.legal_version;
}

test.beforeAll(async () => {
  host = await createTestUser();
  guest = await createTestUser();
  await markOnboarded(host.id);
  await markOnboarded(guest.id);
  const start = new Date(Date.now() + 40 * 60 * 60 * 1000);
  start.setUTCMinutes(0, 0, 0);
  slotId = await createSlotFixture({ hostId: host.id, title: `Terms ${run}`, start, min: 4, max: 6, joinedCount: 1 });
});

test.afterAll(async () => {
  await deleteSlotFixture(slotId);
  for (const user of [host, guest]) await deleteTestUser(user.id);
});

test.beforeEach(async ({ page }) => skipIntro(page));

test("Terms and Privacy Policy are readable without signing in, marked as a draft", async ({ page }) => {
  await page.goto("/terms");
  await expect(page.getByRole("heading", { level: 1, name: "Terms of Use" })).toBeVisible();
  await expect(page.getByRole("note")).toContainText("Draft");
  await expect(page.getByText(`Version ${LEGAL_VERSION}`)).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Hosts" })).toBeVisible();
  await expectAccessible(page, "terms", "en", { focusStops: 4 });

  await page.goto("/privacy");
  await expect(page.getByRole("heading", { level: 1, name: "Privacy Policy" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Identity checks" })).toBeVisible();
  await expectAccessible(page, "privacy", "en", { focusStops: 4 });
});

test("an outdated user is asked to accept again before joining, then the join continues", async ({ page, context, baseURL }) => {
  await setVersion(guest.id, "old");
  await signInContext(context, baseURL!, guest);
  await page.goto(`/slots/${slotId}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await waitForHydration(page);
  await page.getByRole("button", { name: "Join this table" }).click();
  await page.getByRole("dialog", { name: "Before your first table" }).getByRole("button", { name: "Got it, join this table" }).click();

  const sheet = page.getByRole("dialog", { name: "We updated our Terms" });
  await expect(sheet).toBeVisible();
  expect(await participantRows(slotId, guest.id)).toEqual([]);
  await sheet.getByRole("button", { name: "Read the Terms" }).click();
  await expect(sheet.getByRole("region", { name: "Terms of Use text" })).toContainText("Hosts are not guides");
  await expectAccessible(page, "consent sheet", "en");

  await sheet.getByRole("checkbox", { name: "I accept the Terms" }).check();
  await sheet.getByRole("checkbox", { name: "I accept the Privacy Policy" }).check();
  await sheet.getByRole("button", { name: "Accept and continue" }).click();

  await expect(page.getByRole("status").filter({ hasText: "Joined this table" })).toBeVisible();
  expect(await participantRows(slotId, guest.id)).toEqual([{ status: "joined" }]);
  expect(await versionOf(guest.id)).toBe(LEGAL_VERSION);
});

test("hosting shows the consent state first, and the review step reminds hosts of their role", async ({ page, context, baseURL }) => {
  await setVersion(host.id, null);
  await signInContext(context, baseURL!, host);
  await page.goto("/slots/new");
  await waitForHydration(page);
  await expect(page.getByText("Accept the updated Terms to host")).toBeVisible();
  await page.getByRole("button", { name: "Review the Terms" }).click();
  const sheet = page.getByRole("dialog", { name: "We updated our Terms" });
  await sheet.getByRole("checkbox", { name: "I accept the Terms" }).check();
  await sheet.getByRole("checkbox", { name: "I accept the Privacy Policy" }).check();
  await sheet.getByRole("button", { name: "Accept and continue" }).click();
  await expect(page.getByText("Accept the updated Terms to host")).toBeHidden();
  expect(await versionOf(host.id)).toBe(LEGAL_VERSION);
});
