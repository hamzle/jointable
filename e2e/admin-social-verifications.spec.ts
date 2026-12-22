import { expect, test, type Page } from "@playwright/test";

import { hideDevOverlay, translator } from "./scenarios/support";
import { expectAccessible } from "./support/a11y";
import { grantOperator, signInOperatorContext } from "./support/operator";
import { skipIntro, waitForHydration } from "./support/page";
import { adminClient, createTestUser, deleteTestUser, markOnboarded, signInContext } from "./support/supabase";

// JT-502·JT-806(D-12): 사용자가 /me/trust에서 코드를 받아 소개란에 적고 확인을 요청하면,
// 운영자가 대기열에서 공개 프로필을 열어 코드를 확인하고 승인하거나 사유와 함께 거절한다. 결과는 알림으로 간다.
test.describe.configure({ mode: "serial" });
test.setTimeout(90_000);

type User = { id: string; email: string; password: string };
let operator: User;
let approved: User; // Instagram, 승인 경로
let declined: User; // TikTok, 거절 경로
const t = translator("en");
const SUFFIX = Date.now() % 100000;
const HANDLE_OK = `jt.verify.${SUFFIX}`;
const HANDLE_NO = `jt.decline.${SUFFIX}`;
const ids = { approve: "", reject: "" };
const codes = { approve: "", reject: "" };

async function formsReady(page: Page) {
  for (const form of await page.locator("form[data-testid]").all()) await expect(form).toHaveAttribute("data-hydrated", "true");
}

/** 사용자가 화면에서 코드를 받아 "코드를 적었어요"를 누른다. 요청 id와 코드를 돌려준다 */
async function requestFromTrustScreen(page: Page, platform: "Instagram" | "TikTok", handle: string) {
  await page.goto("/me/trust");
  await waitForHydration(page);
  await page.getByRole("button", { name: t("trust.social.verify.buttonLabel", { platform }) }).click();
  const sheet = page.getByRole("dialog", { name: t("trust.social.verify.title", { platform }) });
  await expect(sheet).toContainText(t("trust.social.verify.step1", { platform, handle }));
  const code = (await sheet.getByTestId("verify-code").textContent())!.trim();
  expect(code).toMatch(/^JT-[A-Z0-9]{6}$/);
  if (platform === "Instagram") await expectAccessible(page, "trust verify sheet", "en");
  await sheet.getByRole("button", { name: t("trust.social.verify.submit") }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByTestId("verify-checking")).toHaveText(t("trust.social.verify.checking"));
  const { data } = await adminClient()
    .from("social_verification_requests")
    .select("id, status, code")
    .eq("handle", handle)
    .eq("status", "pending")
    .single()
    .throwOnError();
  expect(data!.code).toBe(code);
  return { id: data!.id as string, code };
}

test.beforeAll(async () => {
  [operator, approved, declined] = await Promise.all([createTestUser(), createTestUser(), createTestUser()]);
  await Promise.all([operator, approved, declined].map((u) => markOnboarded(u.id)));
  await grantOperator(operator.id);
  await adminClient().from("social_links").insert({ user_id: approved.id, platform: "instagram", handle: HANDLE_OK, verification: "unverified" }).throwOnError();
  await adminClient().from("social_links").insert({ user_id: declined.id, platform: "tiktok", handle: HANDLE_NO, verification: "unverified" }).throwOnError();
});

test.afterAll(async () => {
  for (const u of [operator, approved, declined]) if (u) await deleteTestUser(u.id);
});

test.beforeEach(async ({ page }) => {
  await skipIntro(page);
  await hideDevOverlay(page);
});

test("people get a code on the trust screen and send it for checking", async ({ browser, baseURL }) => {
  for (const [user, platform, handle, key] of [
    [approved, "Instagram", HANDLE_OK, "approve"],
    [declined, "TikTok", HANDLE_NO, "reject"],
  ] as const) {
    const context = await browser.newContext();
    const page = await context.newPage();
    await skipIntro(page);
    await signInContext(context, baseURL!, user);
    const result = await requestFromTrustScreen(page, platform, handle);
    ids[key] = result.id;
    codes[key] = result.code;
    // 다시 열면 같은 코드가 보이고 보낼 버튼은 없다
    await page.getByRole("button", { name: t("trust.social.verify.viewCodeLabel", { platform }) }).click();
    await expect(page.getByRole("dialog").getByTestId("verify-code")).toHaveText(result.code);
    await expect(page.getByRole("dialog").getByRole("button", { name: t("trust.social.verify.submit") })).toHaveCount(0);
    await context.close();
  }
});

test("members get 403 on the verification pages", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, approved);
  expect((await page.goto("/admin/verifications"))?.status()).toBe(403);
  expect((await page.goto(`/admin/verifications/${ids.approve}`))?.status()).toBe(403);
});

test("the home page and queue show requests to check, oldest first", async ({ page, context, baseURL }) => {
  // 거절할 요청은 25시간 전에 보낸 것으로 바꿔 목표 시간(24시간) 초과를 본다
  await adminClient()
    .from("social_verification_requests")
    .update({ submitted_at: new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString() })
    .eq("id", ids.reject)
    .throwOnError();
  await signInOperatorContext(context, baseURL!, operator);
  await page.goto("/admin");
  const summary = page.getByTestId("verification-summary");
  await expect(summary.getByTestId("verification-summary-overdue")).toBeVisible();
  await summary.getByRole("link", { name: t("admin.verifications.summary.link") }).click();

  await expect(page).toHaveURL(/\/admin\/verifications$/);
  await expect(page.getByRole("navigation", { name: t("admin.nav.label") }).getByRole("link", { name: t("admin.nav.verifications") })).toHaveAttribute(
    "aria-current",
    "page",
  );
  const late = page.locator(`[data-request-id="${ids.reject}"]`);
  const fresh = page.locator(`[data-request-id="${ids.approve}"]`);
  await expect(late.getByTestId("verification-overdue")).toBeVisible();
  await expect(fresh.getByTestId("verification-overdue")).toHaveCount(0);
  await expect(fresh).toContainText(codes.approve);
  const rows = page.getByTestId("verification-row");
  const order = await rows.evaluateAll((els) => els.map((el) => el.getAttribute("data-request-id")));
  expect(order.indexOf(ids.reject)).toBeLessThan(order.indexOf(ids.approve));
  await expectAccessible(page, "admin verifications", "en");
});

test("approving makes the account verified and lets the person host", async ({ page, context, baseURL, browser }) => {
  await signInOperatorContext(context, baseURL!, operator);
  await page.goto(`/admin/verifications/${ids.approve}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(t("admin.verifications.detailTitle", { platform: "Instagram", handle: HANDLE_OK }));
  const profile = page.getByTestId("verification-profile");
  await expect(profile).toHaveAttribute("href", `https://www.instagram.com/${HANDLE_OK}/`);
  await expect(profile).toHaveAttribute("target", "_blank");
  await expect(page.getByTestId("verification-code")).toHaveText(codes.approve);
  await formsReady(page);
  await expectAccessible(page, "admin verification detail", "en");

  const form = page.getByTestId("verification-approve-form");
  // 확인 칸 없이 보내면 막힌다
  await form.getByRole("button", { name: t("admin.verifications.approve.submit") }).click();
  await expect(form.getByRole("alert")).toHaveText(t("admin.verifications.approve.invalid"));
  await form.getByRole("checkbox", { name: t("admin.verifications.approve.confirm", { code: codes.approve, handle: HANDLE_OK }) }).check();
  await form.getByRole("button", { name: t("admin.verifications.approve.submit") }).click();
  await expect(page.getByTestId("verification-approve-form")).toHaveCount(0);
  await expect(page.getByText(t("admin.verifications.closedNote"))).toBeVisible();

  const { data: link } = await adminClient().from("social_links").select("verification").eq("user_id", approved.id).single().throwOnError();
  expect(link!.verification).toBe("verified_manual");
  const { data: audit } = await adminClient()
    .from("admin_audit_log")
    .select("action, target_type, detail")
    .eq("target_id", ids.approve)
    .throwOnError();
  expect(audit).toEqual([{ action: "social_verification.approve", target_type: "social_verification", detail: {} }]);

  const userContext = await browser.newContext();
  const userPage = await userContext.newPage();
  await skipIntro(userPage);
  await signInContext(userContext, baseURL!, approved);
  await userPage.goto("/me/trust");
  await expect(userPage.getByRole("main")).toContainText(t("trust.host.eligible"));
  await expect(userPage.getByTestId("verify-checking")).toHaveCount(0);
  await userPage.goto("/notifications");
  await expect(userPage.getByTestId("notification").first()).toContainText(
    "Your Instagram account is verified. You can host tables now.",
  );
  await userContext.close();
});

test("declining sends the reason and lets the person try again", async ({ page, context, baseURL, browser }) => {
  await signInOperatorContext(context, baseURL!, operator);
  await page.goto(`/admin/verifications/${ids.reject}`);
  await formsReady(page);
  const form = page.getByTestId("verification-reject-form");
  await form.getByRole("radio", { name: t("admin.verifications.reasons.private_account") }).check();
  await form.getByRole("button", { name: t("admin.verifications.reject.submit") }).click();
  await expect(page.getByTestId("verification-declined")).toHaveText(t("admin.verifications.reasons.private_account"));

  await page.goto("/admin/verifications?status=rejected");
  await expect(page.locator(`[data-request-id="${ids.reject}"]`)).toBeVisible();

  const userContext = await browser.newContext();
  const userPage = await userContext.newPage();
  await skipIntro(userPage);
  await signInContext(userContext, baseURL!, declined);
  await userPage.goto("/me/trust");
  await expect(userPage.getByTestId("verify-rejected")).toHaveText(
    t("trust.social.verify.rejected", { reason: t("trust.social.verify.reasons.private_account") }),
  );
  await expect(userPage.getByRole("main")).toContainText(t("trust.host.notEligible"));
  // 다시 시도하면 새 코드가 나온다
  await waitForHydration(userPage);
  await userPage.getByRole("button", { name: t("trust.social.verify.buttonLabel", { platform: "TikTok" }) }).click();
  const code = (await userPage.getByRole("dialog").getByTestId("verify-code").textContent())!.trim();
  expect(code).not.toBe(codes.reject);
  await userContext.close();
});
