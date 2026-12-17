// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../messages/en.json";
import { SocialLinkForm } from "@/components/onboarding/social-link-form";
import { OnlineStatusProvider } from "@/components/shell/online-status";
import { normalizeHandle, socialLinkSchema } from "@/lib/social/schema";

const rpc = vi.hoisted(() => ({ upsertSocialLink: vi.fn() }));
vi.mock("@/lib/rpc/user", () => rpc);
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({}) }));

describe("social link schema", () => {
  it("strips one leading @ and surrounding spaces like the server", () => {
    expect(normalizeHandle("  @anna.kr ")).toBe("anna.kr");
    expect(normalizeHandle("@@anna")).toBe("@anna");
    expect(socialLinkSchema.parse({ platform: "instagram", handle: "@anna.kr", consent: true }).handle).toBe("anna.kr");
  });

  it.each([
    ["space", "anna kr"],
    ["symbol", "anna!"],
    ["double @", "@@anna"],
    ["empty", "@"],
    ["too long", "a".repeat(65)],
    ["hangul", "안나"],
  ])("rejects a handle with %s", (_, handle) => {
    const result = socialLinkSchema.safeParse({ platform: "x", handle, consent: true });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe("INVALID_HANDLE");
  });

  it("rejects unknown platforms and missing consent", () => {
    expect(socialLinkSchema.safeParse({ platform: "myspace", handle: "a", consent: true }).success).toBe(false);
    expect(socialLinkSchema.safeParse({ platform: "x", handle: "a", consent: false }).success).toBe(false);
  });
});

function renderForm(onDone = vi.fn()) {
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Seoul">
      <OnlineStatusProvider>
        <SocialLinkForm onDone={onDone} />
      </OnlineStatusProvider>
    </NextIntlClientProvider>,
  );
  return onDone;
}

describe("SocialLinkForm", () => {
  beforeEach(() => rpc.upsertSocialLink.mockReset());
  afterEach(cleanup);

  it("blocks Add account with the CONSENT_REQUIRED reason until consent is checked", async () => {
    const user = userEvent.setup();
    renderForm();
    const add = screen.getByRole("button", { name: "Add account" });
    expect(add.getAttribute("aria-disabled")).toBe("true");
    expect(document.getElementById(add.getAttribute("aria-describedby")!)?.textContent).toBe(
      en.errors.rpc.CONSENT_REQUIRED,
    );
    await user.click(screen.getByRole("button", { name: "Instagram" }));
    await user.type(screen.getByLabelText("Account ID"), "anna.kr");
    fireEvent.click(add);
    expect(rpc.upsertSocialLink).not.toHaveBeenCalled();
    await user.click(screen.getByRole("checkbox"));
    expect(add.hasAttribute("aria-disabled")).toBe(false);
  });

  it("sends @anna.kr as anna.kr and continues", async () => {
    rpc.upsertSocialLink.mockResolvedValue({ ok: true, data: {} });
    const user = userEvent.setup();
    const onDone = renderForm();
    await user.click(screen.getByRole("button", { name: "Instagram" }));
    await user.type(screen.getByLabelText("Account ID"), "@anna.kr");
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "Add account" }));
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(rpc.upsertSocialLink).toHaveBeenCalledWith(expect.anything(), {
      p_platform: "instagram",
      p_handle: "anna.kr",
      p_consent: true,
    });
  });

  it("puts INVALID_HANDLE next to the input via aria-describedby and skips the RPC", async () => {
    const user = userEvent.setup();
    renderForm();
    await user.click(screen.getByRole("button", { name: "X" }));
    await user.type(screen.getByLabelText("Account ID"), "anna kr!");
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "Add account" }));
    const input = screen.getByLabelText("Account ID");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(document.getElementById(input.getAttribute("aria-describedby")!)?.textContent).toBe(
      en.errors.rpc.INVALID_HANDLE,
    );
    expect(rpc.upsertSocialLink).not.toHaveBeenCalled();
  });

  it("shows a server INVALID_HANDLE next to the input too", async () => {
    rpc.upsertSocialLink.mockResolvedValue({ ok: false, kind: "business", code: "INVALID_HANDLE", details: {} });
    const user = userEvent.setup();
    const onDone = renderForm();
    await user.click(screen.getByRole("button", { name: "LINE" }));
    await user.type(screen.getByLabelText("Account ID"), "anna");
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "Add account" }));
    const input = screen.getByLabelText("Account ID");
    await waitFor(() => expect(input.getAttribute("aria-invalid")).toBe("true"));
    expect(onDone).not.toHaveBeenCalled();
  });

  it("asks for a platform", async () => {
    const user = userEvent.setup();
    renderForm();
    await user.type(screen.getByLabelText("Account ID"), "anna");
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "Add account" }));
    expect(screen.getByText("Choose a platform.")).toBeTruthy();
    expect(rpc.upsertSocialLink).not.toHaveBeenCalled();
  });

  it("Skip for now continues without calling the RPC", async () => {
    const user = userEvent.setup();
    const onDone = renderForm();
    await user.click(screen.getByRole("button", { name: "Skip for now" }));
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(rpc.upsertSocialLink).not.toHaveBeenCalled();
  });
});
