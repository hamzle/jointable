import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";

import { fakeCamera, setStaffPin, venuePayload } from "../support/check-in";
import { waitForHydration } from "../support/page";
import {
  adminClient,
  createSlotFixture,
  createTestUser,
  deleteSlotFixture,
  deleteTestUser,
  markOnboarded,
  participantRows,
  signInContext,
} from "../support/supabase";
import { hideDevOverlay, LOCALES, SCENARIO_TIMEOUT, translator, setLocaleCookie, type Locale } from "./support";

// JT-903 M4 만나기: 내 일정에서 체크인한다.
//  - venue_qr: 테이블 QR을 찍어 체크인하고, 기준 인원(4명)이 차면 혜택 카드가 열린다(발급).
//  - host_code: 호스트가 코드를 보여 주고 참가자가 입력해 체크인한다.
//  - 혜택 사용 처리(JT-407, D-14): 직원이 내 화면의 "Show to staff"에서 장소 PIN을 넣으면 사용 처리된다.
// 제휴, 혜택 기준 4명. 직원 PIN을 정했다 되돌리므로 언어(병렬 실행)마다 다른 장소를 쓴다
const QR_VENUES: Record<Locale, string> = {
  en: "00000000-0000-4000-8000-000000000204",
  ko: "00000000-0000-4000-8000-000000000206",
};
const CODE_VENUE = "00000000-0000-4000-8000-000000000301"; // 비제휴(curated)
const MIN = 60_000;
const STAFF_PIN = "736204";

type User = Awaited<ReturnType<typeof createTestUser>>;

async function openAs(browser: Browser, baseURL: string, locale: Locale, user: User): Promise<Page> {
  const context = await browser.newContext({ ...test.info().project.use, baseURL });
  await setLocaleCookie(context, baseURL, locale);
  await signInContext(context, baseURL, user);
  const page = await context.newPage();
  await hideDevOverlay(page);
  await page.addInitScript(() => window.localStorage.setItem("jt_intro_seen", "1"));
  return page;
}

// 조작 하나가 멈추면 시나리오 전체 시간 대신 그 자리에서 실패하게 한다
test.use({ actionTimeout: 10_000 });

for (const locale of LOCALES) {
  test(`M4 meet: QR check-in unlocks the benefit, code check-in with the host [${locale}]`, async ({
    browser,
    baseURL,
  }) => {
    test.setTimeout(SCENARIO_TIMEOUT);
    const t = translator(locale);
    const QR_VENUE = QR_VENUES[locale];
    const run = `${locale} ${Date.now()}`;
    const titles = { qr: `M4 QR ${run}`, code: `M4 code ${run}` };
    const users: User[] = [];
    for (let i = 0; i < 6; i++) users.push(await createTestUser());
    const [qrHost, early1, early2, me, codeHost, codeGuest] = users as [User, User, User, User, User, User];
    const slots: string[] = [];
    const pages: Page[] = [];
    const admin = adminClient();
    let restorePin: (() => Promise<void>) | null = null;
    try {
      restorePin = await setStaffPin(QR_VENUE, STAFF_PIN);
      for (const user of users) await markOnboarded(user.id);
      const start = new Date(Date.now() + 10 * MIN);
      // venue_qr: 확정된 4인 모임. 호스트와 두 명은 이미 체크인(3명)
      slots.push(
        await createSlotFixture({
          hostId: qrHost.id,
          guestIds: [early1.id, early2.id, me.id],
          max: 6,
          start,
          status: "confirmed",
          joinedCount: 4,
          venueId: QR_VENUE,
          title: titles.qr,
        }),
      );
      for (const user of [qrHost, early1, early2]) {
        await admin.rpc("perform_check_in", { p_user_id: user.id, p_slot_id: slots[0] }).throwOnError();
      }
      // host_code: 확정된 2인 모임(비제휴)
      slots.push(
        await createSlotFixture({
          hostId: codeHost.id,
          guestIds: [codeGuest.id],
          max: 6,
          start,
          status: "confirmed",
          joinedCount: 2,
          venueId: CODE_VENUE,
          venueSource: "curated",
          checkinMethod: "host_code",
          title: titles.code,
        }),
      );
      const { data: benefit } = await admin
        .from("venue_benefits")
        .select("benefit_text")
        .eq("venue_id", QR_VENUE)
        .single()
        .throwOnError();
      const benefitText = (benefit.benefit_text as Record<string, string>)[locale]!;

      // 1. QR 체크인: 내 일정 → 체크인 → 테이블 QR → 완료, 4명이 되어 혜택이 열린다
      const page = await openAs(browser, baseURL!, locale, me);
      pages.push(page);
      await fakeCamera(page, [await venuePayload(QR_VENUE)]);
      await page.goto("/my");
      await waitForHydration(page);
      const card = page.getByTestId("my-card").filter({ hasText: titles.qr });
      await card.getByRole("link", { name: t("my.checkIn") }).click();
      await expect(page.getByText(t("checkIn.done.title"))).toBeVisible();
      const main = page.getByRole("main");
      await expect(main.getByTestId("checked-in-count")).toHaveText(t("checkIn.done.count", { checked: 4, total: 4 }));
      const benefitCard = main.getByTestId("benefit-card");
      await expect(benefitCard).toHaveAttribute("data-state", "active");
      await expect(benefitCard).toContainText(benefitText);
      await expect(main.getByRole("button", { name: t("checkIn.benefit.show") })).toBeVisible();
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      expect(await participantRows(slots[0]!, me.id)).toEqual([{ status: "checked_in" }]);
      const { data: issued } = await admin
        .from("benefit_redemptions")
        .select("redeemed_at, participants!inner(slot_id)")
        .eq("participants.slot_id", slots[0]!)
        .throwOnError();
      expect(issued).toHaveLength(4);
      expect(issued.every((row) => row.redeemed_at === null)).toBe(true);

      //    직원 확인: Show to staff → 직원이 PIN 입력 → 사용 처리, 카드가 used로 바뀐다
      await main.getByRole("button", { name: t("checkIn.benefit.show") }).click();
      const staff = page.getByRole("dialog", { name: t("checkIn.benefit.staffTitle") });
      await expect(staff).toContainText(benefitText);
      const pinInput = staff.getByLabel(new RegExp(t("checkIn.benefit.pinLabel")));
      await pinInput.fill("000001");
      await staff.getByRole("button", { name: t("checkIn.benefit.confirm") }).click();
      await expect(staff.getByRole("alert")).toHaveText(t("checkIn.benefit.errors.WRONG_PIN"));
      await pinInput.fill(STAFF_PIN);
      await staff.getByRole("button", { name: t("checkIn.benefit.confirm") }).click();
      await expect(staff.getByTestId("staff-confirmed")).toHaveText(t("checkIn.benefit.confirmed"));
      await staff.getByRole("button", { name: t("checkIn.benefit.done") }).click();
      await expect(benefitCard).toHaveAttribute("data-state", "used");
      await expect(main.getByRole("button", { name: t("checkIn.benefit.show") })).toHaveCount(0);
      const { data: mine } = await admin
        .from("benefit_redemptions")
        .select("redeemed_at, participants!inner(slot_id, user_id)")
        .eq("participants.slot_id", slots[0]!)
        .eq("participants.user_id", me.id)
        .single()
        .throwOnError();
      expect(mine.redeemed_at).not.toBeNull();

      // 2. 코드 체크인: 호스트가 내 일정에서 코드를 띄운다(호스트도 체크인된다)
      const hostPage = await openAs(browser, baseURL!, locale, codeHost);
      pages.push(hostPage);
      await hostPage.goto("/my");
      await waitForHydration(hostPage);
      await hostPage
        .getByTestId("my-card")
        .filter({ hasText: titles.code })
        .getByRole("button", { name: t("my.hostCode.show") })
        .click();
      const shown = hostPage.getByTestId("host-code");
      await expect(shown).toHaveText(/^\d{6}$/);
      await expect(hostPage.getByTestId("host-code-checked-in")).toHaveText(t("my.hostCode.checkedIn"));
      const code = (await shown.textContent())!;

      //    참가자는 내 일정 → 체크인 → 코드 입력
      const guestPage = await openAs(browser, baseURL!, locale, codeGuest);
      pages.push(guestPage);
      await guestPage.goto("/my");
      await waitForHydration(guestPage);
      await guestPage
        .getByTestId("my-card")
        .filter({ hasText: titles.code })
        .getByRole("link", { name: t("my.checkIn") })
        .click();
      const input = guestPage.getByLabel(t("checkIn.code.label"));
      await expect(input).toBeFocused();
      await input.fill(code);
      await expect(guestPage.getByText(t("checkIn.done.title"))).toBeVisible();
      expect(await participantRows(slots[1]!, codeGuest.id)).toEqual([{ status: "checked_in" }]);
      expect(await participantRows(slots[1]!, codeHost.id)).toEqual([{ status: "checked_in" }]);
      const { data: codeSlot } = await admin.from("slots").select("checked_in_count").eq("id", slots[1]!).single().throwOnError();
      expect(codeSlot.checked_in_count).toBe(2);
    } finally {
      await restorePin?.();
      for (const p of pages) await p.context().close();
      for (const id of slots) await deleteSlotFixture(id);
      for (const user of users) await deleteTestUser(user.id);
    }
  });
}
