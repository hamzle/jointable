// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../messages/en.json";
import type { TrustAccount } from "@/lib/trust/status";

const rpc = vi.hoisted(() => ({ upsertSocialLink: vi.fn(), removeSocialLink: vi.fn() }));
vi.mock("@/lib/rpc/user", () => rpc);
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({}) }));
const refresh = vi.hoisted(() => vi.fn());
vi.mock("@/lib/i18n/navigation", () => ({ useRouter: () => ({ refresh }) }));

import { OnlineStatusProvider } from "@/components/shell/online-status";
import { SocialAccounts } from "@/components/trust/social-accounts";

const VERIFIED: TrustAccount = { platform: "instagram", handle: "anna.kr", verified: true };
const UNVERIFIED: TrustAccount = { platform: "tiktok", handle: "anna", verified: false };

function renderAccounts(accounts: TrustAccount[]) {
  return render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Seoul">
      <OnlineStatusProvider>
        <SocialAccounts accounts={accounts} />
      </OnlineStatusProvider>
    </NextIntlClientProvider>,
  );
}

async function click(element: Element) {
  await act(async () => {
    fireEvent.click(element);
  });
}

beforeEach(() => {
  rpc.upsertSocialLink.mockReset();
  rpc.removeSocialLink.mockReset();
  refresh.mockReset();
});
afterEach(cleanup);

describe("SocialAccounts", () => {
  it("lists accounts with their status and the hosting note for unverified ones", () => {
    renderAccounts([VERIFIED, UNVERIFIED]);
    expect(screen.getByTestId("account-instagram").textContent).toContain("@anna.kr");
    expect(screen.getByTestId("account-instagram").textContent).toContain("Verified");
    expect(screen.getByTestId("account-tiktok").textContent).toContain("Not verified");
    expect(screen.getByTestId("unverified-note").textContent).toBe("Unverified accounts don't count for hosting.");
  });

  it("shows an empty line and no hosting note without accounts", () => {
    renderAccounts([]);
    expect(screen.getByText("No accounts yet.")).toBeTruthy();
    expect(screen.queryByTestId("unverified-note")).toBeNull();
  });

  it("adds an account only after consent, then refreshes", async () => {
    rpc.upsertSocialLink.mockResolvedValue({ ok: true, data: {} });
    renderAccounts([VERIFIED]);
    await click(screen.getByRole("button", { name: "Add an account" }));
    const dialog = screen.getByRole("dialog", { name: "Add a social account" });
    // 이미 연결한 플랫폼은 고를 수 없다(같은 플랫폼은 수정으로)
    expect(dialog.textContent).not.toContain("Instagram");
    await click(screen.getByRole("button", { name: "TikTok" }));
    fireEvent.change(screen.getByLabelText("Account ID"), { target: { value: "@anna" } });

    await click(screen.getByRole("button", { name: "Save account" }));
    expect(rpc.upsertSocialLink).not.toHaveBeenCalled();

    await click(screen.getByRole("checkbox", { name: /I agree/ }));
    await click(screen.getByRole("button", { name: "Save account" }));
    expect(rpc.upsertSocialLink).toHaveBeenCalledWith({}, { p_platform: "tiktok", p_handle: "anna", p_consent: true });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("edits with the platform fixed and warns that a new ID resets verification", async () => {
    rpc.upsertSocialLink.mockResolvedValue({ ok: true, data: {} });
    renderAccounts([VERIFIED]);
    await click(screen.getByRole("button", { name: "Edit Instagram account" }));
    screen.getByRole("dialog", { name: "Edit your Instagram account" });
    const input = screen.getByLabelText("Account ID") as HTMLInputElement;
    expect(input.value).toBe("anna.kr");
    expect(screen.getByText("If you change the account ID, it goes back to Not verified.")).toBeTruthy();
    fireEvent.change(input, { target: { value: "anna.new" } });
    await click(screen.getByRole("checkbox", { name: /I agree/ }));
    await click(screen.getByRole("button", { name: "Save account" }));
    expect(rpc.upsertSocialLink).toHaveBeenCalledWith({}, { p_platform: "instagram", p_handle: "anna.new", p_consent: true });
  });

  it("shows a handle error from the server next to the input", async () => {
    rpc.upsertSocialLink.mockResolvedValue({ ok: false, kind: "business", code: "INVALID_HANDLE", details: {} });
    renderAccounts([VERIFIED]);
    await click(screen.getByRole("button", { name: "Edit Instagram account" }));
    await click(screen.getByRole("checkbox", { name: /I agree/ }));
    await click(screen.getByRole("button", { name: "Save account" }));
    expect(screen.getByLabelText("Account ID").getAttribute("aria-invalid")).toBe("true");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("warns that removing the last account turns sharing off everywhere", async () => {
    rpc.removeSocialLink.mockResolvedValue({ ok: true, data: {} });
    renderAccounts([VERIFIED]);
    await click(screen.getByRole("button", { name: "Remove Instagram account" }));
    const dialog = screen.getByRole("dialog", { name: "Remove your Instagram account?" });
    expect(dialog.textContent).toContain("This is your only account, so sharing turns off at every table.");
    await click(screen.getByRole("button", { name: "Remove account" }));
    expect(rpc.removeSocialLink).toHaveBeenCalledWith({}, { p_platform: "instagram" });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("says a non-last account just stops being shown, and Keep it cancels", async () => {
    renderAccounts([VERIFIED, UNVERIFIED]);
    await click(screen.getByRole("button", { name: "Remove TikTok account" }));
    expect(screen.getByRole("dialog").textContent).toContain("It won't be shown at any table anymore.");
    await click(screen.getByRole("button", { name: "Keep it" }));
    expect(rpc.removeSocialLink).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
