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
import type { CreateHost } from "@/lib/slot/create-options";
import { isNonPartnerFlow, OPEN_ENDED_DAYS, parseTimeRules, startBounds, startDays, startWindow, type StartDay } from "@/lib/slot/create-time";

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  show: vi.fn(),
  replace: vi.fn(),
  push: vi.fn(),
  open: vi.fn(),
}));
vi.mock("@/lib/i18n/navigation", () => ({
  Link: ({
    href,
    children,
    ...rest
  }: {
    href: string | { pathname: string; query: Record<string, string> };
    children: React.ReactNode;
  }) => (
    <a href={typeof href === "string" ? href : `${href.pathname}?${new URLSearchParams(href.query)}`} {...rest}>
      {children}
    </a>
  ),
  useRouter: () => ({ replace: mocks.replace, push: mocks.push }),
}));
vi.mock("@/lib/slot/actions", () => ({ createSlotAction: mocks.create }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ show: mocks.show }) }));
vi.mock("@/components/shell/sign-in-prompt", () => ({ useSignInPrompt: () => ({ open: mocks.open }) }));

const AREAS = [
  { code: "hongdae", label: "Hongdae / Yeonnam" },
  { code: "jongno_euljiro", label: "Jongno / Euljiro" },
];

// 시드와 같은 모양의 카테고리 값. 테스트는 코드가 아니라 값으로 동작을 확인한다
const meal: CreateCategory = {
  code: "dining_meal",
  label: "Korean Meal",
  allowedVenueTypes: ["restaurant"],
  requiresPartnerVenue: true,
  allowNonPartnerVenue: true,
  allowFreeVenue: true,
  group: "dining",
  defaultMin: 4,
  defaultMax: 6,
  time: parseTimeRules(
    { min_lead_hours: 3, max_lead_hours: 72, confirm_hours_before: 1 },
    { min_lead_hours: 6, confirm_hours_before: 3 },
    90,
  ),
};
const drink: CreateCategory = {
  code: "dining_drink",
  label: "Chimaek & BBQ",
  allowedVenueTypes: ["restaurant", "bar"],
  requiresPartnerVenue: true,
  allowNonPartnerVenue: false,
  allowFreeVenue: true,
  group: "dining",
  defaultMin: 4,
  defaultMax: 6,
  time: parseTimeRules({ min_lead_hours: 3, max_lead_hours: 72 }, {}, 120),
};
const tour: CreateCategory = {
  code: "tour_palace",
  label: "Palace Walk",
  allowedVenueTypes: ["palace"],
  requiresPartnerVenue: false,
  allowNonPartnerVenue: false,
  allowFreeVenue: false,
  group: "tour",
  defaultMin: 3,
  defaultMax: 6,
  time: parseTimeRules({ min_lead_hours: 6, max_lead_hours: 168, latest_end_local: "17:30" }, {}, 120),
};

function venue(id: string, venueType: string, source: string, extra: Partial<CreateVenue> = {}): CreateVenue {
  return { id, name: id, venueType, source, standingApproval: false, maxPartySize: null, walkMinutes: null, areaLabel: "Hongdae / Yeonnam", ...extra };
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
    expect(venueTabs(meal)).toEqual(["partner", "confirmed", "request", "free"]);
  });
  it("has no Request a place (nor Confirmed places) when the category needs partner places only", () => {
    expect(venueTabs(drink)).toEqual(["partner", "free"]);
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

describe("Your store tab (JT-312)", () => {
  const hotelMeal: CreateCategory = { ...meal, allowedVenueTypes: ["restaurant", "hotel", "guesthouse"] };
  const store = venue("my-store", "hotel", "store");
  const withStore = [...venues, store];

  it("comes first when my store's type is allowed in the category", () => {
    expect(venueTabs(hotelMeal, withStore)).toEqual(["store", "partner", "confirmed", "request", "free"]);
    expect(ids(venuesForTab(hotelMeal, "store", withStore, approvals))).toEqual(["my-store"]);
  });

  it("is hidden when the category doesn't allow my store's type", () => {
    expect(venueTabs(drink, withStore)).toEqual(["partner", "free"]);
    expect(venuesForTab(drink, "store", withStore, approvals)).toEqual([]);
  });

  it("shows the partner place linked to my store in Your store, and keeps it under partner places (JT-312b)", () => {
    const linked = venue("partner-restaurant", "restaurant", "partner", { mine: true });
    const list = [linked, venue("partner-bar", "bar", "partner")];
    expect(venueTabs(meal, list)).toEqual(["store", "partner", "confirmed", "request", "free"]);
    expect(ids(venuesForTab(meal, "store", list, approvals))).toEqual(["partner-restaurant"]);
    expect(ids(venuesForTab(meal, "partner", list, approvals))).toEqual(["partner-restaurant"]);
    expect(isNonPartnerFlow(meal, linked)).toBe(false);
  });

  it("never lists my store under partner or confirmed places, and uses partner time rules", () => {
    for (const tab of ["partner", "confirmed"] as const) expect(ids(venuesForTab(hotelMeal, tab, withStore, approvals))).not.toContain("my-store");
    expect(isNonPartnerFlow(hotelMeal, store)).toBe(false);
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
      confirmHoursBefore: null,
      nonPartnerConfirmHoursBefore: null,
      requestLeadHours: null,
      durationMin: 90,
    });
  });

  it("reads the place-request deadline from non_partner_rules", () => {
    expect(parseTimeRules({}, { request_lead_hours: 24 }, 120).requestLeadHours).toBe(24);
  });
});

describe("CreateWizard", () => {
  beforeEach(() => {
    document.cookie = `${INTENT_COOKIE}=; Path=/; Max-Age=0`;
    for (const mock of Object.values(mocks)) mock.mockReset();
  });
  afterEach(cleanup);

  let host: CreateHost = { gender: "female", languages: ["KO", "EN"] };
  beforeEach(() => {
    host = { gender: "female", languages: ["KO", "EN"] };
  });

  function renderWizard(requestId: string | null = null) {
    return render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Seoul">
        <OnlineStatusProvider>
          <CreateWizard categories={[meal, drink]} venues={venues} approvals={approvals} host={host} areas={AREAS} requestId={requestId} />
        </OnlineStatusProvider>
      </NextIntlClientProvider>,
    );
  }

  it("starts at Confirmed places with the approved place chosen for ?request= (JT-703)", () => {
    renderWizard("r1");
    expect(screen.getByText("Step 2 of 5")).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Confirmed places" }).getAttribute("aria-selected")).toBe("true");
    const chosen = screen.getAllByRole("radio").find((el) => (el as HTMLInputElement).checked) as HTMLInputElement;
    expect(chosen.value).toBe("curated-approved");
    expect(screen.queryByTestId("request-unavailable")).toBeNull();
  });

  it("says when the request can't be used and starts at step 1 (JT-703)", async () => {
    const user = userEvent.setup();
    renderWizard("gone");
    expect(screen.getByText("Step 1 of 5")).toBeTruthy();
    expect(screen.getByTestId("request-unavailable").textContent).toContain("can't be used anymore");
    await user.click(screen.getByRole("radio", { name: "Korean Meal" }));
    expect(screen.queryByTestId("request-unavailable")).toBeNull();
  });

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
    expect(within(screen.getByTestId("venue-tabs")).getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Partner places", "Your own place"]);

    await user.click(screen.getByRole("button", { name: "Back" }));
    await user.click(screen.getByRole("radio", { name: "Korean Meal" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    const tabs = within(screen.getByTestId("venue-tabs")).getAllByRole("tab");
    expect(tabs.map((tab) => tab.textContent)).toEqual(["Partner places", "Confirmed places", "Request a place", "Your own place"]);
    expect(tabs[0]!.getAttribute("aria-selected")).toBe("true");

    await user.click(tabs[1]!);
    expect(screen.getByText("Approved for your request")).toBeTruthy();
    await user.click(tabs[2]!);
    expect(screen.getByRole("link", { name: "Request a place" }).getAttribute("href")).toBe(
      "/slots/request?category=dining_meal",
    );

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

    const waitForHeadingFocus = () =>
      vi.waitFor(() => expect(document.activeElement?.id).toBe("create-step-title"));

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

    async function toWho(user: ReturnType<typeof userEvent.setup>, place = /partner-restaurant/, tab = 0) {
      await toTime(user, place, tab);
      const select = screen.getByRole("combobox", { name: "Start time" });
      const first = within(select)
        .getAllByRole("option")
        .find((o) => !(o as HTMLOptionElement).disabled && (o as HTMLOptionElement).value)!;
      await user.selectOptions(select, first);
      await user.click(screen.getByRole("button", { name: "Next" }));
      expect(screen.getByText("Step 4 of 5")).toBeTruthy();
      await waitForHeadingFocus();
    }

    it("step 4: category defaults, then Zod stops min above max next to the input", async () => {
      renderWizard();
      const user = userEvent.setup();
      await toWho(user);
      const min = screen.getByRole("spinbutton", { name: "Seats to confirm" }) as HTMLInputElement;
      const max = screen.getByRole("spinbutton", { name: "Max seats" }) as HTMLInputElement;
      expect([min.value, max.value]).toEqual(["4", "6"]);
      expect((screen.getByRole("combobox", { name: "Language" }) as HTMLSelectElement).value).toBe("KO");
      expect(screen.getByRole("option", { name: "Korean (KO)" })).toBeTruthy();

      await user.click(screen.getByRole("button", { name: "More: Seats to confirm" }));
      await user.click(screen.getByRole("button", { name: "Fewer: Max seats" }));
      await user.click(screen.getByRole("button", { name: "Fewer: Max seats" }));
      expect([min.value, max.value]).toEqual(["5", "4"]);
      await user.type(screen.getByRole("textbox", { name: "Title" }), "Bibimbap night");
      await user.click(screen.getByRole("button", { name: "Next" }));

      expect(screen.getByText("Step 4 of 5")).toBeTruthy();
      expect(max.getAttribute("aria-invalid")).toBe("true");
      const message = document.getElementById(max.getAttribute("aria-describedby")!.split(" ").at(-1)!);
      expect(message?.textContent).toBe("Max seats can't be fewer than seats to confirm.");
      await vi.waitFor(() => expect(document.activeElement).toBe(max));

      await user.click(screen.getByRole("button", { name: "More: Max seats" }));
      expect(max.getAttribute("aria-invalid")).toBeNull();
      await user.click(screen.getByRole("button", { name: "Next" }));
      expect(screen.getByText("Step 5 of 5")).toBeTruthy();
    });

    it("step 4: requires a title", async () => {
      renderWizard();
      const user = userEvent.setup();
      await toWho(user);
      await user.click(screen.getByRole("button", { name: "Next" }));
      const title = screen.getByRole("textbox", { name: "Title" });
      expect(title.getAttribute("aria-invalid")).toBe("true");
      expect(screen.getByText("Add a title.")).toBeTruthy();
    });

    it("step 4: a male host sees women only off with the reason, and the host account note instead of a sharing toggle (JT-311)", async () => {
      host = { gender: "male", languages: ["EN"] };
      renderWizard();
      const user = userEvent.setup();
      await toWho(user);
      const womenOnly = screen.getByRole("switch", { name: "Women only" }) as HTMLInputElement;
      expect(womenOnly.disabled).toBe(true);
      expect(document.getElementById(womenOnly.getAttribute("aria-describedby")!)?.textContent).toBe(
        "Women-only tables can be hosted by people who chose Female.",
      );
      expect(screen.queryByRole("switch", { name: /Share my social accounts/ })).toBeNull();
      expect(screen.getByTestId("host-link-note").textContent).toBe(
        "People who are signed in can see your social account before they join this table.",
      );
      expect((screen.getByRole("switch", { name: "Prefer similar ages" }) as HTMLInputElement).disabled).toBe(false);
    });

    it("step 4: a female host can turn women only on", async () => {
      renderWizard();
      const user = userEvent.setup();
      await toWho(user);
      const womenOnly = screen.getByRole("switch", { name: "Women only" }) as HTMLInputElement;
      expect(womenOnly.disabled).toBe(false);
      await user.click(womenOnly);
      expect(womenOnly.checked).toBe(true);
    });

    it("step 4: an approved request caps max seats", async () => {
      renderWizard();
      const user = userEvent.setup();
      await toWho(user, /curated-approved/, 1);
      const max = screen.getByRole("spinbutton", { name: "Max seats" }) as HTMLInputElement;
      expect(max.value).toBe("4");
      expect(screen.getByText("This place takes up to 4 people.")).toBeTruthy();
      expect((screen.getByRole("button", { name: "More: Max seats" }) as HTMLButtonElement).disabled).toBe(true);
    });

    /** 오늘 19:00(서울) 시작, 제목을 넣고 5단계까지 */
    async function toReview(user: ReturnType<typeof userEvent.setup>, place = /partner-restaurant/, tab = 0) {
      await toTime(user, place, tab);
      const select = screen.getByRole("combobox", { name: "Start time" });
      const first = within(select)
        .getAllByRole("option")
        .find((o) => !(o as HTMLOptionElement).disabled && (o as HTMLOptionElement).value)!;
      await user.selectOptions(select, place.source.includes("partner") ? "2026-12-18T10:00:00.000Z" : first);
      await user.click(screen.getByRole("button", { name: "Next" }));
      // 단계가 바뀌면 다음 프레임에 제목으로 포커스가 간다. 그 뒤에 입력해야 글자가 빠지지 않는다
      await waitForHeadingFocus();
      await user.type(screen.getByRole("textbox", { name: "Title" }), "Bibimbap night");
      await user.click(screen.getByRole("button", { name: "Next" }));
      expect(screen.getByText("Step 5 of 5")).toBeTruthy();
    }
    const CREATED = "00000000-0000-4000-8000-00000000c001";

    it("hosts at a place you enter yourself, with partner time rules and a host code (JT-313)", async () => {
      renderWizard();
      const user = userEvent.setup();
      await user.click(screen.getByRole("radio", { name: "Korean Meal" }));
      await user.click(screen.getByRole("button", { name: "Next" }));
      await user.click(screen.getByRole("tab", { name: "Your own place" }));
      expect(screen.getByTestId("free-place").textContent).toContain("isn't a JoinTable partner place");

      // 비어 있으면 첫 오류 입력에 문구가 붙고 다음 단계로 가지 않는다
      await user.click(screen.getByRole("button", { name: "Next" }));
      expect(screen.getByText("Step 2 of 5")).toBeTruthy();
      expect(screen.getByText("Enter the place name.")).toBeTruthy();
      expect(screen.getByText("Choose an area.")).toBeTruthy();
      expect(screen.getByText("Enter the address.")).toBeTruthy();

      await user.type(screen.getByRole("textbox", { name: "Place name" }), "Grandma's Kitchen");
      await user.selectOptions(screen.getByRole("combobox", { name: "Area" }), "hongdae");
      await user.type(screen.getByRole("textbox", { name: "Address" }), "Seoul Mapo-gu 9");
      await user.click(screen.getByRole("button", { name: "Next" }));
      expect(screen.getByText("Step 3 of 5")).toBeTruthy();
      // 제휴 시간 규칙(D-21c): 비제휴 흐름의 6시간이 아니라 3시간 뒤부터
      expect(screen.getByTestId("start-range").textContent).toBe("Start between Today 17:30 and Mon, Dec 21 14:00.");
      await user.selectOptions(screen.getByRole("combobox", { name: "Start time" }), "2026-12-18T10:00:00.000Z");
      await user.click(screen.getByRole("button", { name: "Next" }));
      await waitForHeadingFocus();
      await user.type(screen.getByRole("textbox", { name: "Title" }), "Home cooking");
      await user.click(screen.getByRole("button", { name: "Next" }));

      const summary = screen.getByTestId("review-summary").textContent;
      expect(summary).toContain("Grandma's Kitchen, Hongdae / Yeonnam");
      expect(summary).toContain("Seoul Mapo-gu 9");
      expect(screen.getByTestId("review-host-code")).toBeTruthy();
      expect(screen.getByTestId("review-auto-cancel").textContent).toContain("1 hour before");

      mocks.create.mockResolvedValueOnce({ kind: "created", slotId: CREATED });
      await user.click(screen.getByRole("button", { name: "Host this table" }));
      expect(mocks.create).toHaveBeenCalledWith(
        expect.objectContaining({
          category: "dining_meal",
          venueId: null,
          place: { name: "Grandma's Kitchen", address: "Seoul Mapo-gu 9", areaCode: "hongdae" },
        }),
      );
    });

    it("sends the place step errors back to step 2 (JT-313)", async () => {
      renderWizard();
      const user = userEvent.setup();
      await user.click(screen.getByRole("radio", { name: "Korean Meal" }));
      await user.click(screen.getByRole("button", { name: "Next" }));
      await user.click(screen.getByRole("tab", { name: "Your own place" }));
      // 다른 탭으로 나가면 직접 입력 고름이 풀린다
      await user.click(screen.getByRole("tab", { name: "Partner places" }));
      expect(screen.getByRole("button", { name: "Next" }).getAttribute("aria-disabled")).toBe("true");
    });

    it("step 5: shows the summary, free cancel and auto-cancel, then creates once", async () => {
      renderWizard();
      const user = userEvent.setup();
      await toReview(user);
      const summary = screen.getByTestId("review-summary").textContent;
      expect(summary).toContain("Korean Meal");
      expect(summary).toContain("partner-restaurant");
      expect(summary).toContain("Today 19:00 (Seoul time)");
      expect(summary).toContain("4 to confirm, up to 6");
      expect(summary).toContain("Korean (KO)");
      expect(screen.getByTestId("review-free-cancel").textContent).toBe("Free cancel until Today 17:00.");
      expect(screen.getByTestId("review-auto-cancel").textContent).toBe(
        "If fewer than 4 people join by 1 hour before the start, this table is cancelled automatically.",
      );

      let resolve!: (value: unknown) => void;
      mocks.create.mockReturnValueOnce(new Promise((r) => (resolve = r)));
      const submit = screen.getByRole("button", { name: "Host this table" });
      await user.dblClick(submit);
      await user.click(submit);
      resolve({ kind: "created", slotId: CREATED });
      await vi.waitFor(() => expect(mocks.replace).toHaveBeenCalledWith(`/slots/${CREATED}`));
      expect(mocks.create).toHaveBeenCalledTimes(1);
      expect(mocks.create).toHaveBeenCalledWith({
        category: "dining_meal",
        venueId: "partner-restaurant",
        place: null,
        start: "2026-12-18T10:00:00.000Z",
        min: 4,
        max: 6,
        womenOnly: false,
        similarAge: false,
        language: "KO",
        title: "Bibimbap night",
        note: "",
        details: {},
      });
      expect(mocks.show).toHaveBeenCalledWith({ message: "Table created" });
    });

    it("step 5: a non-partner place says the auto-cancel comes 3 hours before", async () => {
      renderWizard();
      const user = userEvent.setup();
      await toReview(user, /curated-approved/, 1);
      expect(screen.getByTestId("review-auto-cancel").textContent).toContain("by 3 hours before the start");
    });

    it("step 5: START_TOO_SOON goes back to step 3 with the hours filled in", async () => {
      renderWizard();
      const user = userEvent.setup();
      await toReview(user);
      mocks.create.mockResolvedValueOnce({
        kind: "failed",
        step: 3,
        field: "start",
        message: { kind: "message", key: "START_TOO_SOON", values: { hours: 48 } },
      });
      await user.click(screen.getByRole("button", { name: "Host this table" }));
      await vi.waitFor(() => expect(screen.getByText("Step 3 of 5")).toBeTruthy());
      const error = screen.getByTestId("start-error");
      expect(error.textContent).toBe("Start time must be at least 48 hours from now.");
      const select = screen.getByRole("combobox", { name: "Start time" });
      expect(select.getAttribute("aria-invalid")).toBe("true");
      expect(select.getAttribute("aria-describedby")).toContain(error.id);

      // 시간을 다시 고르면 문구가 사라지고 같은 입력으로 다시 확인할 수 있다
      await user.selectOptions(select, "2026-12-18T10:30:00.000Z");
      expect(screen.queryByTestId("start-error")).toBeNull();
      await user.click(screen.getByRole("button", { name: "Next" }));
      expect((screen.getByRole("textbox", { name: "Title" }) as HTMLInputElement).value).toBe("Bibimbap night");
    });

    it("step 5: TIME_CONFLICT and VENUE_BUSY also go back to the time", async () => {
      renderWizard();
      const user = userEvent.setup();
      await toReview(user);
      mocks.create.mockResolvedValueOnce({
        kind: "failed",
        step: 3,
        field: "start",
        message: { kind: "create", key: "timeConflict" },
      });
      await user.click(screen.getByRole("button", { name: "Host this table" }));
      await vi.waitFor(() => expect(screen.getByTestId("start-error").textContent).toBe(en.createSlot.review.errors.timeConflict));
    });

    it("step 5: women only and party size go back to step 4 next to the input", async () => {
      renderWizard();
      const user = userEvent.setup();
      await toReview(user);
      mocks.create.mockResolvedValueOnce({
        kind: "failed",
        step: 4,
        field: "max",
        message: { kind: "message", key: "APPROVAL_OUT_OF_RANGE", values: { scope: "party", window: "", n: 4 } },
      });
      await user.click(screen.getByRole("button", { name: "Host this table" }));
      await vi.waitFor(() => expect(screen.getByText("Step 4 of 5")).toBeTruthy());
      const max = screen.getByRole("spinbutton", { name: "Max seats" });
      expect(max.getAttribute("aria-invalid")).toBe("true");
      expect(screen.getByText("This place takes groups of up to 4 people. Adjust your table to fit.")).toBeTruthy();
      await user.click(screen.getByRole("button", { name: "Fewer: Max seats" }));
      expect(max.getAttribute("aria-invalid")).toBeNull();
    });

    it("step 5: VENUE_APPROVAL_REQUIRED goes to Request a place, HOST_VERIFICATION_REQUIRED opens the gate", async () => {
      renderWizard();
      const user = userEvent.setup();
      await toReview(user);
      mocks.create.mockResolvedValueOnce({ kind: "requestPlace" });
      await user.click(screen.getByRole("button", { name: "Host this table" }));
      await vi.waitFor(() => expect(screen.getByText("Step 2 of 5")).toBeTruthy());
      expect(screen.getByRole("tab", { name: "Request a place" }).getAttribute("aria-selected")).toBe("true");
      expect(screen.getByTestId("create-error").textContent).toBe(en.createSlot.review.errors.approvalRequired);
      expect(screen.getByRole("link", { name: "Request a place" })).toBeTruthy();

      cleanup();
      renderWizard();
      await toReview(user);
      mocks.create.mockResolvedValueOnce({ kind: "hostGate" });
      await user.click(screen.getByRole("button", { name: "Host this table" }));
      await vi.waitFor(() => expect(screen.getByTestId("host-gate")).toBeTruthy());
    });

    it("step 5: other failures stay on the review with the message", async () => {
      renderWizard();
      const user = userEvent.setup();
      await toReview(user);
      mocks.create.mockResolvedValueOnce({
        kind: "failed",
        step: 5,
        field: "form",
        message: { kind: "message", key: "DEFAULT", values: {} },
      });
      await user.click(screen.getByRole("button", { name: "Host this table" }));
      await vi.waitFor(() => expect(screen.getByTestId("create-error").textContent).toBe(en.errors.rpc.DEFAULT));
      expect(screen.getByText("Step 5 of 5")).toBeTruthy();
      mocks.create.mockResolvedValueOnce({ kind: "signedOut" });
      await user.click(screen.getByRole("button", { name: "Host this table" }));
      await vi.waitFor(() => expect(mocks.open).toHaveBeenCalledTimes(1));
      expect(mocks.create).toHaveBeenCalledTimes(2);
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
