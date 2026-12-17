// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../messages/en.json";
import { FeedError } from "@/components/feed/feed-error";
import { FeedFilters } from "@/components/feed/feed-filters";
import { HostTableButton } from "@/components/feed/host-table-button";
import { OnlineStatusProvider } from "@/components/shell/online-status";
import { feedQueryString, parseFeedFilters, type FeedFilters as Filters } from "@/lib/feed/filters";
import { dateRange, sortFeed, type SortableSlot } from "@/lib/feed/sort";

const nav = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }));
vi.mock("@/lib/i18n/navigation", () => ({ useRouter: () => nav }));
const auth = vi.hoisted(() => ({ status: "signedOut" as string, open: vi.fn() }));
vi.mock("@/components/shell/auth-status", () => ({
  useAuthStatus: () => auth.status,
  hasSessionCookie: () => false,
}));
vi.mock("@/components/shell/sign-in-prompt", () => ({ useSignInPrompt: () => ({ open: auth.open }) }));

const AT_1830 = "2026-12-20T09:30:00.000Z"; // 서울 18:30
const AT_2000 = "2026-12-20T11:00:00.000Z";

function slot(id: string, startTime: string, joined: number, max = 6, status = "open", min = 4): SortableSlot {
  return { id, startTime, joined, max, min, status };
}

describe("feed sorting", () => {
  it("puts the fuller table first at the same time (A 3/6 before B 1/6)", () => {
    const sorted = sortFeed([slot("b", AT_1830, 1), slot("a", AT_1830, 3)]);
    expect(sorted.map((s) => s.id)).toEqual(["a", "b"]);
  });

  it("puts a full table after the others at the same time", () => {
    const sorted = sortFeed([slot("full", AT_1830, 6, 6, "full"), slot("b", AT_1830, 1), slot("a", AT_1830, 3)]);
    expect(sorted.map((s) => s.id)).toEqual(["a", "b", "full"]);
  });

  it("orders by start time before anything else", () => {
    const sorted = sortFeed([slot("late", AT_2000, 5), slot("full", AT_1830, 6, 6, "full"), slot("early", AT_1830, 0)]);
    expect(sorted.map((s) => s.id)).toEqual(["early", "full", "late"]);
  });

  it("breaks ratio ties by seats still needed, then by id", () => {
    const sorted = sortFeed([slot("z", AT_1830, 2, 4, "open", 4), slot("y", AT_1830, 2, 4, "open", 3), slot("x", AT_1830, 2, 4, "open", 3)]);
    expect(sorted.map((s) => s.id)).toEqual(["x", "y", "z"]);
  });

  it("does not change the input array", () => {
    const input = [slot("b", AT_1830, 1), slot("a", AT_1830, 3)];
    sortFeed(input);
    expect(input.map((s) => s.id)).toEqual(["b", "a"]);
  });
});

describe("date ranges (Asia/Seoul)", () => {
  // 서울 2026-12-20 23:30
  const now = new Date("2026-12-20T14:30:00.000Z");

  it("today runs from now to Seoul midnight", () => {
    expect(dateRange("today", now)).toEqual({ from: now, to: new Date("2026-12-20T15:00:00.000Z") });
  });

  it("tomorrow is the next Seoul calendar day", () => {
    expect(dateRange("tomorrow", now)).toEqual({
      from: new Date("2026-12-20T15:00:00.000Z"),
      to: new Date("2026-12-21T15:00:00.000Z"),
    });
  });

  it("this week covers seven Seoul days including today", () => {
    expect(dateRange("week", now).to).toEqual(new Date("2026-12-26T15:00:00.000Z"));
  });
});

describe("feed filter params", () => {
  it("parses valid values and drops malformed ones", () => {
    expect(
      parseFeedFilters({ group: "tour", cat: "dining_meal", date: "week", women: "1", partner: "yes", area: "Hongdae!" }),
    ).toEqual({ group: "tour", cat: "dining_meal", date: "week", women: true, partner: false, area: undefined });
    expect(parseFeedFilters({ date: "someday", cat: ["dining_drink", "x"] })).toEqual({
      cat: "dining_drink",
      women: false,
      partner: false,
      group: undefined,
      date: undefined,
      area: undefined,
    });
  });

  it("round-trips through the query string and leaves defaults out", () => {
    const filters: Filters = { cat: "dining_meal", date: "today", women: true, partner: false, area: "all" };
    const qs = feedQueryString(filters);
    expect(qs).toBe("?cat=dining_meal&date=today&women=1&area=all");
    expect(parseFeedFilters(Object.fromEntries(new URLSearchParams(qs)))).toEqual({ ...filters, group: undefined });
    expect(feedQueryString({ women: false, partner: false })).toBe("");
  });
});

function renderWithIntl(ui: React.ReactNode) {
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Seoul">
      <OnlineStatusProvider>{ui}</OnlineStatusProvider>
    </NextIntlClientProvider>,
  );
}

const CATEGORIES = [
  { value: "dining_drink", label: "BBQ and drinks" },
  { value: "dining_meal", label: "Korean meal" },
];
const AREAS = [
  { value: "hongdae", label: "Hongdae / Yeonnam" },
  { value: "jongno_euljiro", label: "Jongno / Euljiro" },
];

describe("FeedFilters", () => {
  beforeEach(() => nav.replace.mockReset());
  afterEach(cleanup);

  function renderFilters(filters: Filters = { women: false, partner: false }, showAreaSwitch = false) {
    renderWithIntl(
      <FeedFilters
        filters={filters}
        categories={CATEGORIES}
        areas={AREAS}
        area={showAreaSwitch ? "hongdae" : null}
        contextArea={showAreaSwitch ? "hongdae" : null}
        showAreaSwitch={showAreaSwitch}
      />,
    );
  }

  it("shows date, category and toggle chips with the spec labels", () => {
    renderFilters();
    for (const name of ["Today", "Tomorrow", "This week", "All", "Korean meal", "BBQ and drinks", "Women-only tables", "Partner places only"]) {
      expect(screen.getByRole("button", { name })).toBeTruthy();
    }
    expect(screen.getByRole("button", { name: "All" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("group", { name: "Area" })).toBeNull();
  });

  it("writes each choice to the address", async () => {
    const user = userEvent.setup();
    renderFilters();
    await user.click(screen.getByRole("button", { name: "Tomorrow" }));
    expect(nav.replace).toHaveBeenLastCalledWith("/?date=tomorrow", { scroll: false });
    await user.click(screen.getByRole("button", { name: "Partner places only" }));
    expect(nav.replace).toHaveBeenLastCalledWith("/?partner=1", { scroll: false });
    await user.click(screen.getByRole("button", { name: "Korean meal" }));
    expect(nav.replace).toHaveBeenLastCalledWith("/?cat=dining_meal", { scroll: false });
  });

  it("clears a date or category when it is picked again", async () => {
    const user = userEvent.setup();
    renderFilters({ date: "today", cat: "dining_meal", women: true, partner: false });
    await user.click(screen.getByRole("button", { name: "Today" }));
    expect(nav.replace).toHaveBeenLastCalledWith("/?cat=dining_meal&women=1", { scroll: false });
    await user.click(screen.getByRole("button", { name: "All" }));
    expect(nav.replace).toHaveBeenLastCalledWith("/?date=today&women=1", { scroll: false });
  });

  it("switches area from the hotel's area and back to the default", async () => {
    const user = userEvent.setup();
    renderFilters({ women: false, partner: false }, true);
    expect(screen.getByRole("button", { name: "Hongdae / Yeonnam" }).getAttribute("aria-pressed")).toBe("true");
    await user.click(screen.getByRole("button", { name: "Jongno / Euljiro" }));
    expect(nav.replace).toHaveBeenLastCalledWith("/?area=jongno_euljiro", { scroll: false });
    await user.click(screen.getByRole("button", { name: "All areas" }));
    expect(nav.replace).toHaveBeenLastCalledWith("/?area=all", { scroll: false });
  });
});

describe("HostTableButton", () => {
  beforeEach(() => {
    auth.open.mockReset();
    nav.push.mockReset();
  });
  afterEach(cleanup);

  it("asks a signed-out visitor to sign in and keeps the create intent", async () => {
    auth.status = "signedOut";
    renderWithIntl(<HostTableButton />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Host a table" }));
    expect(auth.open).toHaveBeenCalledWith({ kind: "create" });
    expect(nav.push).not.toHaveBeenCalled();
  });

  it("opens the create flow when signed in", async () => {
    auth.status = "signedIn";
    renderWithIntl(<HostTableButton />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Host a table" }));
    expect(nav.push).toHaveBeenCalledWith("/slots/new");
  });
});

describe("FeedError", () => {
  afterEach(cleanup);

  it("shows the load error and refreshes on Try again", async () => {
    nav.refresh.mockReset();
    renderWithIntl(<FeedError />);
    expect(screen.getByText("We couldn't load tables.")).toBeTruthy();
    await userEvent.setup().click(screen.getByRole("button", { name: "Try again" }));
    expect(nav.refresh).toHaveBeenCalledTimes(1);
  });
});
