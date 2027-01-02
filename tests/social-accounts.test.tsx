// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../messages/en.json";
import type { OAuthPlatform } from "@/lib/social/oauth/platforms";
import type { TrustAccount } from "@/lib/trust/status";

const rpc = vi.hoisted(() => ({
  upsertSocialLink: vi.fn(),
  removeSocialLink: vi.fn(),
  requestSocialVerification: vi.fn(),
  submitSocialVerification: vi.fn(),
}));
vi.mock("@/lib/rpc/user", () => rpc);
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({}) }));
const refresh = vi.hoisted(() => vi.fn());
vi.mock("@/lib/i18n/navigation", () => ({ useRouter: () => ({ refresh }) }));

import { OnlineStatusProvider } from "@/components/shell/online-status";
import { SocialAccounts } from "@/components/trust/social-accounts";
import { ToastProvider } from "@/components/ui/toast";

const VERIFIED: TrustAccount = { platform: "instagram", handle: "anna.kr", verified: true, manual: { kind: "none" } };
const UNVERIFIED: TrustAccount = { platform: "tiktok", handle: "anna", verified: false, manual: { kind: "none" } };

function renderAccounts(accounts: TrustAccount[], oauthPlatforms: readonly OAuthPlatform[] = []) {
  return render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Seoul">
      <OnlineStatusProvider>
        <ToastProvider>
          <SocialAccounts accounts={accounts} oauthPlatforms={oauthPlatforms} />
        </ToastProvider>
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
  rpc.requestSocialVerification.mockReset();
  rpc.submitSocialVerification.mockReset();
  refresh.mockReset();
});
afterEach(cleanup);

describe("SocialAccounts", () => {
  it("lists accounts with their status and the hosting note for unverified ones", () => {
    renderAccounts([VERIFIED, UNVERIFIED]);
    expect(screen.getByTestId("account-instagram").textContent).toContain("@anna.kr");
    expect(screen.getByTestId("account-instagram").textContent).toContain("Verified");
    expect(screen.getByTestId("account-tiktok").textContent).toContain("Not verified");
    expect(screen.getByTestId("unverified-note").textContent).toBe("Verify an account to show a verified badge to guests.");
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

// JT-502(D-12): 코드 발급 → 소개란에 적기 → 확인 요청. 운영자 확인 전에는 "확인 중"
describe("SocialAccounts manual verification", () => {
  const REQUEST = "00000000-0000-4000-a000-0000000000c1";
  const issued = { requestId: REQUEST, code: "JT-7KQ2MX", expiresAt: "2026-12-29T00:00:00Z", submitted: false };

  it("gets a code, shows the steps and sends the request", async () => {
    rpc.requestSocialVerification.mockResolvedValue({ ok: true, data: { ...issued, created: true } });
    rpc.submitSocialVerification.mockResolvedValue({ ok: true, data: {} });
    renderAccounts([UNVERIFIED]);
    await click(screen.getByRole("button", { name: "Verify your TikTok account" }));
    expect(rpc.requestSocialVerification).toHaveBeenCalledWith({}, { p_platform: "tiktok" });
    const dialog = screen.getByRole("dialog", { name: "Verify your TikTok account" });
    expect(screen.getByTestId("verify-code").textContent).toBe("JT-7KQ2MX");
    expect(dialog.textContent).toContain("Add this code to your TikTok bio for @anna.");
    expect(dialog.textContent).toContain("This code works until");
    await click(screen.getByRole("button", { name: "I've added the code" }));
    expect(rpc.submitSocialVerification).toHaveBeenCalledWith({}, { p_request_id: REQUEST });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("reopens a code it already has without asking the server", async () => {
    renderAccounts([{ ...UNVERIFIED, manual: { kind: "open", ...issued } }]);
    await click(screen.getByRole("button", { name: "Verify your TikTok account" }));
    expect(rpc.requestSocialVerification).not.toHaveBeenCalled();
    expect(screen.getByTestId("verify-code").textContent).toBe("JT-7KQ2MX");
  });

  it("shows Checking and the code without a send button while the team checks", async () => {
    renderAccounts([{ ...UNVERIFIED, manual: { kind: "open", ...issued, submitted: true } }]);
    expect(screen.getByTestId("verify-checking").textContent).toBe("Checking");
    await click(screen.getByRole("button", { name: "See your TikTok code" }));
    expect(screen.getByRole("dialog").textContent).toContain("We're checking @anna.");
    expect(screen.queryByRole("button", { name: "I've added the code" })).toBeNull();
  });

  it("explains a declined check and lets the person try again", () => {
    renderAccounts([{ ...UNVERIFIED, manual: { kind: "rejected", reason: "private_account" } }]);
    expect(screen.getByTestId("verify-rejected").textContent).toBe("We couldn't verify this account: the account is private. You can try again.");
    expect(screen.getByRole("button", { name: "Verify your TikTok account" })).toBeTruthy();
  });

  it("has no Verify button for apps without a public profile or for verified accounts", () => {
    renderAccounts([VERIFIED, { platform: "line", handle: "anna_line", verified: false, manual: { kind: "unavailable" } }]);
    expect(screen.getByTestId("verify-unavailable-line").textContent).toBe("LINE accounts can't be verified here yet.");
    expect(screen.queryByRole("button", { name: /^Verify your/ })).toBeNull();
  });

  it("shows a server error next to the button", async () => {
    rpc.requestSocialVerification.mockResolvedValue({ ok: false, kind: "business", code: "ALREADY_VERIFIED", details: {} });
    renderAccounts([UNVERIFIED]);
    await click(screen.getByRole("button", { name: "Verify your TikTok account" }));
    expect(screen.getByRole("alert").textContent).toBe("This account is already verified.");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  describe("OAuth (JT-503, D-6)", () => {
    const X: TrustAccount = { platform: "x", handle: "anna_kr", verified: false, manual: { kind: "none" } };

    it("offers Verify with X on the saved X account and keeps the code as an alternative", () => {
      renderAccounts([X, UNVERIFIED], ["x"]);
      const link = screen.getByRole("link", { name: "Verify your X account by signing in to X" });
      expect(link.getAttribute("href")).toBe("/api/social/oauth/x/start");
      expect(link.textContent).toBe("Verify with X");
      expect(screen.getByRole("button", { name: "Verify your X account with a code" }).textContent).toBe("Use a code instead");
      // OAuth가 없는 플랫폼은 그대로 코드 방식만
      expect(screen.getByRole("button", { name: "Verify your TikTok account" }).textContent).toBe("Verify");
      expect(screen.queryAllByRole("link")).toHaveLength(1);
    });

    it("shows only the code when X sign-in isn't configured", () => {
      renderAccounts([X], []);
      expect(screen.queryByTestId("oauth-x")).toBeNull();
      expect(screen.getByRole("button", { name: "Verify your X account" }).textContent).toBe("Verify");
    });

    it("hides Verify with X once the account is verified", () => {
      renderAccounts([{ ...X, verified: true }], ["x"]);
      expect(screen.queryByTestId("oauth-x")).toBeNull();
    });
  });
});
