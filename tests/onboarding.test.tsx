// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../messages/en.json";
import ko from "../messages/ko.json";
import { OnboardingForm } from "@/components/onboarding/onboarding-form";
import { OnlineStatusProvider } from "@/components/shell/online-status";
import { COUNTRY_CODES, countryList, flagEmoji, matchesCountry } from "@/lib/onboarding/countries";
import { accountDisplayName } from "@/lib/profile/display-name";
import { onboardingSchema, toCompleteOnboardingArgs } from "@/lib/onboarding/schema";

const auth = vi.hoisted(() => ({ metadata: {} as Record<string, unknown> }));
const rpc = vi.hoisted(() => ({ completeOnboarding: vi.fn(), upsertSocialLink: vi.fn() }));
vi.mock("@/lib/rpc/user", () => rpc);
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({
    auth: { getSession: async () => ({ data: { session: { user: { user_metadata: auth.metadata } } } }) },
  }),
}));

const valid = {
  displayName: "Anna Lee",
  nationality: "GB",
  ageGroup: "30s",
  gender: "female",
  languages: ["EN", "KO"],
  adultConfirmed: true,
  acceptTerms: true,
  acceptPrivacy: true,
};

describe("onboarding schema", () => {
  it("accepts a complete profile and maps it to RPC args", () => {
    const parsed = onboardingSchema.parse(valid);
    expect(toCompleteOnboardingArgs(parsed)).toEqual({
      p_nationality: "GB",
      p_age_group: "30s",
      p_gender: "female",
      p_languages: ["EN", "KO"],
      p_adult_confirmed: true,
      p_accept_terms: true,
      p_accept_privacy: true,
      p_display_name: "Anna Lee",
    });
  });

  it.each([
    ["blank name", { displayName: "  " }],
    ["name over 30 characters", { displayName: "a".repeat(31) }],
    ["name with a line break", { displayName: "Anna\nLee" }],
    ["unknown country", { nationality: "UK" }],
    ["lowercase country", { nationality: "gb" }],
    ["age outside the CHECK", { ageGroup: "10s" }],
    ["gender outside the CHECK", { gender: "other" }],
    ["no language", { languages: [] }],
    ["unknown language", { languages: ["XX"] }],
    ["duplicate language", { languages: ["EN", "EN"] }],
    ["adult not confirmed", { adultConfirmed: false }],
    ["terms not accepted", { acceptTerms: false }],
  ])("rejects %s", (_, patch) => {
    expect(onboardingSchema.safeParse({ ...valid, ...patch }).success).toBe(false);
  });
});

describe("accountDisplayName", () => {
  it("uses the sign-in account name with the same clean-up as the sign-up trigger", () => {
    expect(accountDisplayName({ full_name: "  Anna \n Lee ", name: "x" })).toBe("Anna Lee");
    expect(accountDisplayName({ full_name: "", name: "Bo" })).toBe("Bo");
    expect(accountDisplayName({ name: "가".repeat(40) })).toBe("가".repeat(30));
  });

  it("is empty when the account has no name (email code)", () => {
    expect(accountDisplayName({ email: "a@example.test" })).toBe("");
    expect(accountDisplayName(undefined)).toBe("");
    expect(accountDisplayName({ name: 3 })).toBe("");
  });
});

describe("countries", () => {
  it("has 249 unique ISO codes with flags", () => {
    expect(new Set(COUNTRY_CODES).size).toBe(249);
    expect(flagEmoji("GB")).toBe("🇬🇧");
    expect(flagEmoji("kr")).toBe("🇰🇷");
  });

  it("searches by localized name or exact code, ignoring accents", () => {
    const enList = countryList("en");
    const gb = enList.find((c) => c.code === "GB")!;
    expect(gb.name).toBe("United Kingdom");
    expect(matchesCountry(gb, "united k")).toBe(true);
    expect(matchesCountry(gb, "gb")).toBe(true);
    expect(matchesCountry(gb, "fr")).toBe(false);
    const ci = enList.find((c) => c.code === "CI")!;
    expect(matchesCountry(ci, "cote")).toBe(true);
    expect(countryList("ko").find((c) => c.code === "GB")!.name).toBe("영국");
  });
});

function renderForm(onComplete = vi.fn(), locale: "en" | "ko" = "en") {
  render(
    <NextIntlClientProvider locale={locale} messages={locale === "en" ? en : ko} timeZone="Asia/Seoul">
      <OnlineStatusProvider>
        <OnboardingForm onComplete={onComplete} />
      </OnlineStatusProvider>
    </NextIntlClientProvider>,
  );
  return onComplete;
}

async function fillAll(user: ReturnType<typeof userEvent.setup>, name: string | null = "Anna Lee") {
  if (name) await user.type(screen.getByRole("textbox", { name: "Name" }), name);
  const country = screen.getByRole("combobox", { name: "Country" });
  await user.click(country);
  await user.type(country, "united kingdom");
  await user.keyboard("{Enter}");
  await user.click(screen.getByRole("radio", { name: "30s" }));
  await user.click(screen.getByRole("radio", { name: "Female" }));
  await user.click(screen.getByRole("button", { name: "English" }));
  await user.click(screen.getByRole("checkbox", { name: "I'm 19 or older" }));
  await user.click(screen.getByRole("checkbox", { name: "I accept the Terms" }));
  await user.click(screen.getByRole("checkbox", { name: "I accept the Privacy Policy" }));
}

describe("OnboardingForm", () => {
  beforeEach(() => {
    rpc.completeOnboarding.mockReset();
    auth.metadata = {};
  });
  afterEach(cleanup);

  it("keeps Continue disabled with a reason until all three boxes are checked", async () => {
    const user = userEvent.setup();
    renderForm();
    const button = screen.getByRole("button", { name: "Continue" });
    const reason = "Check all three boxes to continue.";
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(document.getElementById(button.getAttribute("aria-describedby")!)?.textContent).toBe(reason);

    await user.click(screen.getByRole("checkbox", { name: "I'm 19 or older" }));
    await user.click(screen.getByRole("checkbox", { name: "I accept the Terms" }));
    expect(button.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(button);
    expect(rpc.completeOnboarding).not.toHaveBeenCalled();

    await user.click(screen.getByRole("checkbox", { name: "I accept the Privacy Policy" }));
    expect(button.hasAttribute("aria-disabled")).toBe(false);
    expect(screen.queryByText(reason)).toBeNull();
  });

  it("lets you read the Terms and Privacy Policy inside the sheet without losing your answers", async () => {
    const user = userEvent.setup();
    renderForm();
    await user.click(screen.getByRole("checkbox", { name: "I'm 19 or older" }));
    await user.click(screen.getByRole("button", { name: "Read the Privacy Policy" }));
    const region = screen.getByRole("region", { name: "Privacy Policy text" });
    expect(region.textContent).toContain("What we collect");
    expect(region.getAttribute("tabindex")).toBe("0");
    await user.click(screen.getByRole("button", { name: "Hide" }));
    expect(screen.queryByRole("region", { name: "Privacy Policy text" })).toBeNull();
    expect((screen.getByRole("checkbox", { name: "I'm 19 or older" }) as HTMLInputElement).checked).toBe(true);
  });

  it("shows field errors and does not call the RPC when Zod fails", async () => {
    const user = userEvent.setup();
    renderForm();
    for (const name of ["I'm 19 or older", "I accept the Terms", "I accept the Privacy Policy"]) {
      await user.click(screen.getByRole("checkbox", { name }));
    }
    await user.click(screen.getByRole("button", { name: "Continue" }));
    for (const text of [
      "Enter a name.",
      "Choose your country.",
      "Choose your age group.",
      "Choose one option.",
      "Choose at least one language.",
    ]) {
      expect(screen.getByText(text)).toBeTruthy();
    }
    const country = screen.getByRole("combobox", { name: "Country" });
    expect(country.getAttribute("aria-invalid")).toBe("true");
    expect(document.getElementById(country.getAttribute("aria-describedby")!)?.textContent).toBe(
      "Choose your country.",
    );
    expect(rpc.completeOnboarding).not.toHaveBeenCalled();
  });

  it("sends nationality GB and continues to the social step", async () => {
    rpc.completeOnboarding.mockResolvedValue({ ok: true, data: {} });
    const user = userEvent.setup();
    const onComplete = renderForm();
    await fillAll(user);
    expect(screen.getByTestId("country-selected").textContent).toContain("GB");
    await user.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(onComplete).toHaveBeenCalledWith("completed"));
    expect(rpc.completeOnboarding).toHaveBeenCalledWith(expect.anything(), {
      p_nationality: "GB",
      p_age_group: "30s",
      p_gender: "female",
      p_languages: ["EN"],
      p_adult_confirmed: true,
      p_accept_terms: true,
      p_accept_privacy: true,
      p_display_name: "Anna Lee",
    });
  });

  it("prefills the name from the sign-in account and lets you change it", async () => {
    auth.metadata = { full_name: "Grace Park" };
    rpc.completeOnboarding.mockResolvedValue({ ok: true, data: {} });
    const user = userEvent.setup();
    const onComplete = renderForm();
    const name = screen.getByRole("textbox", { name: "Name" }) as HTMLInputElement;
    await waitFor(() => expect(name.value).toBe("Grace Park"));
    await user.clear(name);
    expect(name.value).toBe("");
    await user.type(name, " Gigi ");
    await fillAll(user, null);
    await user.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(onComplete).toHaveBeenCalledWith("completed"));
    expect(rpc.completeOnboarding.mock.calls[0]![1]).toMatchObject({ p_display_name: "Gigi" });
  });

  it("treats ALREADY_ONBOARDED as done", async () => {
    rpc.completeOnboarding.mockResolvedValue({ ok: false, kind: "business", code: "ALREADY_ONBOARDED", details: {} });
    const user = userEvent.setup();
    const onComplete = renderForm();
    await fillAll(user);
    await user.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(onComplete).toHaveBeenCalledWith("alreadyOnboarded"));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows the mapped message for other failures", async () => {
    rpc.completeOnboarding.mockResolvedValue({ ok: false, kind: "system" });
    const user = userEvent.setup();
    const onComplete = renderForm();
    await fillAll(user);
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect((await screen.findByRole("alert")).textContent).toBe(en.errors.rpc.DEFAULT);
    expect(onComplete).not.toHaveBeenCalled();
  });

  it("country combobox: arrows move, Escape closes the list, typing clears the choice", async () => {
    const user = userEvent.setup();
    renderForm();
    const country = screen.getByRole("combobox", { name: "Country" });
    await user.click(country);
    expect(country.getAttribute("aria-expanded")).toBe("true");
    await user.type(country, "korea");
    const options = screen.getAllByRole("option");
    expect(options.length).toBeGreaterThanOrEqual(2);
    await user.keyboard("{ArrowDown}");
    expect(country.getAttribute("aria-activedescendant")).toBe(options[1]!.id);
    await user.keyboard("{Escape}");
    expect(country.getAttribute("aria-expanded")).toBe("false");
    await user.keyboard("{ArrowDown}{Enter}");
    expect(screen.getByTestId("country-selected")).toBeTruthy();
    await user.type(country, "x");
    expect(screen.queryByTestId("country-selected")).toBeNull();
  });

  it("renders Korean copy", () => {
    renderForm(vi.fn(), "ko");
    expect(screen.getByRole("radio", { name: "50대 이상" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "계속" })).toBeTruthy();
  });
});
