import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import { waitForHydration } from "../support/page";
import { adminClient, deleteTestUser, latestOtp } from "../support/supabase";
import { hideDevOverlay, LOCALES, SCENARIO_TIMEOUT, tapTab, translator, setLocaleCookie } from "./support";

// JT-903 M1 들어오기: 호텔 QR → 소개 → 로그인(이메일 코드) → 온보딩 → 내 일정.
// 첫 방문 사용자라 소개 시트를 건너뛰지 않는다.
const MONO = { code: "h-mono-hongdae", id: "00000000-0000-4000-8000-000000000101" };

// 조작 하나가 멈추면 시나리오 전체 시간 대신 그 자리에서 실패하게 한다
test.use({ actionTimeout: 10_000 });

for (const locale of LOCALES) {
  test(`M1 arrive: hotel QR, sign in and onboarding [${locale}]`, async ({ page, context, baseURL }) => {
    test.setTimeout(SCENARIO_TIMEOUT);
    const t = translator(locale);
    const email = `e2e-m1-${locale}-${Date.now()}@example.test`;
    let userId: string | null = null;
    await setLocaleCookie(context, baseURL!, locale);
    await hideDevOverlay(page);
    const admin = adminClient();
    const { data: hotel } = await admin
      .from("hotels")
      .select("name, areas(label_en, label_ko)")
      .eq("id", MONO.id)
      .single()
      .throwOnError();
    const area = (hotel.areas as unknown as { label_en: string; label_ko: string })[`label_${locale}`];

    try {
      // 1. 로비 QR → 소개 시트(첫 방문) → 숙소 근처 피드
      await page.goto(`/?h=${MONO.code}`);
      const intro = page.getByRole("dialog", { name: t("feed.intro.title") });
      await expect(intro).toBeVisible();
      await expect(page.locator("html")).toHaveAttribute("lang", locale);
      await waitForHydration(page);
      await intro.getByRole("button", { name: t("feed.intro.browse") }).click();
      await expect(intro).toHaveCount(0);
      await expect(page.getByTestId("feed-context")).toHaveText(t("feed.context.near", { hotel: hotel.name, area }));
      expect(new URL(page.url()).search).toBe("");

      // 2. My 탭 → 로그인 시트 → 이메일 코드
      await tapTab(page, t, "my");
      const signIn = page.getByRole("dialog");
      await expect(page.getByRole("dialog", { name: t("signIn.title") })).toBeVisible();
      await signIn.getByRole("button", { name: t("signIn.email") }).click();
      await signIn.getByLabel(t("signIn.emailLabel")).fill(email);
      const sentAt = Date.now();
      await signIn.getByRole("button", { name: t("signIn.sendCode") }).click();
      await expect(page.getByRole("dialog", { name: t("signIn.codeTitle") })).toBeVisible();
      await signIn.getByLabel(t("signIn.codeLabel"), { exact: true }).fill(await latestOtp(email, sentAt));
      await signIn.getByRole("button", { name: t("signIn.verify") }).click();

      // 3. 온보딩(필수 정보 + 동의) → SNS는 나중에
      const sheet = page.getByRole("dialog", { name: t("signIn.onboardingTitle") });
      await expect(sheet).toBeVisible();
      const countryName = new Intl.DisplayNames([locale], { type: "region" }).of("GB")!;
      await sheet.getByRole("textbox", { name: t("onboarding.name") }).fill("Anna Lee");
      const country = sheet.getByRole("combobox", { name: t("onboarding.country") });
      await country.fill(countryName);
      // 목록 항목 이름은 "GB United Kingdom"처럼 국가 코드가 앞에 붙는다
      await sheet.getByRole("option", { name: new RegExp(`^GB `) }).click();
      await expect(sheet.getByTestId("country-selected")).toContainText("GB");
      await sheet.getByText(t("onboarding.ageGroups.30s"), { exact: true }).click();
      await sheet.getByText(t("onboarding.genders.female"), { exact: true }).click();
      await sheet.getByRole("button", { name: t("onboarding.languageNames.EN") }).click();
      await expect(sheet.getByText(t("onboarding.consentReason"))).toBeVisible();
      for (const key of ["adult", "terms", "privacy"]) {
        await sheet.getByRole("checkbox", { name: t(`onboarding.consents.${key}`) }).check();
      }
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      await sheet.getByRole("button", { name: t("onboarding.continue") }).click();

      const social = page.getByRole("dialog", { name: t("social.title") });
      await expect(social).toBeVisible();
      await social.getByRole("button", { name: t("social.skip") }).click();
      await expect(page.getByRole("dialog")).toHaveCount(0);

      // 4. 내 일정 화면, 프로필은 온보딩 완료이고 언어가 저장됐다
      await expect(page).toHaveURL(/\/my$/);
      await expect(page.getByRole("heading", { name: t("my.title"), level: 1 })).toBeVisible();
      const { data: me } = await admin
        .from("users")
        .select("id, display_name, is_onboarded, nationality, gender, languages, current_hotel_id, adult_confirmed_at, locale")
        .eq("email", email)
        .single()
        .throwOnError();
      userId = me.id;
      expect(me).toMatchObject({
        display_name: "Anna Lee",
        is_onboarded: true,
        nationality: "GB",
        gender: "female",
        languages: ["EN"],
        locale,
      });
      expect(me.adult_confirmed_at).not.toBeNull();

      // 5. 비로그인으로 들어온 숙소 컨텍스트(쿠키)는 로그인 뒤에도 피드에 남는다(02 7절 호텔 QR 진입)
      await tapTab(page, t, "tables");
      await expect(page.getByTestId("feed-context")).toHaveText(t("feed.context.near", { hotel: hotel.name, area }));
    } finally {
      if (userId) await deleteTestUser(userId);
    }
  });
}
