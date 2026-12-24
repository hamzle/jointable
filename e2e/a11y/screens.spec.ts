import { expect, test, type Page } from "@playwright/test";

import { expectAccessible } from "../support/a11y";
import { skipIntro, waitForHydration } from "../support/page";
import {
  adminClient,
  createSlotFixture,
  createTestUser,
  deleteSlotFixture,
  deleteTestUser,
  markOnboarded,
  signInContext,
} from "../support/supabase";
import { hideDevOverlay, LOCALES, setLocaleCookie, translator } from "../scenarios/support";

// JT-904 주요 화면 접근성 자동 점검(05 8절, 04 6절). 화면마다 en·ko로
// axe(WCAG 2.2 AA), <html lang>, 터치 영역 44px, 줄인 움직임, 200% 글꼴 확대에서 가로 스크롤 없음,
// 키보드 Tab 포커스 링을 확인한다. 수동 점검 항목은 docs/07-accessibility.md.

const HOUR = 3_600_000;

test.use({ actionTimeout: 10_000 });

async function open(page: Page, path: string, ready: (page: Page) => Promise<void>) {
  await page.goto(path);
  await waitForHydration(page);
  await ready(page);
}

for (const locale of LOCALES) {
  test.describe(`screens [${locale}]`, () => {
    const t = translator(locale);
    const offset = locale === "en" ? 300 : 340; // 다른 스펙과 겹치지 않는 시각
    // fullyParallel이라 beforeAll이 worker마다 돈다. 다른 worker가 만든 같은 제목의 모임과 섞이지 않게(getByText는 부분 일치)
    // worker마다 다른 꼬리표를 붙인다. 이 값은 파일을 불러올 때 worker마다 한 번 정해진다
    const tag = Math.random().toString(36).slice(2, 7);
    const openTitle = `A11y open ${locale} ${tag}`;
    const confirmedTitle = `A11y confirmed ${locale} ${tag}`;
    const placeName = `A11y place ${locale} ${tag}`;
    let host: Awaited<ReturnType<typeof createTestUser>>;
    let me: Awaited<ReturnType<typeof createTestUser>>;
    let fresh: Awaited<ReturnType<typeof createTestUser>>;
    let blocked: Awaited<ReturnType<typeof createTestUser>>;
    const slots: string[] = [];

    test.beforeAll(async () => {
      [host, me, fresh] = [await createTestUser(), await createTestUser(), await createTestUser()];
      for (const user of [host, me]) await markOnboarded(user.id);
      const admin = adminClient();
      await admin.from("users").update({ display_name: "Hana Lee" }).eq("id", host.id).throwOnError();
      await admin
        .from("social_links")
        .insert({ user_id: me.id, platform: "instagram", handle: `a11y${me.id.slice(0, 8)}`, verification: "verified_manual" })
        .throwOnError();
      // 내가 게스트인 확정 모임, 아무도 없는 열린 모임(피드 카드 상태 두 가지)
      slots.push(
        await createSlotFixture({
          hostId: host.id,
          guestIds: [me.id],
          max: 6,
          min: 2,
          status: "confirmed",
          joinedCount: 2,
          hoursFromNow: offset,
          title: confirmedTitle,
        }),
      );
      slots.push(
        await createSlotFixture({
          hostId: host.id,
          max: 6,
          min: 4,
          joinedCount: 1,
          hoursFromNow: offset + 4,
          title: openTitle,
        }),
      );
      await admin
        .from("notifications")
        .insert({ user_id: me.id, type: "slot_confirmed", payload: { slot_id: slots[0] } })
        .throwOnError();
      await admin
        .from("venue_requests")
        .insert({
          user_id: me.id,
          category_code: "dining_meal",
          place_name: placeName,
          desired_start: new Date(Date.now() + 60 * HOUR).toISOString(),
          party_size: 4,
          status: "new",
        })
        .throwOnError();
      blocked = await createTestUser();
      await markOnboarded(blocked.id);
      await admin.from("users").update({ display_name: "Blocked Person" }).eq("id", blocked.id).throwOnError();
      await admin.from("blocks").insert({ blocker_id: me.id, blocked_id: blocked.id }).throwOnError();
    });

    test.afterAll(async () => {
      for (const id of slots) await deleteSlotFixture(id);
      const admin = adminClient();
      if (me) await admin.from("venue_requests").delete().eq("user_id", me.id);
      for (const user of [host, me, fresh, blocked]) if (user) await deleteTestUser(user.id);
    });

    test.beforeEach(async ({ page, context, baseURL }) => {
      await setLocaleCookie(context, baseURL!, locale);
      await hideDevOverlay(page);
    });

    test("signed out: intro, feed, detail and sign-in", async ({ page }) => {
      test.setTimeout(90_000);
      await page.goto("/");
      const intro = page.getByRole("dialog", { name: t("feed.intro.title") });
      await expect(intro).toBeVisible();
      await expectAccessible(page, "intro sheet", locale, { focusStops: 3 });
      await intro.getByRole("button", { name: t("feed.intro.browse") }).click();
      await expect(intro).toBeHidden();
      await waitForHydration(page);
      await expect(page.getByText(openTitle)).toBeVisible();
      await expectAccessible(page, "feed (signed out)", locale);

      await open(page, `/slots/${slots[1]}`, async (p) => {
        await expect(p.getByRole("heading", { name: openTitle })).toBeVisible();
      });
      await expectAccessible(page, "detail (signed out)", locale);

      for (const path of ["/my", "/notifications", "/me", "/slots/new"]) {
        await page.goto(path);
        await waitForHydration(page);
        await expectAccessible(page, `${path} (signed out)`, locale);
      }

      await page.getByRole("navigation", { name: t("tabs.label") }).getByRole("link", { name: t("tabs.my") }).click();
      const signIn = page.getByRole("dialog");
      await expect(signIn).toBeVisible();
      await expectAccessible(page, "sign-in sheet", locale, { focusStops: 4 });
    });

    test("onboarding sheet", async ({ page, context, baseURL }) => {
      await skipIntro(page);
      await signInContext(context, baseURL!, fresh);
      // 온보딩 전 개설 진입 → "Finish your profile"로 온보딩 시트
      await open(page, "/slots/new", async () => undefined);
      await expectAccessible(page, "create (before onboarding)", locale);
      await page.getByRole("button", { name: t("createSlot.finishProfile") }).click();
      const sheet = page.getByRole("dialog");
      await expect(sheet).toBeVisible();
      await expectAccessible(page, "onboarding sheet", locale, { focusStops: 6 });
    });

    test("signed in: tabs, detail, create and request", async ({ page, context, baseURL }) => {
      test.setTimeout(120_000);
      await skipIntro(page);
      await signInContext(context, baseURL!, me);

      const screens: [string, string, (p: Page) => Promise<void>][] = [
        ["feed", "/", async (p) => void (await expect(p.getByText(openTitle)).toBeVisible())],
        [
          "detail (joined)",
          `/slots/${slots[0]}`,
          async (p) => void (await expect(p.getByRole("heading", { name: confirmedTitle })).toBeVisible()),
        ],
        [
          "detail (not joined)",
          `/slots/${slots[1]}`,
          async (p) => void (await expect(p.getByRole("heading", { name: openTitle })).toBeVisible()),
        ],
        ["my", "/my", async (p) => void (await expect(p.getByText(placeName)).toBeVisible())],
        [
          "notifications",
          "/notifications",
          async (p) => void (await expect(p.getByText(confirmedTitle)).toBeVisible()),
        ],
        ["me", "/me", async (p) => void (await expect(p.getByRole("heading", { level: 1 })).toBeVisible())],
        ["trust", "/me/trust", async (p) => void (await expect(p.getByRole("heading", { level: 1 })).toBeVisible())],
        ["blocks", "/me/blocks", async (p) => void (await expect(p.getByRole("main").getByRole("listitem")).toHaveCount(1))],
        ["create step 1", "/slots/new", async (p) => void (await expect(p.getByRole("radio").first()).toBeVisible())],
        ["place request", "/slots/request?category=dining_meal", async (p) => void (await expect(p.getByTestId("request-days")).toBeVisible())],
        ["check-in", `/slots/${slots[0]}/check-in`, async (p) => void (await expect(p.getByRole("heading", { level: 1 })).toBeVisible())],
      ];
      for (const [name, path, ready] of screens) {
        await open(page, path, ready);
        await expectAccessible(page, name, locale);
      }
    });

    test("sheets: join safety and report", async ({ page, context, baseURL }) => {
      // 피드와 두 시트를 열고 시트마다 axe·초점 순서 검사를 한다. 전체 실행 초반(개발 서버 첫 컴파일)에 30초를 넘긴 적이 있다
      test.setTimeout(90_000);
      await skipIntro(page);
      // 안전 안내는 첫 합류 때만 보이므로 아직 모임이 없는 사용자로 연다
      const joiner = await createTestUser();
      try {
        await markOnboarded(joiner.id);
        await signInContext(context, baseURL!, joiner);
        await open(page, "/", async (p) => void (await expect(p.getByText(openTitle)).toBeVisible()));
        const card = page.getByRole("article").filter({ hasText: openTitle });
        await card.getByRole("button", { name: t("slotCard.action.join") }).click();
        await expect(page.getByRole("dialog", { name: t("join.safety.title") })).toBeVisible();
        await expectAccessible(page, "join safety sheet", locale, { focusStops: 4 });
        await page.keyboard.press("Escape");
      } finally {
        await deleteTestUser(joiner.id);
      }

      await context.clearCookies();
      await setLocaleCookie(context, baseURL!, locale);
      await signInContext(context, baseURL!, me);
      await open(page, `/slots/${slots[0]}`, async (p) => void (await expect(p.getByTestId("slot-detail")).toBeVisible()));
      await page.getByTestId("slot-detail").getByRole("button", { name: t("report.rowAction", { name: "Hana" }) }).click();
      await expect(page.getByRole("dialog", { name: t("report.titlePerson", { name: "Hana" }) })).toBeVisible();
      await expectAccessible(page, "report sheet", locale, { focusStops: 6 });
    });

    test("create wizard steps 2 to 5", async ({ page, context, baseURL }) => {
      test.setTimeout(90_000);
      await skipIntro(page);
      await signInContext(context, baseURL!, me);
      await open(page, "/slots/new", async (p) => void (await expect(p.getByRole("radio").first()).toBeVisible()));
      const next = page.getByRole("button", { name: t("createSlot.next"), exact: true });
      const step = (n: number) => expect(page.getByText(t("createSlot.step", { n, total: 5 }))).toBeVisible();
      await page.getByRole("radio").first().check();
      await next.click();
      await step(2);
      await expectAccessible(page, "create step 2", locale);
      await page.getByTestId("venue-panel").getByRole("radio").first().check();
      await next.click();
      await step(3);
      await expectAccessible(page, "create step 3", locale);
      await page.getByTestId("start-days").locator("label").last().click();
      const value = await page.getByTestId("start-time").locator("option:not([disabled])").last().getAttribute("value");
      await page.getByTestId("start-time").selectOption(value!);
      await next.click();
      await step(4);
      await expectAccessible(page, "create step 4", locale);
      await page.getByRole("textbox", { name: t("createSlot.who.title") }).fill(`A11y draft ${locale}`);
      await next.click();
      await step(5);
      await expectAccessible(page, "create step 5", locale);
    });
  });
}
