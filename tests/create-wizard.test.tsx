// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../messages/en.json";
import { OnlineStatusProvider } from "@/components/shell/online-status";
import { CreateWizard } from "@/components/slot-new/create-wizard";
import { INTENT_COOKIE, readIntent, saveIntent } from "@/lib/intent";
import {
  sortVenues,
  venueTabs,
  venuesForTab,
  type CreateApproval,
  type CreateCategory,
  type CreateVenue,
} from "@/lib/slot/create-venues";

vi.mock("@/lib/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

// 시드와 같은 모양의 카테고리 값. 테스트는 코드가 아니라 값으로 동작을 확인한다
const meal: CreateCategory = {
  code: "dining_meal",
  label: "Korean Meal",
  allowedVenueTypes: ["restaurant"],
  requiresPartnerVenue: true,
  allowNonPartnerVenue: true,
};
const drink: CreateCategory = {
  code: "dining_drink",
  label: "Chimaek & BBQ",
  allowedVenueTypes: ["restaurant", "bar"],
  requiresPartnerVenue: true,
  allowNonPartnerVenue: false,
};
const tour: CreateCategory = {
  code: "tour_palace",
  label: "Palace Walk",
  allowedVenueTypes: ["palace"],
  requiresPartnerVenue: false,
  allowNonPartnerVenue: false,
};

function venue(id: string, venueType: string, source: string, extra: Partial<CreateVenue> = {}): CreateVenue {
  return { id, name: id, venueType, source, standingApproval: false, walkMinutes: null, areaLabel: "Hongdae / Yeonnam", ...extra };
}
const venues: CreateVenue[] = [
  venue("partner-restaurant", "restaurant", "partner"),
  venue("partner-bar", "bar", "partner"),
  venue("curated-needs-request", "restaurant", "curated"),
  venue("curated-standing", "restaurant", "curated", { standingApproval: true }),
  venue("curated-approved", "restaurant", "curated"),
  venue("curated-palace", "palace", "curated"),
];
const approvals: CreateApproval[] = [
  { requestId: "r1", categoryCode: "dining_meal", venueId: "curated-approved", start: "", end: "", partyMax: 4 },
];
const ids = (list: CreateVenue[]) => list.map((v) => v.id);

describe("venueTabs", () => {
  it("shows all three tabs when the category allows non-partner places", () => {
    expect(venueTabs(meal)).toEqual(["partner", "confirmed", "request"]);
  });
  it("has no Request a place (nor Confirmed places) when the category needs partner places only", () => {
    expect(venueTabs(drink)).toEqual(["partner"]);
  });
  it("keeps Confirmed places without requests when partner places are not required", () => {
    expect(venueTabs(tour)).toEqual(["partner", "confirmed"]);
  });
});

describe("venuesForTab", () => {
  it("never lists places outside allowed_venue_types", () => {
    expect(ids(venuesForTab(meal, "partner", venues, approvals))).toEqual(["partner-restaurant"]);
    expect(ids(venuesForTab(drink, "partner", venues, approvals))).toEqual(["partner-restaurant", "partner-bar"]);
    for (const category of [meal, drink, tour])
      for (const tab of venueTabs(category))
        for (const v of venuesForTab(category, tab, venues, approvals))
          expect(category.allowedVenueTypes).toContain(v.venueType);
  });

  it("lists standing approvals and my approved request places as confirmed places", () => {
    expect(ids(venuesForTab(meal, "confirmed", venues, approvals))).toEqual(["curated-standing", "curated-approved"]);
    // 다른 카테고리의 승인은 쓰지 않는다
    expect(ids(venuesForTab(meal, "confirmed", venues, [{ ...approvals[0]!, categoryCode: "dining_drink" }]))).toEqual([
      "curated-standing",
    ]);
  });

  it("lists no non-partner place for a partner-only category", () => {
    expect(venuesForTab(drink, "confirmed", venues, approvals)).toEqual([]);
  });

  it("lists every curated place of the right type when partner places are not required", () => {
    expect(ids(venuesForTab(tour, "confirmed", venues, approvals))).toEqual(["curated-palace"]);
  });
});

describe("sortVenues", () => {
  it("puts the closest walk first and places without a walk time last", () => {
    const sorted = sortVenues(
      [venue("b", "restaurant", "partner"), venue("far", "restaurant", "partner", { walkMinutes: 12 }), venue("near", "restaurant", "partner", { walkMinutes: 3 }), venue("a", "restaurant", "partner")],
      "en",
    );
    expect(ids(sorted)).toEqual(["near", "far", "a", "b"]);
  });
});

describe("CreateWizard", () => {
  beforeEach(() => {
    document.cookie = `${INTENT_COOKIE}=; Path=/; Max-Age=0`;
  });
  afterEach(cleanup);

  function renderWizard() {
    return render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Seoul">
        <OnlineStatusProvider>
          <CreateWizard categories={[meal, drink]} venues={venues} approvals={approvals} />
        </OnlineStatusProvider>
      </NextIntlClientProvider>,
    );
  }

  it("clears a fulfilled create intent (JT-301)", () => {
    saveIntent({ kind: "create" });
    renderWizard();
    expect(readIntent()).toBeNull();
  });

  it("goes from category to place, with the tabs the category allows", async () => {
    renderWizard();
    const user = userEvent.setup();
    expect(screen.getByText("Step 1 of 5")).toBeTruthy();
    const next = screen.getByRole("button", { name: "Next" });
    expect(next.getAttribute("aria-disabled")).toBe("true");

    await user.click(screen.getByRole("radio", { name: "Chimaek & BBQ" }));
    await user.click(next);
    expect(screen.getByText("Step 2 of 5")).toBeTruthy();
    expect(within(screen.getByTestId("venue-tabs")).getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Partner places"]);

    await user.click(screen.getByRole("button", { name: "Back" }));
    await user.click(screen.getByRole("radio", { name: "Korean Meal" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    const tabs = within(screen.getByTestId("venue-tabs")).getAllByRole("tab");
    expect(tabs.map((tab) => tab.textContent)).toEqual(["Partner places", "Confirmed places", "Request a place"]);
    expect(tabs[0]!.getAttribute("aria-selected")).toBe("true");

    await user.click(tabs[1]!);
    expect(screen.getByText("Approved for your request")).toBeTruthy();
    await user.click(tabs[2]!);
    expect(screen.getByRole("link", { name: "Request a place" }).getAttribute("href")).toBe("/slots/request");

    // 장소를 고르기 전에는 다음으로 갈 수 없다
    await user.click(tabs[0]!);
    expect(screen.getByRole("button", { name: "Next" }).getAttribute("aria-disabled")).toBe("true");
    await user.click(screen.getByRole("radio", { name: /partner-restaurant/ }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("Step 3 of 5")).toBeTruthy();
  });
});
