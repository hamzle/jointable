// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../messages/en.json";
import type { NotificationView } from "@/lib/notifications/view";

const read = vi.hoisted(() => ({ markNotificationRead: vi.fn(), markAllNotificationsRead: vi.fn() }));
vi.mock("@/lib/notifications/read", () => read);
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({}) }));
const live = vi.hoisted(() => ({ onChange: null as (() => void) | null }));
vi.mock("@/lib/realtime/use-notification-changes", () => ({
  useNotificationChanges: (_id: string, onChange: () => void) => {
    live.onChange = onChange;
    return "subscribed";
  },
}));
const refresh = vi.hoisted(() => vi.fn());
vi.mock("@/lib/i18n/navigation", () => ({
  Link: ({ href, ...rest }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => <a href={href} {...rest} />,
  useRouter: () => ({ refresh }),
}));

import { OnlineStatusProvider } from "@/components/shell/online-status";
import { NotificationList } from "@/components/notifications/notification-list";

const USER = "00000000-0000-4000-a000-0000000000a1";
const NOW = "2026-12-19T10:00:00Z";
const values = { title: "Samgyeopsal night", group: "dining", n: 2, venue: "Yeonnam Hansang", place: "Mangwon Noodle House", platform: "instagram", start: "2026-12-19T11:30:00Z" };
const item = (over: Partial<NotificationView>): NotificationView => ({
  id: "n1",
  type: "slot_confirmed",
  values,
  href: "/slots/s1",
  unread: true,
  createdAt: "2026-12-19T09:30:00Z",
  ...over,
});

function renderList(items: NotificationView[]) {
  return render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Seoul">
      <OnlineStatusProvider>
        <NotificationList userId={USER} items={items} now={NOW} />
      </OnlineStatusProvider>
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  read.markNotificationRead.mockReset().mockResolvedValue(true);
  read.markAllNotificationsRead.mockReset().mockResolvedValue(true);
  refresh.mockReset();
});
afterEach(cleanup);

describe("NotificationList", () => {
  it("renders every type with the text and link from the table", () => {
    const rows: [NotificationView["type"], string, string | null][] = [
      ["slot_confirmed", "Your table is confirmed: Samgyeopsal night", "/slots/s1"],
      ["slot_unconfirmed", "Someone left. Samgyeopsal night needs 2 more to stay confirmed.", "/slots/s1"],
      ["slot_auto_cancelled", "Samgyeopsal night was cancelled because not enough people joined.", "/"],
      ["slot_cancelled", "Samgyeopsal night was cancelled. Sorry for the change of plans. Find another table.", "/"],
      ["host_promoted", "You're now the host of Samgyeopsal night.", "/slots/s1"],
      ["reminder", "Samgyeopsal night starts at 20:30. Check in at the place from 30 minutes before.", "/my"],
      ["venue_request_approved", "Good news. Yeonnam Hansang confirmed your group. Host your table now.", "/slots/new"],
      ["venue_request_rejected", "We couldn't get Mangwon Noodle House. Here are other places.", "/my"],
      ["venue_request_expired", "Your place request expired.", "/my"],
      ["unknown", "You have an update.", null],
    ];
    renderList(rows.map(([type, , href], i) => item({ id: `n${i}`, type, href: href as NotificationView["href"] })));
    const shown = screen.getAllByTestId("notification");
    rows.forEach(([, text, href], i) => {
      expect(shown[i]!.textContent).toContain(text);
      if (href) expect(shown[i]!.getAttribute("href")).toBe(href);
      else expect(shown[i]!.tagName).toBe("BUTTON");
    });
    expect(shown[0]!.textContent).toContain("Today 18:30");
  });

  it("uses a group noun and a stand-in title when the table can't be read", () => {
    renderList([item({ values: { ...values, title: null, group: "tour" } })]);
    expect(screen.getByTestId("notification").textContent).toContain("Your group is confirmed: your group");
  });

  it("marks unread rows with a label and bold text, and marks them read on tap", async () => {
    renderList([item({}), item({ id: "n2", unread: false })]);
    const [unread, done] = screen.getAllByTestId("notification");
    expect(within(unread!).getByText("Unread")).toBeTruthy();
    expect(within(done!).queryByText("Unread")).toBeNull();
    await act(async () => {
      fireEvent.click(unread!);
    });
    expect(read.markNotificationRead).toHaveBeenCalledWith({}, "n1");
    await act(async () => {
      fireEvent.click(done!);
    });
    expect(read.markNotificationRead).toHaveBeenCalledTimes(1);
  });

  it("marks all as read and refreshes; hides the button when nothing is unread", async () => {
    const { unmount } = renderList([item({})]);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Mark all as read" }));
    });
    expect(read.markAllNotificationsRead).toHaveBeenCalledWith({}, USER);
    expect(refresh).toHaveBeenCalledTimes(1);
    unmount();
    renderList([item({ unread: false })]);
    expect(screen.queryByRole("button", { name: "Mark all as read" })).toBeNull();
  });

  it("shows an error when marking fails", async () => {
    read.markAllNotificationsRead.mockResolvedValueOnce(false);
    renderList([item({})]);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Mark all as read" }));
    });
    expect(screen.getByRole("alert").textContent).toBe("We couldn't mark that as read. Try again.");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("re-reads the list when my notifications change, and shows the empty state", () => {
    renderList([]);
    expect(screen.getByText("No alerts yet. We'll tell you when a table is confirmed or changes.")).toBeTruthy();
    act(() => live.onChange?.());
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
