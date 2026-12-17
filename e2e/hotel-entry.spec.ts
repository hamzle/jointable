import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { skipIntro } from "./support/page";
import { adminClient, createTestUser, deleteTestUser, signInContext } from "./support/supabase";

// JT-101 인수 조건: 호텔 QR 진입, 잘못된 코드, 로그인 사용자의 current_hotel_id, 소개 시트 1회.
// 시드(supabase/seed.sql)의 호텔 코드를 쓴다.
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const MONO = { code: "h-mono-hongdae", id: "00000000-0000-4000-8000-000000000101" };
const LANTERN = { code: "h-euljiro-lantern", id: "00000000-0000-4000-8000-000000000103" };

test.describe("with intro dismissed", () => {
  test.beforeEach(async ({ page }) => skipIntro(page));

  test("seed hotel code shows the hotel context and cleans the url", async ({ page }) => {
    await page.goto(`/?h=${MONO.code}&utm_source=lobby`);
    await expect(page.getByTestId("feed-context")).toHaveText("Near Hotel Mono Hongdae, Hongdae / Yeonnam");
    const url = new URL(page.url());
    expect(url.pathname).toBe("/");
    expect(url.searchParams.has("h")).toBe(false);
    expect(url.searchParams.get("utm_source")).toBe("lobby");
    // 머리의 지역 선택기는 숨는다(피드의 지역 스위치는 JT-204에서 따로 보인다)
    await expect(page.getByRole("heading", { name: "Pick an area to see tables nearby" })).toHaveCount(0);

    // 쿼리 없이 다시 들어와도 컨텍스트가 남는다
    await page.goto("/");
    await expect(page.getByTestId("feed-context")).toHaveText("Near Hotel Mono Hongdae, Hongdae / Yeonnam");
    const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(violations.map((v) => v.id)).toEqual([]);
  });

  test("unknown code opens the feed without context and shows the area picker", async ({ page }) => {
    // 먼저 유효한 컨텍스트를 만든 뒤, 잘못된 코드로 들어오면 컨텍스트가 지워진다
    await page.goto(`/?h=${MONO.code}`);
    await expect(page.getByTestId("feed-context")).toBeVisible();

    const response = await page.goto("/?h=does-not-exist");
    expect(response?.status()).toBe(200);
    expect(new URL(page.url()).search).toBe("");
    await expect(page.getByTestId("feed-context")).toHaveCount(0);
    const picker = page.getByRole("group", { name: "Area" });
    await expect(picker.getByRole("button")).toHaveCount(2);

    // 형식이 틀린 코드도 같다
    await page.goto("/?h=%3Cscript%3E");
    await expect(page.getByRole("group", { name: "Area" })).toBeVisible();
  });

  test("picking an area keeps it selected after reload", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Jongno / Euljiro" }).click();
    await expect(page.getByRole("button", { name: "Jongno / Euljiro" })).toHaveAttribute("aria-pressed", "true");
    await page.reload();
    await expect(page.getByRole("button", { name: "Jongno / Euljiro" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: "Hongdae / Yeonnam" })).toHaveAttribute("aria-pressed", "false");
  });

  test("signed-in user scanning another hotel updates current_hotel_id", async ({ page, context, baseURL }) => {
    const user = await createTestUser();
    try {
      await signInContext(context, baseURL!, user);
      const admin = adminClient();
      await admin.from("users").update({ current_hotel_id: MONO.id }).eq("id", user.id).throwOnError();

      await page.goto(`/?h=${LANTERN.code}`);
      await expect(page.getByTestId("feed-context")).toHaveText("Near Euljiro Lantern Inn, Jongno / Euljiro");
      const { data } = await admin.from("users").select("current_hotel_id").eq("id", user.id).single().throwOnError();
      expect(data.current_hotel_id).toBe(LANTERN.id);

      // 쿠키가 없는 새 기기에서도 로그인 사용자의 숙소로 보인다
      await context.clearCookies({ name: "jt_ctx" });
      await page.goto("/");
      await expect(page.getByTestId("feed-context")).toHaveText("Near Euljiro Lantern Inn, Jongno / Euljiro");
    } finally {
      await deleteTestUser(user.id);
    }
  });
});

test("intro sheet shows on the first visit only", async ({ page }) => {
  await page.goto("/");
  const sheet = page.getByRole("dialog", { name: "Welcome to JoinTable" });
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText("Join a table with locals and fellow travelers.");
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(violations.map((v) => v.id)).toEqual([]);

  await sheet.getByRole("button", { name: "Browse tables" }).click();
  await expect(sheet).toHaveCount(0);

  await page.reload();
  await expect(page.getByTestId("feed-context").or(page.getByRole("group", { name: "Area" }))).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // QR로 다시 들어와도 뜨지 않는다
  await page.goto(`/?h=${MONO.code}`);
  await expect(page.getByTestId("feed-context")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("intro sheet closed with Escape stays closed", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("dialog", { name: "Welcome to JoinTable" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("group", { name: "Area" })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
