// @vitest-environment jsdom
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../messages/en.json";
import ko from "../messages/ko.json";
import { ConsentForm } from "@/components/legal/consent-form";
import { LegalDocument } from "@/components/legal/legal-document";
import { OnlineStatusProvider } from "@/components/shell/online-status";
import { LEGAL_SECTIONS } from "@/lib/legal/documents";
import { LEGAL_VERSION, needsLegalConsent } from "@/lib/legal/version";

const rpc = vi.hoisted(() => ({ acceptLegal: vi.fn() }));
vi.mock("@/lib/rpc/user", () => rpc);
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({}) }));

afterEach(cleanup);
beforeEach(() => rpc.acceptLegal.mockReset());

describe("legal version", () => {
  it("matches the last legal_version() in the migrations", () => {
    const dir = path.join(process.cwd(), "supabase/migrations");
    const defs = readdirSync(dir)
      .sort()
      .flatMap((file) => [...readFileSync(path.join(dir, file), "utf8").matchAll(/FUNCTION legal_version\(\)[\s\S]*?SELECT '([^']+)'/g)])
      .map((m) => m[1]);
    expect(defs.at(-1)).toBe(LEGAL_VERSION);
  });

  it("asks onboarded, active users with another or no version", () => {
    const user = { is_onboarded: true, is_suspended: false };
    expect(needsLegalConsent({ ...user, legal_version: LEGAL_VERSION })).toBe(false);
    expect(needsLegalConsent({ ...user, legal_version: "old" })).toBe(true);
    expect(needsLegalConsent({ ...user, legal_version: null })).toBe(true);
    expect(needsLegalConsent({ ...user, is_onboarded: false, legal_version: null })).toBe(false);
    expect(needsLegalConsent({ ...user, is_suspended: true, legal_version: null })).toBe(false);
  });
});

describe("legal text", () => {
  it.each([
    ["en", en],
    ["ko", ko],
  ] as const)("has exactly the listed sections with a title and body (%s)", (_, messages) => {
    for (const doc of ["terms", "privacy"] as const) {
      const sections = messages.legal[doc].sections as Record<string, { title: string; body: string }>;
      expect(Object.keys(sections)).toEqual([...LEGAL_SECTIONS[doc]]);
      for (const section of Object.values(sections)) {
        expect(section.title.length).toBeGreaterThan(0);
        expect(section.body.length).toBeGreaterThan(0);
      }
    }
  });

  it("shows the draft notice, version and every section", () => {
    render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Seoul">
        <LegalDocument doc="terms" />
      </NextIntlClientProvider>,
    );
    expect(screen.getByRole("note").textContent).toContain("Draft");
    expect(screen.getByText(`Version ${LEGAL_VERSION}`)).toBeTruthy();
    expect(screen.getAllByRole("heading", { level: 2 })).toHaveLength(LEGAL_SECTIONS.terms.length);
    expect(screen.getByRole("heading", { name: "Hosts" })).toBeTruthy();
  });
});

function renderConsent(onDone = vi.fn()) {
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Seoul">
      <OnlineStatusProvider>
        <ConsentForm onDone={onDone} />
      </OnlineStatusProvider>
    </NextIntlClientProvider>,
  );
  return onDone;
}

describe("ConsentForm", () => {
  it("needs both boxes, lets you read each text in place, then accepts", async () => {
    const user = userEvent.setup();
    rpc.acceptLegal.mockResolvedValue({ ok: true, data: { version: LEGAL_VERSION } });
    const onDone = renderConsent();

    await user.click(screen.getByRole("button", { name: "Accept and continue" }));
    expect(rpc.acceptLegal).not.toHaveBeenCalled();
    expect(screen.getByText("Check both boxes to continue.")).toBeTruthy();

    const read = screen.getByRole("button", { name: "Read the Terms" });
    expect(read.getAttribute("aria-expanded")).toBe("false");
    await user.click(read);
    expect(screen.getByRole("region", { name: "Terms of Use text" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Hide" }).getAttribute("aria-expanded")).toBe("true");

    await user.click(screen.getByRole("checkbox", { name: "I accept the Terms" }));
    await user.click(screen.getByRole("checkbox", { name: "I accept the Privacy Policy" }));
    await user.click(screen.getByRole("button", { name: "Accept and continue" }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(rpc.acceptLegal).toHaveBeenCalledWith({}, { p_accept_terms: true, p_accept_privacy: true });
  });

  it("shows the server's error and stays open", async () => {
    const user = userEvent.setup();
    rpc.acceptLegal.mockResolvedValue({ ok: false, kind: "business", code: "PROFILE_INCOMPLETE", details: {} });
    const onDone = renderConsent();
    await user.click(screen.getByRole("checkbox", { name: "I accept the Terms" }));
    await user.click(screen.getByRole("checkbox", { name: "I accept the Privacy Policy" }));
    await user.click(screen.getByRole("button", { name: "Accept and continue" }));
    expect((await screen.findByRole("alert")).textContent).toBe(en.errors.rpc.PROFILE_INCOMPLETE);
    expect(onDone).not.toHaveBeenCalled();
  });
});
