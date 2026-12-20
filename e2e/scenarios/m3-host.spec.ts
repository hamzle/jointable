import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import { waitForHydration } from "../support/page";
import {
  adminClient,
  createTestUser,
  deleteSlotFixture,
  deleteTestUser,
  markOnboarded,
  participantRows,
  signInContext,
} from "../support/supabase";
import { hideDevOverlay, LOCALES, localized, meterLabel, SCENARIO_TIMEOUT, translator, setLocaleCookie } from "./support";

// JT-903 M3 열기: 인증된 호스트가 제휴 장소에 테이블을 연다 → 다른 계정이 링크로 들어와 참여 → 확정.
// SNS 인증은 OAuth 제공자가 필요해 픽스처(verified_manual)로 둔다.
const VENUE = "00000000-0000-4000-8000-000000000205"; // 제휴 장소(동시 개설 2)

// 조작 하나가 멈추면 시나리오 전체 시간 대신 그 자리에서 실패하게 한다
test.use({ actionTimeout: 10_000 });

for (const locale of LOCALES) {
  test(`M3 host: create at a partner place, a guest joins, confirmed [${locale}]`, async ({
    browser,
    page,
    context,
    baseURL,
  }) => {
    test.setTimeout(SCENARIO_TIMEOUT);
    const t = translator(locale);
    const title = `M3 ${locale} ${Date.now()}`;
    const host = await createTestUser();
    const guest = await createTestUser();
    const admin = adminClient();
    let slotId: string | null = null;
    const guestContext = await browser.newContext({ ...test.info().project.use, baseURL });
    try {
      await markOnboarded(host.id);
      await markOnboarded(guest.id);
      await admin
        .from("social_links")
        .insert({ user_id: host.id, platform: "instagram", handle: `m3${host.id.slice(0, 8)}`, verification: "verified_manual" })
        .throwOnError();
      const [{ data: category }, { data: venue }] = await Promise.all([
        admin.from("activity_categories").select("label_en, label_ko").eq("code", "dining_meal").single().throwOnError(),
        admin.from("venues").select("name_en, name_ko").eq("id", VENUE).single().throwOnError(),
      ]);

      // 1. 개설 5단계
      await setLocaleCookie(context, baseURL!, locale);
      await hideDevOverlay(page);
      await signInContext(context, baseURL!, host);
      await page.goto("/slots/new");
      await waitForHydration(page);
      const next = page.getByRole("button", { name: t("createSlot.next"), exact: true });
      await page.getByRole("radio", { name: localized(category, "label", locale) }).check();
      await next.click();
      await page.getByRole("tab", { name: t("createSlot.tabs.partner") }).click();
      await page.getByTestId("venue-panel").getByRole("radio", { name: new RegExp(localized(venue, "name", locale)) }).check();
      await next.click();
      // 이틀 뒤 날짜에서 언어별로 다른 시각(같은 장소의 다른 테스트와 겹치지 않게)
      await page.getByTestId("start-days").locator("label").nth(2).click();
      const times = page.getByTestId("start-time").locator("option:not([disabled])");
      const value = await times.nth(locale === "en" ? 6 : 10).getAttribute("value");
      await page.getByTestId("start-time").selectOption(value!);
      await next.click();
      await page.getByRole("spinbutton", { name: t("createSlot.who.seatsMin") }).fill("2");
      await page.getByRole("spinbutton", { name: t("createSlot.who.seatsMax") }).fill("4");
      await page.getByRole("textbox", { name: t("createSlot.who.title") }).fill(title);
      await next.click();
      await expect(page.getByText(t("createSlot.step", { n: 5, total: 5 }))).toBeVisible();
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      await page.getByRole("button", { name: t("createSlot.review.submit") }).click();
      await expect(page.getByText(t("createSlot.review.created"))).toBeVisible();
      await expect(page).toHaveURL(/\/slots\/[0-9a-f-]{36}$/);
      slotId = page.url().split("/").pop()!;
      const hostMeter = page.getByRole("img", { name: meterLabel(t, 1, 4, 2) });
      await expect(hostMeter).toBeVisible();
      const { data: slot } = await admin
        .from("slots")
        .select("host_id, venue_id, venue_source, checkin_method, min_participants, max_participants, status")
        .eq("id", slotId)
        .single()
        .throwOnError();
      expect(slot).toMatchObject({
        host_id: host.id,
        venue_id: VENUE,
        venue_source: "partner",
        checkin_method: "venue_qr",
        min_participants: 2,
        max_participants: 4,
        status: "open",
      });

      // 2. 다른 계정이 공유 링크로 들어와 참여 → 확정
      const guestPage = await guestContext.newPage();
      await setLocaleCookie(guestContext, baseURL!, locale);
      await hideDevOverlay(guestPage);
      await guestPage.addInitScript(() => window.localStorage.setItem("jt_intro_seen", "1"));
      await signInContext(guestContext, baseURL!, guest);
      await guestPage.goto(`/slots/${slotId}`);
      await waitForHydration(guestPage);
      await expect(guestPage.getByRole("heading", { name: title, level: 1 })).toBeVisible();
      await guestPage.getByRole("button", { name: t("slotCard.action.join") }).click();
      const safety = guestPage.getByRole("dialog", { name: t("join.safety.title") });
      await safety.getByRole("button", { name: t("join.safety.confirm") }).click();
      await expect(guestPage.getByRole("status").filter({ hasText: t("join.joined") })).toBeVisible();
      await expect(guestPage.getByRole("img", { name: meterLabel(t, 2, 4, 2) })).toBeVisible();
      expect(await participantRows(slotId, guest.id)).toEqual([{ status: "joined" }]);

      // 3. 호스트 화면은 새로고침 없이 확정으로 바뀌고, 확정 알림이 생긴다
      await expect(page.getByRole("img", { name: meterLabel(t, 2, 4, 2) })).toBeVisible();
      const { data: after } = await admin.from("slots").select("status, joined_count").eq("id", slotId).single().throwOnError();
      expect(after).toEqual({ status: "confirmed", joined_count: 2 });
      const { data: alerts } = await admin
        .from("notifications")
        .select("user_id")
        .eq("type", "slot_confirmed")
        .eq("payload->>slot_id", slotId)
        .throwOnError();
      expect(alerts.map((a) => a.user_id).sort()).toEqual([host.id, guest.id].sort());
    } finally {
      await guestContext.close();
      if (slotId) await deleteSlotFixture(slotId);
      for (const user of [host, guest]) await deleteTestUser(user.id);
    }
  });
}
