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
import { OPEN_ENDED_DAYS, parseTimeRules, startBounds, startDays, startWindow, type StartDay } from "@/lib/slot/create-time";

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
  time: parseTimeRules({ min_lead_hours: 3, max_lead_hours: 72 }, { min_lead_hours: 6 }, 90),
};
const drink: CreateCategory = {
  code: "dining_drink",
  label: "Chimaek & BBQ",
  allowedVenueTypes: ["restaurant", "bar"],
  requiresPartnerVenue: true,
  allowNonPartnerVenue: false,
  time: parseTimeRules({ min_lead_hours: 3, max_lead_hours: 72 }, {}, 120),
};
const tour: CreateCategory = {
  code: "tour_palace",
  label: "Palace Walk",
  allowedVenueTypes: ["palace"],
  requiresPartnerVenue: false,
  allowNonPartnerVenue: false,
  time: parseTimeRules({ min_lead_hours: 6, max_lead_hours: 168, latest_end_local: "17:30" }, {}, 120),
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
  { requestId: "r1", categoryCode: "dining_meal", venueId: "curated-approved", start: "2026-12-19T09:00:00Z", end: "2026-12-19T12:00:00Z", partyMax: 4 },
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

// 2026-12-18 14:10 (Asia/Seoul)
const NOW = new Date("2026-12-18T05:10:00Z");
/** "2026-12-18 17:30" 같은 서울 시각 문자열로 */
const seoul = (d: Date) => new Date(d.getTime() + 9 * 3_600_000).toISOString().slice(0, 16).replace("T", " ");
const allowedTimes = (days: StartDay[]) => days.flatMap((d) => d.times.filter((x) => x.allowed).map((x) => seoul(x.start)));
const find = (id: string) => venues.find((v) => v.id === id)!;

describe("start time range", () => {
  it("allows partner dining starts only from 3 hours to 72 hours ahead, in 30-minute steps", () => {
    const days = startDays(startWindow(meal, find("partner-restaurant"), approvals, NOW));
    expect(days.map((d) => d.key)).toEqual(["2026-12-18", "2026-12-19", "2026-12-20", "2026-12-21"]);
    const times = allowedTimes(days);
    expect(times[0]).toBe("2026-12-18 17:30");
    expect(times.at(-1)).toBe("2026-12-21 14:00");
    expect(times).not.toContain("2026-12-18 17:00");
    expect(times).not.toContain("2026-12-21 14:30");
    expect(days[0]!.times).toHaveLength(48);
    expect(new Set(times.map((t) => t.slice(-2)))).toEqual(new Set(["00", "30"]));
  });

  it("follows the category rules values, so changing them changes the range", () => {
    const changed = { ...meal, time: parseTimeRules({ min_lead_hours: 1, max_lead_hours: 24 }, { min_lead_hours: 6 }, 90) };
    const bounds = startBounds(startDays(startWindow(changed, find("partner-restaurant"), approvals, NOW)))!;
    expect(seoul(bounds.first)).toBe("2026-12-18 15:30");
    expect(seoul(bounds.last)).toBe("2026-12-19 14:00");
  });

  it("uses the non-partner lead time and keeps an approved request inside its window", () => {
    // 승인 시간대 18:00~21:00, 모임 길이 90분이면 18:00~19:30 시작만 된다
    const days = startDays(startWindow(meal, find("curated-approved"), approvals, NOW));
    expect(days.map((d) => d.key)).toEqual(["2026-12-19"]);
    expect(allowedTimes(days)).toEqual(["2026-12-19 18:00", "2026-12-19 18:30", "2026-12-19 19:00", "2026-12-19 19:30"]);
    const all = days[0]!.times.map((x) => [seoul(x.start), x.allowed]);
    expect(all).toContainEqual(["2026-12-19 17:30", false]);
    expect(all).toContainEqual(["2026-12-19 20:00", false]);
  });

  it("does not limit a standing-approval place to a request window, but uses the non-partner lead time", () => {
    const standing = { ...find("curated-approved"), standingApproval: true };
    const first = startBounds(startDays(startWindow(meal, standing, approvals, NOW)))!.first;
    expect(seoul(first)).toBe("2026-12-18 20:30");
  });

  it("keeps the end before latest_end_local (Asia/Seoul)", () => {
    const times = allowedTimes(startDays(startWindow(tour, find("curated-palace"), [], NOW)));
    expect(times).toContain("2026-12-19 15:30");
    expect(times).not.toContain("2026-12-19 16:00");
  });

  it("shows a bounded list of days when the category has no max lead time", () => {
    const open = { ...meal, time: parseTimeRules({}, {}, 90) };
    const days = startDays(startWindow(open, find("partner-restaurant"), [], NOW));
    expect(days).toHaveLength(OPEN_ENDED_DAYS + 1);
    expect(allowedTimes(days)[0]).toBe("2026-12-18 14:30");
  });

  it("ignores malformed rules instead of guessing values", () => {
    expect(parseTimeRules("oops", { min_lead_hours: "6" }, 90)).toEqual({
      minLeadHours: null,
      maxLeadHours: null,
      latestEndLocal: null,
      nonPartnerMinLeadHours: null,
      durationMin: 90,
    });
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

  describe("step 3", () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(NOW);
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    async function toTime(user: ReturnType<typeof userEvent.setup>, place: RegExp, tab = 0) {
      await user.click(screen.getByRole("radio", { name: "Korean Meal" }));
      await user.click(screen.getByRole("button", { name: "Next" }));
      await user.click(within(screen.getByTestId("venue-tabs")).getAllByRole("tab")[tab]!);
      await user.click(screen.getByRole("radio", { name: place }));
      await user.click(screen.getByRole("button", { name: "Next" }));
    }

    it("lets you pick only allowed Seoul times, then moves on", async () => {
      renderWizard();
      const user = userEvent.setup();
      await toTime(user, /partner-restaurant/);
      expect(screen.getByText("Step 3 of 5")).toBeTruthy();
      expect(screen.getAllByText("Seoul time")).toHaveLength(1);
      expect(screen.getByTestId("start-range").textContent).toBe("Start between Today 17:30 and Mon, Dec 21 14:00.");
      expect(within(screen.getByTestId("start-days")).getAllByRole("radio").map((r) => r.parentElement?.textContent)).toEqual([
        "Today",
        "Tomorrow",
        "Sun, Dec 20",
        "Mon, Dec 21",
      ]);

      const select = screen.getByRole("combobox", { name: "Start time" }) as HTMLSelectElement;
      const option = (label: string) => within(select).getByRole("option", { name: label }) as HTMLOptionElement;
      expect(option("17:00").disabled).toBe(true);
      expect(option("17:30").disabled).toBe(false);
      expect(screen.getByRole("button", { name: "Next" }).getAttribute("aria-disabled")).toBe("true");

      await user.selectOptions(select, option("19:00"));
      expect(screen.getByRole("button", { name: "Next" }).getAttribute("aria-disabled")).toBeNull();

      // 다른 날짜에서도 그 시각이 되면 유지, 상한을 넘는 시각은 비활성
      await user.click(screen.getByRole("radio", { name: "Mon, Dec 21" }));
      expect(option("14:00").disabled).toBe(false);
      expect(option("14:30").disabled).toBe(true);
      expect(select.value).toBe("");

      await user.click(screen.getByRole("radio", { name: "Today" }));
      await user.selectOptions(select, option("19:00"));
      await user.click(screen.getByRole("button", { name: "Next" }));
      expect(screen.getByText("Step 4 of 5")).toBeTruthy();
      expect(screen.getByRole("heading", { name: "Who can join?" })).toBeTruthy();

      // 뒤로 오면 고른 시간이 남아 있다
      await user.click(screen.getByRole("button", { name: "Back" }));
      expect((screen.getByRole("combobox", { name: "Start time" }) as HTMLSelectElement).value).toBe(
        "2026-12-18T10:00:00.000Z",
      );
    });

    it("keeps an approved request place inside the approved window", async () => {
      renderWizard();
      const user = userEvent.setup();
      await toTime(user, /curated-approved/, 1);
      expect(screen.getByTestId("approved-window").textContent).toBe(
        "The restaurant approved Tomorrow 18:00 to 21:00, up to 4 people. Pick a start time in that window.",
      );
      const select = screen.getByRole("combobox", { name: "Start time" });
      const enabled = within(select)
        .getAllByRole("option")
        .filter((o) => !(o as HTMLOptionElement).disabled)
        .map((o) => o.textContent);
      expect(enabled).toEqual(["18:00", "18:30", "19:00", "19:30"]);
    });

    it("says so when no start time is left for the place", async () => {
      vi.setSystemTime(new Date("2026-12-19T09:00:00Z"));
      renderWizard();
      const user = userEvent.setup();
      await toTime(user, /curated-approved/, 1);
      expect(screen.getByTestId("no-times").textContent).toBe(en.createSlot.time.none);
      expect(screen.getByRole("button", { name: "Next" }).getAttribute("aria-disabled")).toBe("true");
    });
  });
});
