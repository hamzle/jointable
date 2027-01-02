// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../messages/en.json";
import { OnlineStatusProvider } from "@/components/shell/online-status";
import { UpcomingList } from "@/components/my/upcoming-list";
import { checkinState, nextBoundary, untilStart } from "@/lib/my/checkin";
import { loadMySchedule, type MyItem } from "@/lib/my/schedule";
import type { Db } from "@/lib/rpc/call";

vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({ refresh: vi.fn(), replace: vi.fn(), show: vi.fn(), open: vi.fn(), share: vi.fn() }));
vi.mock("@/lib/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  useRouter: () => ({ refresh: mocks.refresh, replace: mocks.replace }),
}));
vi.mock("@/lib/slot/actions", () => ({ setSocialSharingAction: mocks.share, leaveSlotAction: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ show: mocks.show }) }));
vi.mock("@/components/shell/sign-in-prompt", () => ({ useSignInPrompt: () => ({ open: mocks.open }) }));
vi.mock("@/lib/realtime/use-slot-updates", () => ({ useSlotUpdates: () => "subscribed" }));

// 2026-12-18 17:00 (Asia/Seoul)
const NOW = new Date("2026-12-18T08:00:00Z");
const min = (m: number) => new Date(NOW.getTime() + m * 60_000).toISOString();
const slot = (status: string, startIn: number) => ({ status, start: min(startIn), end: min(startIn + 90) });

describe("checkinState", () => {
  it("is off with the not-confirmed reason for an open table 20 minutes before", () => {
    expect(checkinState(slot("open", 20), "joined", NOW)).toEqual({ kind: "notConfirmed" });
  });
  it("opens 30 minutes before a confirmed or full table and closes after the end", () => {
    expect(checkinState(slot("confirmed", 31), "joined", NOW)).toEqual({ kind: "opensAt", at: new Date(min(1)) });
    expect(checkinState(slot("confirmed", 30), "joined", NOW)).toEqual({ kind: "ready" });
    expect(checkinState(slot("full", -60), "joined", NOW)).toEqual({ kind: "ready" });
    expect(checkinState(slot("confirmed", -91), "joined", NOW)).toEqual({ kind: "closed" });
    expect(checkinState(slot("confirmed", 10), "checked_in", NOW)).toEqual({ kind: "checkedIn" });
  });
  it("knows the next moment to redraw", () => {
    expect(nextBoundary(slot("confirmed", 31), NOW)).toBe(Date.parse(min(1)));
    expect(nextBoundary(slot("confirmed", 10), NOW)).toBe(Date.parse(min(10)));
    expect(untilStart(min(130), NOW)).toEqual({ hours: 2, minutes: 10 });
    expect(untilStart(min(-1), NOW)).toBeNull();
  });
});

describe("loadMySchedule", () => {
  const USER = "00000000-0000-4000-8000-0000000000aa";
  function row(id: string, participant: string, status: string, startIn: number, extra = {}) {
    return {
      status: participant,
      share_social: false,
      slots: {
        id,
        title: id,
        start_time: min(startIn),
        end_time: min(startIn + 90),
        status,
        joined_count: 2,
        min_participants: 4,
        max_participants: 6,
        checkin_method: "venue_qr",
        cancel_deadline: min(startIn - 120),
        host_id: "someone",
        venues: { name_ko: "연남 한상", name_en: "Yeonnam Hansang" },
        activity_categories: { group_code: "dining" },
        ...extra,
      },
    };
  }
  function fakeDb(rows: unknown[]) {
    const from = vi.fn((table: string) => {
      const q = {
        select: () => q,
        eq: () =>
          Promise.resolve(table === "participants" ? { data: rows, error: null } : { count: 1, error: null }),
      };
      return q;
    });
    return { from } as unknown as Db;
  }

  it("splits upcoming and past, keeps no-shows and cancelled tables, hides tables I left", async () => {
    const schedule = await loadMySchedule(
      fakeDb([
        row("later", "joined", "open", 300),
        row("soon", "joined", "confirmed", 20, { host_id: USER }),
        row("noshow", "no_show", "completed", -600),
        row("done", "checked_in", "completed", -2000),
        row("hostgone", "joined", "cancelled", 100),
        row("ileft", "cancelled", "open", 400),
        row("ileft-old", "cancelled", "completed", -900),
        row("ended-not-swept", "joined", "confirmed", -200),
      ]),
      { userId: USER, locale: "en", now: NOW },
    );
    expect(schedule.upcoming.map((i) => i.slotId)).toEqual(["soon", "later"]);
    expect(schedule.upcoming[0]).toMatchObject({ hosting: true, venue: "Yeonnam Hansang", group: "dining" });
    expect(schedule.past.map((i) => [i.slotId, i.label])).toEqual([
      ["hostgone", "cancelled"],
      ["ended-not-swept", "completed"],
      ["noshow", "noShow"],
      ["done", "completed"],
    ]);
    expect(schedule.hasLink).toBe(true);
  });
});

describe("UpcomingList", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(NOW);
    for (const mock of Object.values(mocks)) mock.mockReset();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  const item = (extra: Partial<MyItem>): MyItem => ({
    slotId: "00000000-0000-4000-8000-00000000b001",
    title: "Bibimbap night",
    start: min(20),
    end: min(110),
    slotStatus: "open",
    joined: 2,
    min: 4,
    max: 6,
    checkinMethod: "venue_qr",
    cancelDeadline: min(-100),
    hosting: false,
    group: "dining",
    venue: "Yeonnam Hansang",
    participantStatus: "joined",
    shareSocial: false,
    ...extra,
  });
  function renderList(items: MyItem[], hasLink = true) {
    return render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Seoul">
        <OnlineStatusProvider>
          <UpcomingList items={items} hasLink={hasLink} now={NOW.toISOString()} />
        </OnlineStatusProvider>
      </NextIntlClientProvider>,
    );
  }

  it("open table 20 minutes before: check-in is off with the reason", () => {
    renderList([item({})]);
    const button = screen.getByRole("button", { name: "Check in" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(document.getElementById(button.getAttribute("aria-describedby")!)?.textContent).toBe(
      "Check-in opens once the table is confirmed.",
    );
    expect(screen.getByTestId("my-until").textContent).toBe("Today, in 20 min");
    expect(screen.getByText("2 more needed")).toBeTruthy();
  });

  it("confirmed table: turns on at 30 minutes before without a reload", async () => {
    renderList([item({ slotStatus: "confirmed", joined: 4, start: min(31), end: min(121) })]);
    expect(screen.getByTestId("my-checkin-reason").textContent).toBe("Check-in opens at 17:01.");
    expect(screen.queryByRole("link", { name: "Check in" })).toBeNull();
    await act(async () => {
      vi.advanceTimersByTime(0);
    });
    await act(async () => {
      vi.advanceTimersByTime(60_000);
    });
    expect(screen.getByRole("link", { name: "Check in" }).getAttribute("href")).toBe(
      "/slots/00000000-0000-4000-8000-00000000b001/check-in",
    );
    expect(screen.queryByTestId("my-checkin-reason")).toBeNull();
    expect(screen.getByTestId("my-until").textContent).toBe("Today, in 30 min");
  });

  it("shows the day when check-in opens on another day, hosting, and checked-in state", () => {
    renderList([
      item({ slotStatus: "confirmed", start: min(24 * 60), end: min(24 * 60 + 90), hosting: true }),
    ]);
    expect(screen.getByTestId("my-checkin-reason").textContent).toBe("Check-in opens Tomorrow at 16:30.");
    expect(screen.getByText("You're hosting this table")).toBeTruthy();
    cleanup();
    renderList([item({ slotStatus: "confirmed", participantStatus: "checked_in", start: min(-10), end: min(80) })]);
    expect(screen.getByTestId("my-checked-in").textContent).toBe("You're checked in");
    expect(screen.getByTestId("my-until").textContent).toBe("Happening now");
    expect(screen.queryByRole("button", { name: "Leave this table" })).toBeNull();
  });

  it("a hosted table shows the always-shared note instead of the toggle (JT-311)", () => {
    renderList([item({ hosting: true })]);
    const card = screen.getByTestId("my-card");
    expect(within(card).queryByRole("checkbox", { name: "Share my social accounts with this table" })).toBeNull();
    expect(within(card).getByTestId("my-share-host-note").textContent).toBe(en.slotDetail.share.host);
  });

  it("share toggle is off without a social account, and calls set_social_sharing otherwise", async () => {
    renderList([item({})], false);
    const card = screen.getByTestId("my-card");
    const box = within(card).getByRole("checkbox", { name: "Share my social accounts with this table" }) as HTMLInputElement;
    expect(box.disabled).toBe(true);
    expect(within(card).getByText(en.slotDetail.share.noAccount)).toBeTruthy();
    cleanup();

    mocks.share.mockResolvedValueOnce({ kind: "saved", share: true });
    renderList([item({})]);
    await act(async () => {
      screen.getByRole("checkbox", { name: "Share my social accounts with this table" }).click();
    });
    expect(mocks.share).toHaveBeenCalledWith("00000000-0000-4000-8000-00000000b001", true);
    expect(mocks.refresh).toHaveBeenCalled();
  });
});
