import { expect, test, type Page } from "@playwright/test";

import { hideDevOverlay, setLocaleCookie, translator } from "./scenarios/support";
import { expectAccessible } from "./support/a11y";
import { adminClient, createTestUser, deleteTestUser, markOnboarded, signInContext } from "./support/supabase";
import { totp } from "./support/totp";

// JT-801: 운영자 역할과 /admin 가드. 일반 사용자는 403, 운영자는 TOTP 2단계 인증 뒤에만 들어오고 행동은 감사 로그에 남는다.
test.describe.configure({ mode: "serial" });

type User = { id: string; email: string; password: string };
let member: User;
let operator: User;
let secret = "";
const t = translator("en");

test.beforeAll(async () => {
  member = await createTestUser();
  operator = await createTestUser();
  await markOnboarded(member.id);
  await markOnboarded(operator.id);
  await adminClient().from("operators").insert({ user_id: operator.id, note: "e2e" }).throwOnError();
});

test.afterAll(async () => {
  if (member) await deleteTestUser(member.id);
  if (operator) await deleteTestUser(operator.id);
});

async function expectForbidden(page: Page, path: string) {
  const response = await page.goto(path);
  expect(response?.status(), path).toBe(403);
  await expect(page.getByText(t("forbidden.description"))).toBeVisible();
  // 주소는 그대로다(rewrite)
  expect(new URL(page.url()).pathname).toBe(path);
}

test("signed-out visitors get 403 on every /admin page", async ({ page }) => {
  await expectForbidden(page, "/admin");
  await expectForbidden(page, "/admin/mfa");
});

test("a regular member gets 403 on /admin pages and operator actions", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, member);
  await expectForbidden(page, "/admin");
  await expectForbidden(page, "/admin/mfa");
  // Server Action 등 화면이 아닌 요청도 403
  const post = await context.request.post("/admin", { headers: { "Next-Action": "0".repeat(40) }, data: "[]" });
  expect(post.status()).toBe(403);
  // 앱의 다른 화면은 그대로 쓴다
  expect((await page.goto("/me"))?.status()).toBe(200);
});

test("an operator enrolls an authenticator app, verifies and the sign-in is audited", async ({ page, context, baseURL }) => {
  await hideDevOverlay(page);
  await signInContext(context, baseURL!, operator);
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/admin\/mfa$/);
  await page.locator("form[data-phase]").waitFor(); // MfaPanel은 하이드레이션 뒤에 인증 상태를 읽어 그린다
  await expect(page.getByRole("heading", { level: 1, name: t("admin.mfa.title") })).toBeVisible();
  await expect(page.getByRole("img", { name: t("admin.mfa.qrAlt") })).toBeVisible();
  await expectAccessible(page, "admin mfa enroll", "en");

  secret = (await page.getByTestId("mfa-secret").textContent())!.trim();
  // 틀린 코드는 거절된다
  await page.getByLabel(t("admin.mfa.codeLabel")).fill("000000");
  await page.getByRole("button", { name: t("admin.mfa.submitEnroll") }).click();
  await expect(page.getByText(t("admin.mfa.invalidCode"))).toBeVisible();

  await page.getByLabel(t("admin.mfa.codeLabel")).fill(totp(secret));
  await page.getByRole("button", { name: t("admin.mfa.submitEnroll") }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole("heading", { level: 1, name: t("admin.home.title") })).toBeVisible();
  const row = page.getByTestId("audit-row").filter({ hasText: t("admin.audit.actions.session_mfa_verified") }).first();
  await expect(row).toBeVisible();
  await expectAccessible(page, "admin home", "en");

  const { data } = await adminClient()
    .from("admin_audit_log")
    .select("action, result")
    .eq("operator_id", operator.id)
    .throwOnError();
  expect(data).toEqual([{ action: "session.mfa_verified", result: "ok" }]);

  // 인증을 마친 운영자가 인증 화면에 오면 운영자 화면으로 보낸다
  await page.goto("/admin/mfa");
  await expect(page).toHaveURL(/\/admin$/);
});

test("a new operator session asks for the code again before /admin (ko)", async ({ page, context, baseURL }) => {
  const ko = translator("ko");
  await hideDevOverlay(page);
  await setLocaleCookie(context, baseURL!, "ko");
  await signInContext(context, baseURL!, operator);
  // 2단계 인증 전(aal1) 운영자는 Action도 막히고 화면은 인증으로 보낸다
  const response = await page.goto("/admin");
  expect(response?.status()).toBe(200);
  await expect(page).toHaveURL(/\/admin\/mfa$/);
  await page.locator("form[data-phase]").waitFor(); // MfaPanel은 하이드레이션 뒤에 인증 상태를 읽어 그린다
  await expect(page.getByText(ko("admin.mfa.verifyIntro"))).toBeVisible();
  await expect(page.getByTestId("mfa-secret")).toHaveCount(0);

  await expectAccessible(page, "admin mfa verify", "ko");
  await page.getByLabel(ko("admin.mfa.codeLabel")).fill(totp(secret));
  await page.getByRole("button", { name: ko("admin.mfa.submitVerify") }).click();
  await expect(page).toHaveURL(/\/admin$/);
  // 감사 기록은 전역이라 병렬 테스트(신고 처리)의 행이 맨 위에 올 수 있다. 이 동작의 행이 보이는지만 본다.
  await expect(page.getByTestId("audit-row").filter({ hasText: ko("admin.audit.actions.session_mfa_verified") }).first()).toBeVisible();
  await expectAccessible(page, "admin home", "ko");
  const { count } = await adminClient()
    .from("admin_audit_log")
    .select("id", { count: "exact", head: true })
    .eq("operator_id", operator.id)
    .eq("action", "session.mfa_verified")
    .throwOnError();
  expect(count).toBe(2);
});

test("a revoked operator gets 403 even with a verified session", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, operator);
  await adminClient().from("operators").update({ revoked_at: new Date().toISOString() }).eq("user_id", operator.id).throwOnError();
  await expectForbidden(page, "/admin");
});
