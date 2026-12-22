import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { waitForHydration } from "../support/page";
import { grantOperator } from "../support/operator";
import { adminClient, createTestUser, deleteTestUser, markOnboarded, signInContext } from "../support/supabase";
import { hideDevOverlay, LOCALES, localized, SCENARIO_TIMEOUT, tapTab, translator, setLocaleCookie } from "./support";

// JT-903 M6 비제휴 장소: 개설 화면에서 장소 요청 → 운영자 승인(서버 스크립트, 운영자 화면은 JT-801 이후) →
// 내 일정의 요청 카드에서 그 장소로 개설 → 호스트 코드 체크인 모임이 열리고 요청은 한 번 쓰였다.
const MANGWON = "00000000-0000-4000-8000-000000000301"; // 시드의 비제휴(curated) 장소
const HOUR = 3_600_000;

/** 요청 폼에서 target 이후의 첫 시각을 고른다(날짜 칩을 차례로 본다) */
async function pickRequestTime(page: Page, target: number): Promise<string> {
  // 라디오는 sr-only라 칩(label)을 누른다
  const days = page.getByTestId("request-days").locator("label");
  for (let i = 0; i < (await days.count()); i++) {
    await days.nth(i).click();
    const values = await page
      .getByTestId("request-time")
      .locator("option:not([disabled])")
      .evaluateAll((options) => options.map((o) => (o as HTMLOptionElement).value).filter(Boolean));
    const value = values.find((v) => Date.parse(v) >= target);
    if (value) {
      await page.getByTestId("request-time").selectOption(value);
      return value;
    }
  }
  throw new Error("no request time after the target");
}

// 조작 하나가 멈추면 시나리오 전체 시간 대신 그 자리에서 실패하게 한다
test.use({ actionTimeout: 10_000 });

for (const locale of LOCALES) {
  test(`M6 non-partner: request, approval and hosting there once [${locale}]`, async ({ page, context, baseURL }) => {
    test.setTimeout(SCENARIO_TIMEOUT);
    const t = translator(locale);
    const run = `${locale} ${Date.now()}`;
    const placeName = `M6 place ${run}`;
    const title = `M6 noodles ${run}`;
    const [host, operator] = [await createTestUser(), await createTestUser()];
    const admin = adminClient();
    try {
      for (const user of [host, operator]) await markOnboarded(user.id);
      // JT-805부터 처리 함수가 활성 운영자인지 확인한다
      await grantOperator(operator.id);
      await admin
        .from("social_links")
        .insert({ user_id: host.id, platform: "instagram", handle: `m6${host.id.slice(0, 8)}`, verification: "verified_manual" })
        .throwOnError();
      const [{ data: category }, { data: venue }] = await Promise.all([
        admin.from("activity_categories").select("label_en, label_ko").eq("code", "dining_meal").single().throwOnError(),
        admin.from("venues").select("name_en, name_ko").eq("id", MANGWON).single().throwOnError(),
      ]);
      const venueName = localized(venue, "name", locale);

      // 1. 개설 화면 → Request a place → 요청 보내기
      await setLocaleCookie(context, baseURL!, locale);
      await hideDevOverlay(page);
      await signInContext(context, baseURL!, host);
      await page.goto("/slots/new");
      await waitForHydration(page);
      await page.getByRole("radio", { name: localized(category, "label", locale) }).check();
      await page.getByRole("button", { name: t("createSlot.next"), exact: true }).click();
      await page.getByRole("tab", { name: t("createSlot.tabs.request") }).click();
      await page.getByRole("link", { name: t("createSlot.request.cta") }).click();
      await expect(page.getByRole("heading", { name: t("requestPlace.title"), level: 1 })).toBeVisible();
      await waitForHydration(page);
      await expect(page.getByTestId("request-time")).toBeVisible();
      await page.getByLabel(t("requestPlace.placeName")).fill(placeName);
      // 비제휴 장소는 같은 시각에 모임 하나만 열린다. 다른 테스트(망원 20~54시간 뒤)와 겹치지 않게 60시간 뒤 이후로
      const desired = await pickRequestTime(page, Date.now() + (locale === "en" ? 60 : 64) * HOUR);
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      await page.getByRole("button", { name: t("requestPlace.send") }).click();
      await expect(page.getByRole("heading", { name: t("requestPlace.sentTitle") })).toBeVisible();

      await page.getByRole("link", { name: t("requestPlace.seeRequests") }).click();
      await expect(page).toHaveURL(/\/my$/);
      const card = page.getByTestId("request-card").filter({ hasText: placeName });
      await expect(card).toContainText(t("placeRequests.status.new"));
      const { data: request } = await admin
        .from("venue_requests")
        .select("id, status, desired_start")
        .eq("user_id", host.id)
        .single()
        .throwOnError();
      expect(request.status).toBe("new");
      expect(Date.parse(request.desired_start)).toBe(Date.parse(desired));

      // 2. 운영자 승인(서버 스크립트): 희망 시각부터 4시간, 최대 6명, 망원 국수집
      const { data: resolved } = await admin.rpc("resolve_venue_request", {
        p_request_id: request.id,
        p_operator: operator.id,
        p_decision: "approve",
        p_venue_id: MANGWON,
        p_approved_start: desired,
        p_approved_end: new Date(Date.parse(desired) + 4 * HOUR).toISOString(),
        p_party_max: 6,
      });
      expect(resolved).toMatchObject({ ok: true });

      // 3. 내 일정의 요청 카드 → 이 장소로 개설(장소가 골라진 2단계부터)
      await tapTab(page, t, "tables");
      await tapTab(page, t, "my");
      await expect(card).toContainText(t("placeRequests.status.approved"));
      await expect(card).toContainText(venueName);
      await card.getByRole("link", { name: t("placeRequests.hostHere") }).click();
      await waitForHydration(page);
      await expect(page.getByText(t("createSlot.step", { n: 2, total: 5 }))).toBeVisible();
      await expect(page.getByRole("tab", { name: t("createSlot.tabs.confirmed") })).toHaveAttribute("aria-selected", "true");
      await expect(page.getByTestId("venue-panel").getByRole("radio", { name: new RegExp(venueName) })).toBeChecked();
      const next = page.getByRole("button", { name: t("createSlot.next"), exact: true });
      await next.click();
      const first = await page.getByTestId("start-time").locator("option:not([disabled])").first().getAttribute("value");
      expect(Date.parse(first!)).toBe(Date.parse(desired));
      await page.getByTestId("start-time").selectOption(first!);
      await next.click();
      await page.getByRole("textbox", { name: t("createSlot.who.title") }).fill(title);
      await next.click();
      await expect(page.getByTestId("review-host-code")).toHaveText(t("createSlot.review.hostCode"));
      await expect(page.getByTestId("review-approval")).toHaveText(t("createSlot.review.approvalOnce"));
      await page.getByRole("button", { name: t("createSlot.review.submit") }).click();
      await expect(page.getByText(t("createSlot.review.created"))).toBeVisible();
      await expect(page).toHaveURL(/\/slots\/[0-9a-f-]{36}$/);
      const slotId = page.url().split("/").pop()!;

      const [{ data: slot }, { data: used }] = await Promise.all([
        admin.from("slots").select("checkin_method, venue_source, approval_id, venue_id").eq("id", slotId).single().throwOnError(),
        admin.from("venue_requests").select("status, used_slot_id").eq("id", request.id).single().throwOnError(),
      ]);
      expect(slot).toEqual({ checkin_method: "host_code", venue_source: "curated", approval_id: request.id, venue_id: MANGWON });
      expect(used).toEqual({ status: "approved", used_slot_id: slotId });

      // 4. 요청 카드는 개설됨으로 바뀌고 다시 쓸 수 없다
      await tapTab(page, t, "my");
      await expect(card).toContainText(t("placeRequests.status.used"));
      await expect(card.getByRole("link", { name: t("placeRequests.hostHere") })).toHaveCount(0);
    } finally {
      await admin.from("slots").delete().eq("host_id", host.id);
      await admin.from("venue_requests").delete().eq("user_id", host.id);
      for (const user of [host, operator]) await deleteTestUser(user.id);
    }
  });
}
