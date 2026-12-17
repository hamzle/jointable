// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../messages/en.json";
import { LiveFeed } from "@/components/feed/live-feed";
import { OnlineStatusProvider } from "@/components/shell/online-status";
import type { SlotCardData } from "@/components/slot/slot-card";

const nav = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("@/lib/i18n/navigation", () => ({
  useRouter: () => nav,
  Link: ({ href, ...rest }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...rest} />
  ),
}));

vi.mock("@/components/shell/sign-in-prompt", () => ({ useSignInPrompt: () => ({ open: vi.fn() }) }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ show: vi.fn() }) }));
vi.mock("@/lib/slot/actions", () => ({ joinSlotAction: vi.fn() }));
vi.mock("@/components/slot/join-flow", () => ({ useJoinFlow: () => ({ join: vi.fn(), openSwap: vi.fn() }) }));

// Realtime 채널 대역: on()으로 받은 콜백과 subscribe() 상태 콜백을 테스트에서 직접 부른다
const rt = vi.hoisted(() => ({
  onArgs: [] as unknown[][],
  handler: null as ((payload: { new: unknown }) => void) | null,
  status: null as ((status: string) => void) | null,
  removed: 0,
}));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    channel: () => {
      const channel = {
        on: (...args: unknown[]) => {
          rt.onArgs.push(args);
          rt.handler = args[2] as typeof rt.handler;
          return channel;
        },
        subscribe: (cb: (status: string) => void) => {
          rt.status = cb;
          return channel;
        },
      };
      return channel;
    },
    removeChannel: () => {
      rt.removed += 1;
      return Promise.resolve();
    },
  }),
}));

const NOW = "2026-12-20T03:00:00.000Z";
const AT_1830 = "2026-12-20T09:30:00.000Z";
const ID_A = "00000000-0000-4000-8000-00000000a001";
const ID_B = "00000000-0000-4000-8000-00000000b001";

function slot(id: string, title: string, joined: number): SlotCardData {
  return {
    id,
    startTime: AT_1830,
    status: "open",
    title,
    group: "dining",
    venue: { name: "Yeonnam Hansang", areaLabel: "Hongdae / Yeonnam" },
    venueSource: "partner",
    walkMinutes: null,
    meetingPoint: null,
    joined,
    min: 4,
    max: 6,
    participants: [],
    host: { firstName: "Anna", nationality: "US", ageGroup: "30s", gender: "female" },
    womenOnly: false,
  };
}

const INITIAL = [slot(ID_A, "Table A", 3), slot(ID_B, "Table B", 1)];

function renderFeed(slots = INITIAL) {
  return render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Seoul">
      <OnlineStatusProvider>
        <LiveFeed slots={slots} now={NOW} viewer={{ kind: "signedOut" }} />
      </OnlineStatusProvider>
    </NextIntlClientProvider>,
  );
}

function titles() {
  return screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
}

function push(change: Record<string, unknown>) {
  act(() => rt.handler?.({ new: change }));
}

beforeEach(() => {
  rt.onArgs = [];
  rt.handler = null;
  rt.status = null;
  rt.removed = 0;
  nav.refresh.mockReset();
  window.scrollY = 0;
});
afterEach(cleanup);

describe("LiveFeed realtime", () => {
  it("subscribes to slot updates only, scoped to the listed slots", () => {
    renderFeed();
    expect(rt.onArgs).toHaveLength(1);
    expect(rt.onArgs[0]?.[1]).toEqual({
      event: "UPDATE",
      schema: "public",
      table: "slots",
      filter: `id=in.(${ID_A},${ID_B})`,
    });
  });

  it("updates the meter text and announces the change politely", () => {
    renderFeed();
    push({ id: ID_A, joined_count: 4, status: "confirmed" });
    expect(screen.getByRole("img", { name: "4 of 6 seats taken. Confirmed, 2 seats left." })).toBeTruthy();
    const live = screen.getByTestId("feed-live");
    expect(live.getAttribute("aria-live")).toBe("polite");
    expect(live.textContent).toBe("Table A: 4 of 6 seats taken. Confirmed, 2 seats left.");
  });

  it("reorders right away when the reader is at the top", () => {
    renderFeed();
    push({ id: ID_B, joined_count: 5, status: "confirmed" });
    expect(titles()).toEqual(["Table B", "Table A"]);
    expect(screen.queryByRole("button", { name: "New updates" })).toBeNull();
  });

  it("keeps the order while scrolling and reorders from the New updates chip", async () => {
    renderFeed();
    window.scrollY = 400;
    push({ id: ID_B, joined_count: 5, status: "confirmed" });
    expect(titles()).toEqual(["Table A", "Table B"]);
    // 값은 바로 바뀐다(순서만 그대로)
    expect(screen.getByRole("img", { name: "5 of 6 seats taken. Confirmed, 1 seat left." })).toBeTruthy();
    Element.prototype.scrollIntoView = vi.fn();
    await userEvent.setup().click(screen.getByRole("button", { name: "New updates" }));
    expect(titles()).toEqual(["Table B", "Table A"]);
    expect(screen.queryByRole("button", { name: "New updates" })).toBeNull();
  });

  it("ignores malformed payloads and slots that are not listed", () => {
    renderFeed();
    push({ id: "not-a-uuid", joined_count: 6, status: "full" });
    push({ id: "00000000-0000-4000-8000-00000000c001", joined_count: 6, status: "full" });
    push({ id: ID_A, joined_count: "6" });
    expect(screen.getByTestId("feed-live").textContent).toBe("");
  });

  it("refetches after the channel reconnects and when the browser comes back online", () => {
    renderFeed();
    act(() => rt.status?.("SUBSCRIBED"));
    expect(nav.refresh).not.toHaveBeenCalled();
    act(() => rt.status?.("CHANNEL_ERROR"));
    act(() => rt.status?.("SUBSCRIBED"));
    expect(nav.refresh).toHaveBeenCalledTimes(1);
    act(() => window.dispatchEvent(new Event("online")));
    expect(nav.refresh).toHaveBeenCalledTimes(2);
  });

  it("takes fresh server data as the new baseline", () => {
    const view = renderFeed();
    window.scrollY = 400;
    push({ id: ID_B, joined_count: 5, status: "confirmed" });
    expect(screen.getByRole("button", { name: "New updates" })).toBeTruthy();
    view.rerender(
      <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Seoul">
        <OnlineStatusProvider>
          <LiveFeed slots={[slot(ID_B, "Table B", 5), slot(ID_A, "Table A", 3)]} now={NOW} viewer={{ kind: "signedOut" }} />
        </OnlineStatusProvider>
      </NextIntlClientProvider>,
    );
    expect(titles()).toEqual(["Table B", "Table A"]);
    expect(screen.queryByRole("button", { name: "New updates" })).toBeNull();
  });

  it("removes the channel on unmount", () => {
    const view = renderFeed();
    view.unmount();
    expect(rt.removed).toBe(1);
  });
});
