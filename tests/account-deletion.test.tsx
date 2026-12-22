// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../messages/en.json";

// 탈퇴(01 BR-14, 04 S10): 서버 흐름(delete_account → Auth soft delete)과 Me의 확인 시트
vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({
  adminRpc: vi.fn(),
  deleteUser: vi.fn(),
  action: vi.fn(),
  signOut: vi.fn(),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ rpc: m.adminRpc, auth: { admin: { deleteUser: m.deleteUser } } }),
}));
vi.mock("@/lib/account/actions", () => ({ deleteAccountAction: m.action }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ auth: { signOut: m.signOut } }) }));

import { DeleteAccount } from "@/components/me/delete-account";
import { runDeleteAccount } from "@/lib/account/delete";
import type { Db } from "@/lib/rpc/call";

const USER = "00000000-0000-4000-a000-0000000009d1";
const userDb = (sub: string | null = USER) =>
  ({ auth: { getClaims: async () => ({ data: sub ? { claims: { sub } } : null }) } }) as unknown as Db;
const okPayload = { ok: true, left_tables: 2, cancelled_tables: 1, cancelled_requests: 0, already_deleted: false };

beforeEach(() => {
  m.adminRpc.mockReset().mockResolvedValue({ data: okPayload, error: null });
  m.deleteUser.mockReset().mockResolvedValue({ data: {}, error: null });
  m.action.mockReset();
  m.signOut.mockReset().mockResolvedValue({ error: null });
});
afterEach(cleanup);

describe("runDeleteAccount", () => {
  it("needs a signed-in user and calls nothing otherwise", async () => {
    expect(await runDeleteAccount(userDb(null))).toEqual({ kind: "failed", key: "AUTH_REQUIRED" });
    expect(m.adminRpc).not.toHaveBeenCalled();
    expect(m.deleteUser).not.toHaveBeenCalled();
  });

  it("anonymizes with the session's own id, then soft-deletes the auth user", async () => {
    expect(await runDeleteAccount(userDb())).toEqual({ kind: "deleted" });
    expect(m.adminRpc).toHaveBeenCalledWith("delete_account", { p_user: USER });
    expect(m.deleteUser).toHaveBeenCalledWith(USER, true);
    expect(m.adminRpc.mock.invocationCallOrder[0]).toBeLessThan(m.deleteUser.mock.invocationCallOrder[0]);
  });

  it("stops at ACCOUNT_SUSPENDED without touching auth", async () => {
    m.adminRpc.mockResolvedValue({ data: { ok: false, code: "ACCOUNT_SUSPENDED" }, error: null });
    expect(await runDeleteAccount(userDb())).toEqual({ kind: "failed", key: "ACCOUNT_SUSPENDED" });
    expect(m.deleteUser).not.toHaveBeenCalled();
  });

  it("reports a failure when the RPC or the auth step fails (a retry is safe)", async () => {
    m.adminRpc.mockResolvedValueOnce({ data: null, error: { code: "PGRST000", message: "x" } });
    expect(await runDeleteAccount(userDb())).toEqual({ kind: "failed", key: "DEFAULT" });
    expect(m.deleteUser).not.toHaveBeenCalled();

    m.deleteUser.mockResolvedValueOnce({ data: null, error: { status: 500, message: "x" } });
    expect(await runDeleteAccount(userDb())).toEqual({ kind: "failed", key: "DEFAULT" });
    m.deleteUser.mockRejectedValueOnce(new Error("network"));
    expect(await runDeleteAccount(userDb())).toEqual({ kind: "failed", key: "DEFAULT" });

    m.adminRpc.mockResolvedValue({ data: { ...okPayload, already_deleted: true }, error: null });
    expect(await runDeleteAccount(userDb())).toEqual({ kind: "deleted" });
  });
});

describe("DeleteAccount", () => {
  const replace = vi.fn();
  beforeEach(() => {
    replace.mockReset();
    Object.defineProperty(window, "location", { configurable: true, value: { ...window.location, replace } });
  });

  function renderIt(supportHref: string | null = null) {
    render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Seoul">
        <DeleteAccount supportHref={supportHref} />
      </NextIntlClientProvider>,
    );
  }
  async function click(el: Element) {
    await act(async () => {
      fireEvent.click(el);
    });
  }

  it("explains what happens and needs the box checked first", async () => {
    renderIt();
    await click(screen.getByRole("button", { name: "Delete account" }));
    const sheet = screen.getByTestId("delete-account-sheet");
    expect(sheet.textContent).toContain("Past tables, reviews and reports stay, without your name.");
    expect(sheet.textContent).toContain("It will be a new account.");
    const confirm = screen.getByTestId("delete-account-confirm");
    expect(confirm.getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByText("Check the box to delete your account.")).toBeTruthy();
    await click(confirm);
    expect(m.action).not.toHaveBeenCalled();
  });

  it("deletes, clears the local session and leaves for the home page", async () => {
    m.action.mockResolvedValue({ kind: "deleted" });
    renderIt();
    await click(screen.getByRole("button", { name: "Delete account" }));
    await click(screen.getByRole("checkbox", { name: "I understand this can't be undone." }));
    await click(screen.getByTestId("delete-account-confirm"));
    expect(m.action).toHaveBeenCalledTimes(1);
    expect(m.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(screen.getByTestId("delete-account-done").textContent).toContain("signed out on this device");
    await click(screen.getByRole("button", { name: "OK" }));
    expect(replace).toHaveBeenCalledWith("/");
  });

  it("shows the suspended message with a support link", async () => {
    m.action.mockResolvedValue({ kind: "failed", key: "ACCOUNT_SUSPENDED" });
    renderIt("mailto:help@example.com?subject=x");
    await click(screen.getByRole("button", { name: "Delete account" }));
    await click(screen.getByRole("checkbox"));
    await click(screen.getByTestId("delete-account-confirm"));
    expect(screen.getByRole("alert").textContent).toContain("Contact support to delete it.");
    expect(screen.getByRole("link", { name: "Email support" }).getAttribute("href")).toContain("mailto:");
    expect(m.signOut).not.toHaveBeenCalled();
  });

  it("keeps the sheet open with a retry message on failure", async () => {
    m.action.mockResolvedValue({ kind: "failed", key: "DEFAULT" });
    renderIt();
    await click(screen.getByRole("button", { name: "Delete account" }));
    await click(screen.getByRole("checkbox"));
    await click(screen.getByTestId("delete-account-confirm"));
    expect(screen.getByRole("alert").textContent).toContain("couldn't finish deleting");
    expect(replace).not.toHaveBeenCalled();
  });
});
