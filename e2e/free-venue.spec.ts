import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import { skipIntro, waitForHydration } from "./support/page";
import { adminClient, createTestUser, deleteTestUser, markOnboarded, signInContext } from "./support/supabase";

// JT-313 장소 직접 입력(D-21d): 개인 호스트가 목록에 없는 곳으로 열고, 주소는 로그인 사용자에게만 구글 지도 검색 링크로 보인다
test.describe.configure({ mode: "serial" });

type User = { id: string; email: string; password: string };
let host: User;
let viewer: User;
let slotUrl = "";
const run = Date.now().toString(36);
const placeName = `E2E Kitchen ${run}`;
const address = `Seoul Mapo-gu Wausan-ro ${run}`;

test.beforeAll(async () => {
  [host, viewer] = await Promise.all([createTestUser(), createTestUser()]);
  await Promise.all([markOnboarded(host.id), markOnboarded(viewer.id)]);
  // 개인 호스트는 SNS 주소만 있으면 된다(D-21, 인증 전)
  await adminClient()
    .from("social_links")
    .insert({ user_id: host.id, platform: "instagram", handle: `f${host.id.slice(0, 8)}`, verification: "unverified" })
    .throwOnError();
});

test.afterAll(async () => {
  if (host) await adminClient().from("slots").delete().eq("host_id", host.id);
  for (const user of [host, viewer]) if (user) await deleteTestUser(user.id);
});

test.beforeEach(async ({ page }) => {
  await skipIntro(page);
});

test("a host opens a table at a place they enter, with a host code and no approval", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, host);
  await page.goto("/slots/new");
  await waitForHydration(page);
  await page.getByRole("radio", { name: "Korean Meal" }).check();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByTestId("venue-tabs").getByRole("tab", { name: "Your own place" }).click();

  // 비어 있으면 넘어가지 않고 입력에 문구가 붙는다
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByText("Enter the place name.")).toBeVisible();
  const axe = await new AxeBuilder({ page }).include('[data-testid="free-place"]').analyze();
  expect(axe.violations).toEqual([]);

  await page.getByRole("textbox", { name: "Place name" }).fill(placeName);
  await page.getByRole("combobox", { name: "Area" }).selectOption("hongdae");
  await page.getByRole("textbox", { name: "Address" }).fill(address);
  await page.getByRole("button", { name: "Next", exact: true }).click();
  const first = await page.getByTestId("start-time").locator("option:not([disabled])").first().getAttribute("value");
  await page.getByTestId("start-time").selectOption(first!);
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("textbox", { name: "Title" }).fill(`Own place ${run}`);
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByTestId("review-summary")).toContainText(address);
  await expect(page.getByTestId("review-host-code")).toBeVisible();
  await page.getByRole("button", { name: "Host this table" }).click();
  await expect(page).toHaveURL(/\/slots\/[0-9a-f-]{36}$/);
  slotUrl = new URL(page.url()).pathname;

  const { data } = await adminClient()
    .from("slots")
    .select("checkin_method, venue_source, approval_id, venues(name_ko, address, source, owner_user_id)")
    .eq("host_id", host.id)
    .throwOnError();
  expect(data).toEqual([
    {
      checkin_method: "host_code",
      venue_source: "user_added",
      approval_id: null,
      venues: { name_ko: placeName, address: "", source: "user_added", owner_user_id: host.id },
    },
  ]);
});

test("signed-in people see the address with a Google Maps link and the not-partner note", async ({ page, context, baseURL }) => {
  expect(slotUrl).not.toBe("");
  await signInContext(context, baseURL!, viewer);
  await page.goto(slotUrl);
  await waitForHydration(page);
  await expect(page.getByText(`Hongdae / Yeonnam, ${address}`)).toBeVisible();
  await expect(page.getByTestId("place-map-link")).toHaveAttribute(
    "href",
    `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`,
  );
  await expect(page.getByTestId("place-map-link")).toHaveAttribute("target", "_blank");
  await expect(page.getByTestId("free-place-note")).toContainText("isn't a JoinTable partner place");
  await expect(page.locator('[data-slot="venue-badge"][data-source="user_added"]').first()).toBeVisible();
});

test("signed out: name and area, but no address", async ({ page }) => {
  expect(slotUrl).not.toBe("");
  await page.goto(slotUrl);
  await waitForHydration(page);
  await expect(page.getByText(placeName).first()).toBeVisible();
  await expect(page.getByTestId("free-place-note")).toContainText("Sign in to see the address.");
  await expect(page.getByText(address)).toHaveCount(0);
  await expect(page.getByTestId("place-map-link")).toHaveCount(0);
});

test("the place does not show up in the place lists, not even its host's", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, host);
  await page.goto("/slots/new");
  await waitForHydration(page);
  await page.getByRole("radio", { name: "Korean Meal" }).check();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByTestId("venue-panel")).toBeVisible();
  for (const tab of ["Partner places", "Confirmed places"]) {
    await page.getByTestId("venue-tabs").getByRole("tab", { name: tab }).click();
    await expect(page.getByTestId("venue-panel")).toBeVisible();
    await expect(page.getByText(placeName)).toHaveCount(0);
  }
});
