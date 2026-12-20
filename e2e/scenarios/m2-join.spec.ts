import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import { waitForHydration } from "../support/page";
import {
  createSlotFixture,
  createTestUser,
  deleteSlotFixture,
  deleteTestUser,
  markOnboarded,
  participantRows,
  signInContext,
} from "../support/supabase";
import {
  feedCard,
  hideDevOverlay,
  LOCALES,
  meterLabel,
  SCENARIO_TIMEOUT,
  translator,
  setLocaleCookie,
} from "./support";

// JT-903 M2 참여하기: 피드에서 참여 → 겹치는 모임으로 교체 → 상세에서 취소.
// 다른 브라우저(비로그인)의 피드 좌석이 새로고침 없이 따라 바뀌는지(Realtime)도 본다.
// 조작 하나가 멈추면 시나리오 전체 시간 대신 그 자리에서 실패하게 한다
test.use({ actionTimeout: 10_000 });

for (const locale of LOCALES) {
  test(`M2 join: join, swap and leave with live seats [${locale}]`, async ({ browser, page, context, baseURL }) => {
    test.setTimeout(SCENARIO_TIMEOUT);
    const t = translator(locale);
    const run = `${locale}-${Date.now()}`;
    const titles = { first: `M2 first ${run}`, second: `M2 second ${run}` };
    const guest = await createTestUser();
    const hosts = [await createTestUser(), await createTestUser()];
    const slots: string[] = [];
    const viewerContext = await browser.newContext({ ...test.info().project.use, baseURL });
    try {
      await markOnboarded(guest.id);
      for (const host of hosts) await markOnboarded(host.id);
      // 같은 시각(겹침)의 두 모임. min 4, max 6, 호스트만 있음
      const start = new Date(Date.now() + 30 * 3_600_000);
      start.setUTCMinutes(0, 0, 0);
      slots.push(await createSlotFixture({ hostId: hosts[0]!.id, max: 6, min: 4, start, title: titles.first, joinedCount: 1 }));
      slots.push(await createSlotFixture({ hostId: hosts[1]!.id, max: 6, min: 4, start, title: titles.second, joinedCount: 1 }));

      // 지켜보는 사람(비로그인, 다른 브라우저)
      const viewer = await viewerContext.newPage();
      await setLocaleCookie(viewerContext, baseURL!, locale);
      await viewer.addInitScript(() => window.localStorage.setItem("jt_intro_seen", "1"));
      await viewer.goto("/?date=week");
      const live = (title: string) => feedCard(viewer, title).getByRole("img");
      await expect(live(titles.first)).toHaveAttribute("aria-label", meterLabel(t, 1, 6, 4));

      // 1. 참여(첫 참여 안내 포함)
      await setLocaleCookie(context, baseURL!, locale);
      await hideDevOverlay(page);
      await page.addInitScript(() => window.localStorage.setItem("jt_intro_seen", "1"));
      await signInContext(context, baseURL!, guest);
      await page.goto("/?date=week");
      await waitForHydration(page);
      const first = feedCard(page, titles.first);
      await expect(first).toContainText(t("tableMeter.taken", { joined: 1, max: 6 }));
      await first.getByRole("button", { name: t("slotCard.action.join") }).click();
      const safety = page.getByRole("dialog", { name: t("join.safety.title") });
      await expect(safety).toBeVisible();
      expect((await new AxeBuilder({ page }).include('[role="dialog"]').analyze()).violations).toEqual([]);
      await safety.getByRole("button", { name: t("join.safety.confirm") }).click();
      await expect(page.getByRole("status").filter({ hasText: t("join.joined") })).toBeVisible();
      await expect(first.getByRole("button", { name: t("slotCard.action.joined") })).toHaveAttribute("aria-disabled", "true");
      expect(await participantRows(slots[0]!, guest.id)).toEqual([{ status: "joined" }]);
      await expect(live(titles.first)).toHaveAttribute("aria-label", meterLabel(t, 2, 6, 4));

      // 2. 같은 시각의 다른 모임으로 교체
      const second = feedCard(page, titles.second);
      await second.getByRole("button", { name: t("slotCard.action.swap") }).click();
      const swap = page.getByRole("dialog", { name: t("swap.title") });
      await expect(swap).toContainText(titles.first);
      await swap.getByRole("button", { name: t("swap.confirm") }).click();
      await expect(page.getByRole("status").filter({ hasText: t("join.swapped") })).toBeVisible();
      await expect(second.getByRole("button", { name: t("slotCard.action.joined") })).toHaveAttribute("aria-disabled", "true");
      expect(await participantRows(slots[0]!, guest.id)).toEqual([{ status: "cancelled" }]);
      expect(await participantRows(slots[1]!, guest.id)).toEqual([{ status: "joined" }]);
      await expect(live(titles.first)).toHaveAttribute("aria-label", meterLabel(t, 1, 6, 4));
      await expect(live(titles.second)).toHaveAttribute("aria-label", meterLabel(t, 2, 6, 4));

      // 3. 상세에서 나가기(마감 전이라 늦은 취소 아님)
      await second.getByRole("link", { name: titles.second, exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`/slots/${slots[1]}$`));
      await waitForHydration(page);
      await page.getByRole("button", { name: t("leave.button") }).click();
      const sheet = page.getByRole("dialog", { name: t("leave.title") });
      await expect(sheet.getByTestId("late-warning")).toHaveCount(0);
      await sheet.getByRole("button", { name: t("leave.confirm") }).click();
      await expect(page.getByRole("status").filter({ hasText: t("leave.left") })).toBeVisible();
      await expect(page.getByRole("button", { name: t("slotCard.action.join") })).toBeVisible();
      expect(await participantRows(slots[1]!, guest.id)).toEqual([{ status: "cancelled" }]);
      await expect(live(titles.second)).toHaveAttribute("aria-label", meterLabel(t, 1, 6, 4));
    } finally {
      await viewerContext.close();
      for (const id of slots) await deleteSlotFixture(id);
      for (const user of [guest, ...hosts]) await deleteTestUser(user.id);
    }
  });
}
