// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import * as React from "react";
import { afterEach, describe, expect, it } from "vitest";
import en from "../messages/en.json";
import ko from "../messages/ko.json";
import { OnlineStatusProvider } from "@/components/shell/online-status";
import { ProfileChip } from "@/components/slot/profile-chip";
import { TrustBadge } from "@/components/slot/trust-badge";
import { VenueBadge } from "@/components/slot/venue-badge";
import { WomenOnlyTag } from "@/components/slot/women-only-tag";

afterEach(cleanup);

function renderIntl(ui: React.ReactElement, locale: "en" | "ko" = "en") {
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === "en" ? en : ko} timeZone="Asia/Seoul">
      <OnlineStatusProvider>{ui}</OnlineStatusProvider>
    </NextIntlClientProvider>,
  );
}

describe("ProfileChip", () => {
  it("shows the country code as text next to the flag, plus name, age, gender and visits", () => {
    renderIntl(<ProfileChip firstName="Anna" nationality="US" ageGroup="30s" gender="female" verifiedVisits={4} />);
    const chip = document.querySelector('[data-slot="profile-chip"]')!;
    // 국기가 안 그려져도 코드가 글자로 남는다
    expect(screen.getByTestId("country-code").textContent).toBe("US");
    expect(chip.textContent).toContain("🇺🇸");
    expect(chip.textContent).toContain("Anna");
    expect(chip.textContent).toContain("30s");
    expect(chip.textContent).toContain("4 verified visits");
    // 보조기기용 이름
    expect(chip.textContent).toContain("United States");
    expect(chip.textContent).toContain("Female");
    expect(chip.querySelector("svg")).toBeTruthy();
  });

  it("uses Korean labels", () => {
    renderIntl(<ProfileChip firstName="Min" nationality="KR" ageGroup="50s+" gender="male" verifiedVisits={1} />, "ko");
    const text = document.querySelector('[data-slot="profile-chip"]')!.textContent;
    expect(text).toContain("50대 이상");
    expect(text).toContain("방문 인증 1회");
    expect(text).toContain("대한민국");
    expect(text).toContain("남성");
  });

  it("omits what is missing and never shows an icon for undisclosed", () => {
    renderIntl(<ProfileChip firstName={null} nationality={null} ageGroup={null} gender="undisclosed" />);
    const chip = document.querySelector('[data-slot="profile-chip"]')!;
    expect(chip.textContent).toBe("Traveler");
    expect(chip.querySelector("svg")).toBeNull();
  });

  it("ignores malformed country values", () => {
    renderIntl(<ProfileChip firstName="A" nationality="usa" ageGroup="30s" gender="male" />);
    expect(screen.queryByTestId("country-code")).toBeNull();
  });

  it("singular visit", () => {
    renderIntl(<ProfileChip firstName="A" nationality="US" ageGroup="30s" gender="male" verifiedVisits={1} />);
    expect(document.querySelector('[data-slot="profile-chip"]')!.textContent).toContain("1 verified visit");
  });
});

describe("TrustBadge", () => {
  it("opens a sheet explaining what was checked, in Korean", async () => {
    const user = userEvent.setup();
    renderIntl(<TrustBadge kind="account" />, "ko");
    await user.click(screen.getByRole("button", { name: "계정 인증" }));
    const dialog = await screen.findByRole("dialog", { name: "계정 인증" });
    expect(dialog.textContent).toContain("계정이 본인 소유임을 확인했어요. 안전을 보장하는 것은 아니에요.");
  });

  it("ID badge explains the identity check without promising safety", async () => {
    const user = userEvent.setup();
    renderIntl(<TrustBadge kind="id" />);
    await user.click(screen.getByRole("button", { name: "ID verified" }));
    const dialog = await screen.findByRole("dialog", { name: "ID verified" });
    expect(dialog.textContent).toContain("It doesn't guarantee safety.");
  });
  it("unverified host badge is neutral and asks guests to check the account (D-21)", async () => {
    const user = userEvent.setup();
    renderIntl(<TrustBadge kind="unverified" />, "ko");
    const badge = document.querySelector('[data-slot="trust-badge"]')!;
    expect(badge.getAttribute("data-kind")).toBe("unverified");
    expect(badge.querySelector("span")!.className).toContain("bg-surface-sunken");
    await user.click(screen.getByRole("button", { name: "계정 미확인" }));
    const dialog = await screen.findByRole("dialog", { name: "계정 미확인" });
    expect(dialog.textContent).toContain("참여하기 전에 계정을 열어 보세요.");
  });
});

describe("VenueBadge", () => {
  it("store: Host's store, sunken with the Store icon (JT-312)", () => {
    renderIntl(<VenueBadge source="store" />);
    const badge = document.querySelector('[data-slot="venue-badge"]')!;
    expect(badge.textContent).toBe("Host's store");
    expect(badge.className).toContain("bg-surface-sunken");
    expect(badge.querySelector("svg")!.getAttribute("class")).toContain("lucide-store");
  });

  it("curated: Checked with the venue, indigo with BadgeCheck, no safety wording", () => {
    renderIntl(<VenueBadge source="curated" />);
    const badge = document.querySelector('[data-slot="venue-badge"]')!;
    expect(badge.textContent).toBe("Checked with the venue");
    expect(badge.className).toContain("bg-indigo-100");
    expect(badge.className).toContain("text-indigo-600");
    expect(badge.querySelector("svg")!.getAttribute("class")).toContain("lucide-badge-check");
    for (const locale of [en, ko]) {
      expect(JSON.stringify(locale.badges.venue)).not.toMatch(/safe|안전/i);
    }
  });

  it("partner: JoinTable partner with Handshake", () => {
    renderIntl(<VenueBadge source="partner" />);
    const badge = document.querySelector('[data-slot="venue-badge"]')!;
    expect(badge.textContent).toBe("JoinTable partner");
    expect(badge.querySelector("svg")!.getAttribute("class")).toContain("lucide-handshake");
  });

  it("marks a place the host entered as not a partner place (JT-313)", () => {
    renderIntl(<VenueBadge source="user_added" />);
    const badge = document.querySelector('[data-slot="venue-badge"]')!;
    expect(badge.textContent).toBe("Not a partner place");
    expect(badge.getAttribute("data-source")).toBe("user_added");
    expect(badge.querySelector("svg")!.getAttribute("class")).toContain("lucide-map-pinned");
  });

  it.each([null, undefined, "public"])("draws nothing for %s", (source) => {
    renderIntl(<VenueBadge source={source} />);
    expect(document.querySelector('[data-slot="venue-badge"]')).toBeNull();
  });
});

describe("WomenOnlyTag", () => {
  it("is plum with ShieldCheck", () => {
    renderIntl(<WomenOnlyTag />, "ko");
    const tag = document.querySelector('[data-slot="women-only-tag"]')!;
    expect(tag.textContent).toBe("여성 전용");
    expect(tag.className).toContain("bg-plum-100");
    expect(tag.querySelector("svg")!.getAttribute("class")).toContain("lucide-shield-check");
  });
});
