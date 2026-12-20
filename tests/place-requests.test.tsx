// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../messages/en.json";
import ko from "../messages/ko.json";

const mocks = vi.hoisted(() => ({ cancel: vi.fn(), refresh: vi.fn() }));
vi.mock("next-intl/server", async () => {
  const { createTranslator } = await import("next-intl");
  const { default: enMessages } = await import("../messages/en.json");
  const { default: koMessages } = await import("../messages/ko.json");
  return {
    getTranslations: async (namespace: string) =>
      createTranslator({
        locale: globalThis.__testLocale === "ko" ? "ko" : "en",
        messages: globalThis.__testLocale === "ko" ? koMessages : enMessages,
        namespace: namespace as never,
      }),
  };
});
vi.mock("@/lib/venue-request/actions", () => ({ cancelRequestAction: mocks.cancel }));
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
  useRouter: () => ({ refresh: mocks.refresh }),
}));
vi.mock("@/components/shell/sign-in-prompt", () => ({ useSignInPrompt: () => ({ open: vi.fn() }) }));

declare global {
  var __testLocale: string | undefined;
}

import { PlaceRequests } from "@/components/my/place-requests";
import { ToastProvider } from "@/components/ui/toast";
import { REJECT_REASONS } from "@/lib/venue-request/format";
import type { MyRequest } from "@/lib/venue-request/mine";

const NOW = new Date("2026-12-20T03:00:00.000Z");
const base: Omit<MyRequest, "id" | "state"> = {
  group: "dining",
  placeName: "Mangwon Noodle House",
  desiredStart: "2026-12-22T10:00:00.000Z",
  partySize: 4,
  venueName: null,
  approvedStart: null,
  approvedEnd: null,
  approvedPartyMax: null,
  slotId: null,
  rejectReason: null,
  alternatives: [],
};
const req = (id: string, state: MyRequest["state"], extra: Partial<MyRequest> = {}): MyRequest => ({ ...base, id, state, ...extra });

const ALL: MyRequest[] = [
  req("00000000-0000-4000-8000-0000000000a1", "new"),
  req("00000000-0000-4000-8000-0000000000a2", "contacting"),
  req("00000000-0000-4000-8000-0000000000a3", "approved", {
    venueName: "Mangwon Noodle House",
    approvedStart: "2026-12-21T09:00:00.000Z",
    approvedEnd: "2026-12-21T13:00:00.000Z",
    approvedPartyMax: 6,
  }),
  req("00000000-0000-4000-8000-0000000000a4", "used", { slotId: "00000000-0000-4000-8000-00000000c001" }),
  req("00000000-0000-4000-8000-0000000000a5", "rejected", {
    rejectReason: "no_group",
    alternatives: [{ id: "v1", name: "Yeonnam Hansang", walkMinutes: 6, areaLabel: "Yeonnam" }],
  }),
  req("00000000-0000-4000-8000-0000000000a6", "expired"),
  req("00000000-0000-4000-8000-0000000000a7", "cancelled"),
];

async function renderCards(requests: MyRequest[], locale: "en" | "ko" = "en", failed = false) {
  globalThis.__testLocale = locale;
  const node = await PlaceRequests({ requests, failed, now: NOW, locale });
  render(
    <NextIntlClientProvider locale={locale} messages={locale === "ko" ? ko : en} timeZone="Asia/Seoul">
      <ToastProvider>{node}</ToastProvider>
    </NextIntlClientProvider>,
  );
}
const card = (state: string) => screen.getAllByTestId("request-card").find((el) => el.dataset.state === state)!;

beforeEach(() => {
  mocks.cancel.mockReset();
  mocks.refresh.mockReset();
});
afterEach(() => {
  cleanup();
  globalThis.__testLocale = undefined;
});

describe("PlaceRequests (JT-702)", () => {
  it("shows each state's text and actions as in the 04 S4b table", async () => {
    await renderCards(ALL);
    expect(screen.getByRole("heading", { name: "Place requests" })).toBeTruthy();
    expect(within(card("new")).getByText("Waiting for review")).toBeTruthy();
    expect(within(card("new")).getByText("Tue, Dec 22 19:00, 4 people")).toBeTruthy();
    expect(within(card("new")).getByRole("button", { name: "Cancel request for Mangwon Noodle House" })).toBeTruthy();

    expect(within(card("contacting")).getByText("Checking with the venue")).toBeTruthy();
    expect(within(card("contacting")).getByRole("button", { name: /Cancel request/ })).toBeTruthy();

    const approved = card("approved");
    expect(within(approved).getByText("Approved")).toBeTruthy();
    expect(within(approved).getByTestId("request-approved").textContent).toMatch(
      /^Mangwon Noodle House, Dec 21, 18:00\s*–\s*22:00, up to 6 people/,
    );
    expect(within(approved).getByTestId("request-approved").textContent).toContain("Host before Tomorrow 22:00 (1 d 10 h left)");
    expect(within(approved).getByRole("link", { name: "Host a table here" }).getAttribute("href")).toBe(
      "/slots/new?request=00000000-0000-4000-8000-0000000000a3",
    );
    expect(within(approved).getByRole("button", { name: /Cancel request/ })).toBeTruthy();

    const used = card("used");
    expect(within(used).getByText("Table created")).toBeTruthy();
    expect(within(used).getByRole("link", { name: "See your table" }).getAttribute("href")).toBe(
      "/slots/00000000-0000-4000-8000-00000000c001",
    );
    // 사용된 승인 요청에는 취소가 없다
    expect(within(used).queryByRole("button", { name: /Cancel request/ })).toBeNull();

    const rejected = card("rejected");
    expect(within(rejected).getByText("Not available")).toBeTruthy();
    expect(within(rejected).getByText("The place can't take a group then.")).toBeTruthy();
    expect(within(rejected).getByText("Yeonnam Hansang")).toBeTruthy();
    expect(within(rejected).getByRole("link", { name: "Browse partner places" }).getAttribute("href")).toBe("/slots/new");
    expect(within(rejected).queryByRole("button")).toBeNull();

    for (const [state, text] of [
      ["expired", "Expired"],
      ["cancelled", "Cancelled"],
    ] as const) {
      expect(within(card(state)).getByText(text)).toBeTruthy();
      expect(within(card(state)).queryByRole("button")).toBeNull();
      expect(within(card(state)).queryByRole("link")).toBeNull();
    }
  });

  it("has every reject reason in en and ko", async () => {
    for (const locale of ["en", "ko"] as const) {
      const messages = (locale === "ko" ? ko : en).placeRequests.reasons as Record<string, string>;
      for (const reason of REJECT_REASONS) expect(messages[reason], `${locale} ${reason}`).toBeTruthy();
    }
    await renderCards([req("00000000-0000-4000-8000-0000000000b1", "rejected", { rejectReason: "closed" })], "ko");
    expect(screen.getByText("그 시간에는 문을 닫아요.")).toBeTruthy();
    expect(screen.getByText("어려워요")).toBeTruthy();
  });

  it("cancelling asks first, mentions the restaurant for approved requests, then refreshes", async () => {
    mocks.cancel.mockResolvedValue({ kind: "cancelled" });
    await renderCards([ALL[2]!]);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Cancel request/ }));
    });
    const sheet = screen.getByTestId("cancel-request-sheet");
    expect(sheet.textContent).toContain("We'll let the restaurant know.");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Cancel request" }));
    });
    expect(mocks.cancel).toHaveBeenCalledWith("00000000-0000-4000-8000-0000000000a3");
    expect(screen.getByText("Your request is cancelled.")).toBeTruthy();
    expect(mocks.refresh).toHaveBeenCalled();
  });

  it("shows REQUEST_NOT_CANCELLABLE when the server refuses", async () => {
    mocks.cancel.mockResolvedValue({ kind: "failed", message: { key: "REQUEST_NOT_CANCELLABLE", values: {} } });
    await renderCards([ALL[0]!]);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Cancel request/ }));
    });
    expect(screen.getByTestId("cancel-request-sheet").textContent).toContain("We'll stop checking with the restaurant.");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Cancel request" }));
    });
    expect(screen.getByText("This request can't be cancelled anymore.")).toBeTruthy();
    expect(mocks.refresh).toHaveBeenCalled();
  });

  it("hides the section without requests, and says so when loading failed", async () => {
    expect(await PlaceRequests({ requests: [], failed: false, now: NOW, locale: "en" })).toBeNull();
    await renderCards([], "en", true);
    expect(screen.getByRole("alert").textContent).toBe("We couldn't load your place requests.");
  });
});
