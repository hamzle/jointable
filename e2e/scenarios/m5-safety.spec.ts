import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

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
  userClient,
} from "../support/supabase";
import { hideDevOverlay, LOCALES, SCENARIO_TIMEOUT, tapTab, translator, setLocaleCookie } from "./support";

// JT-903 M5 안전: 확정 알림이 실시간으로 오고 알림 센터에서 모임으로 간다 →
// 같은 모임의 사람을 신고하고 차단 → 그 사람의 다른 모임에는 합류할 수 없다(사유 비노출) →
// Me의 차단 목록에서 확인하고 해제한다.
const VENUE = "00000000-0000-4000-8000-000000000201";

// 조작 하나가 멈추면 시나리오 전체 시간 대신 그 자리에서 실패하게 한다
test.use({ actionTimeout: 10_000 });

for (const locale of LOCALES) {
  test(`M5 safety: live alert, report, block and unblock [${locale}]`, async ({ page, context, baseURL }) => {
    test.setTimeout(SCENARIO_TIMEOUT);
    const t = translator(locale);
    const run = `${locale} ${Date.now()}`;
    const titles = { shared: `M5 shared ${run}`, other: `M5 other ${run}` };
    const [me, mina, third] = [await createTestUser(), await createTestUser(), await createTestUser()];
    const slots: string[] = [];
    const admin = adminClient();
    const offset = locale === "en" ? 0 : 10;
    try {
      for (const user of [me, mina, third]) await markOnboarded(user.id);
      await admin.from("users").update({ display_name: "Mina Park" }).eq("id", mina.id).throwOnError();
      // Mina가 호스트인 두 모임. 첫 모임에는 내가 있고 min 3이라 한 명 더 오면 확정된다
      slots.push(
        await createSlotFixture({
          hostId: mina.id,
          guestIds: [me.id],
          max: 6,
          min: 3,
          joinedCount: 2,
          hoursFromNow: 120 + offset,
          venueId: VENUE,
          title: titles.shared,
        }),
      );
      slots.push(
        await createSlotFixture({ hostId: mina.id, max: 6, joinedCount: 1, hoursFromNow: 126 + offset, venueId: VENUE, title: titles.other }),
      );

      await setLocaleCookie(context, baseURL!, locale);
      await hideDevOverlay(page);
      await page.addInitScript(() => window.localStorage.setItem("jt_intro_seen", "1"));
      await signInContext(context, baseURL!, me);
      await page.goto("/my");
      await waitForHydration(page);
      await expect(page.getByTestId("unread-badge")).toHaveCount(0);

      // 1. 다른 사람이 합류해 확정되면 알림 배지가 새로고침 없이 생긴다
      const { data: joined } = await (await userClient(third)).rpc("join_slot", { p_slot_id: slots[0] });
      expect(joined).toMatchObject({ ok: true });
      await expect(page.getByTestId("unread-badge")).toHaveText("1");
      const alertsName = `${t("tabs.alerts")} ${t("notifications.badge", { count: 1 })}`;
      await expect(page.getByRole("link", { name: alertsName })).toBeVisible();

      // 2. 알림 센터 → 알림을 눌러 모임으로
      await tapTab(page, t, "alerts");
      const item = page.getByRole("main").getByTestId("notification").first();
      await expect(item).toContainText(t("notifications.types.slot_confirmed", { title: titles.shared }));
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      await item.click();
      await expect(page).toHaveURL(new RegExp(`/slots/${slots[0]}$`));
      await expect(page.getByTestId("unread-badge")).toHaveCount(0);

      // 3. 같은 모임의 Mina를 신고하고 이어서 차단
      await waitForHydration(page);
      await page.getByTestId("slot-detail").getByRole("button", { name: t("report.rowAction", { name: "Mina" }) }).click();
      const report = page.getByRole("dialog", { name: t("report.titlePerson", { name: "Mina" }) });
      await report.getByRole("radio", { name: t("report.reasons.harassment") }).check();
      await report.getByRole("button", { name: t("report.send") }).click();
      await expect(report.getByRole("status")).toHaveText(t("report.done"));
      await report.getByRole("button", { name: t("report.block", { name: "Mina" }) }).click();
      const confirm = page.getByRole("dialog", { name: t("report.blockTitle", { name: "Mina" }) });
      await expect(confirm.getByText(t("report.blockBody"))).toBeVisible();
      await confirm.getByRole("button", { name: t("report.blockConfirm"), exact: true }).click();
      await expect(page.getByRole("status").filter({ hasText: t("report.blocked", { name: "Mina" }) })).toBeVisible();
      const { data: reports } = await admin
        .from("reports")
        .select("target_user_id, slot_id, reason, status")
        .eq("reporter_id", me.id)
        .throwOnError();
      expect(reports).toEqual([{ target_user_id: mina.id, slot_id: slots[0], reason: "harassment", status: "new" }]);

      // 4. Mina의 다른 모임에는 합류할 수 없고, 차단이라는 말은 보이지 않는다
      await page.goto(`/slots/${slots[1]}`);
      await waitForHydration(page);
      await page.getByRole("button", { name: t("slotCard.action.join") }).click();
      await expect(page.getByText(t("errors.rpc.NOT_AVAILABLE"))).toBeVisible();
      expect(await participantRows(slots[1]!, me.id)).toEqual([]);

      // 5. Me → 차단 목록 → 해제
      await tapTab(page, t, "me");
      await page.getByRole("link", { name: t("me.blocksLink") }).click();
      const list = page.getByTestId("blocked-list");
      await expect(list.getByRole("listitem")).toHaveCount(1);
      await expect(list.getByRole("listitem")).toContainText("Mina");
      await list.getByRole("button", { name: t("blocks.unblockLabel", { name: "Mina" }) }).click();
      await expect(page.getByText(t("blocks.unblocked", { name: "Mina" }))).toBeVisible();
      const { data: left } = await admin.from("blocks").select("blocked_id").eq("blocker_id", me.id).throwOnError();
      expect(left).toEqual([]);
    } finally {
      for (const id of slots) await deleteSlotFixture(id);
      for (const user of [me, mina, third]) await deleteTestUser(user.id);
    }
  });
}
