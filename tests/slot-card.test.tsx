// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import en from "../messages/en.json";
import ko from "../messages/ko.json";
import { OnlineStatusProvider } from "@/components/shell/online-status";
import { SlotCard, type SlotCardData } from "@/components/slot/slot-card";
import { dayLabel, timeLabel } from "@/lib/slot/when";

vi.mock("@/lib/i18n/navigation", () => ({
  Link: ({ href, ...rest }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...rest} />
  ),
}));

afterEach(cleanup);

// 기준: 2026-12-20(토) 12:00 서울
const NOW = new Date("2026-12-20T03:00:00Z");

const base: SlotCardData = {
  id: "00000000-0000-4000-c000-00000000d001",
  startTime: "2026-12-20T09:30:00Z",
  status: "open",
  title: "Samgyeopsal night",
  group: "dining",
  venue: { name: "Jeon's Grill", areaLabel: "Hongdae / Yeonnam" },
  venueSource: "partner",
  walkMinutes: 7,
  meetingPoint: null,
  joined: 3,
  min: 4,
  max: 6,
  host: { firstName: "Anna", nationality: "US", ageGroup: "30s", gender: "female", snsVerified: true },
  womenOnly: true,
  benefit: "Free side dish",
  mainLanguage: "EN",
};

function renderCard(slot: Partial<SlotCardData> = {}, locale: "en" | "ko" = "en", action?: React.ReactNode) {
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === "en" ? en : ko} timeZone="Asia/Seoul">
      <OnlineStatusProvider>
        <SlotCard slot={{ ...base, ...slot }} now={NOW} action={action} />
      </OnlineStatusProvider>
    </NextIntlClientProvider>,
  );
}

describe("date labels (Asia/Seoul)", () => {
  it.each([
    ["2026-12-20T14:59:00Z", { kind: "today" }], // 23:59 서울
    ["2026-12-20T15:00:00Z", { kind: "tomorrow" }], // 다음 날 00:00 서울
    ["2026-12-21T14:00:00Z", { kind: "tomorrow" }],
    ["2026-12-22T01:00:00Z", { kind: "date", text: "Tue, Dec 22" }],
  ])("%s", (iso, expected) => {
    expect(dayLabel(new Date(iso), NOW, "en")).toEqual(expected);
  });

  it("uses Seoul midnight even when UTC is still the previous day", () => {
    // 서울 12/21 00:30 = UTC 12/20 15:30 → 서울 기준 내일
    expect(dayLabel(new Date("2026-12-20T15:30:00Z"), NOW, "en")).toEqual({ kind: "tomorrow" });
    // now가 서울 12/20 23:50이면 서울 12/21 00:10은 내일
    expect(dayLabel(new Date("2026-12-20T15:10:00Z"), new Date("2026-12-20T14:50:00Z"), "en").kind).toBe("tomorrow");
  });

  it("formats 24-hour time in Seoul", () => {
    expect(timeLabel(new Date("2026-12-20T09:30:00Z"), "en")).toBe("18:30");
    expect(timeLabel(new Date("2026-12-20T15:05:00Z"), "ko")).toBe("00:05");
  });

  it("Korean date text", () => {
    expect(dayLabel(new Date("2026-12-22T01:00:00Z"), NOW, "ko")).toEqual({ kind: "date", text: "12월 22일 (화)" });
  });
});

describe("SlotCard", () => {
  it("shows the host's trust badges, or Account not verified when there are none (D-21)", () => {
    renderCard();
    const kinds = () => [...document.querySelectorAll('[data-slot="trust-badge"]')].map((b) => b.getAttribute("data-kind"));
    expect(kinds()).toEqual(["account"]);
    cleanup();
    renderCard({ host: { ...base.host, snsVerified: false, idVerified: false } });
    expect(kinds()).toEqual(["unverified"]);
    cleanup();
    renderCard({ host: { ...base.host, snsVerified: false, idVerified: true } });
    expect(kinds()).toEqual(["id"]);
    cleanup();
    // 제휴 점포(D-21j, JT-312b): 인증이 없어도 "계정 미확인" 대신 "제휴 점포"
    renderCard({ host: { ...base.host, snsVerified: false, idVerified: false, storePartner: true } });
    expect(kinds()).toEqual(["store"]);
    expect(document.querySelector('[data-kind="store"]')!.textContent).toBe("Partner store");
  });

  it("renders the parts in the specified order", () => {
    renderCard({}, "en", <button type="button">Join this table</button>);
    const card = document.querySelector('[data-slot="slot-card"]')!;
    const order = [
      card.querySelector("time"),
      card.querySelector("h3"),
      card.querySelector('[data-testid="place"]'),
      card.querySelector('[data-slot="table-meter"]'),
      card.querySelector('[data-slot="profile-chip"]'),
      card.querySelector('[data-testid="tags"]'),
      screen.getByRole("button", { name: "Join this table" }),
    ];
    for (let i = 1; i < order.length; i++) {
      expect(order[i - 1]!.compareDocumentPosition(order[i]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    expect(card.querySelector("time")!.textContent).toBe("18:30");
    expect(screen.getByTestId("day-label").textContent).toBe("Today");
    expect(card.textContent).toContain("1 more needed");
  });

  it("shows the walk time from the hotel when known", () => {
    renderCard();
    expect(screen.getByTestId("place").textContent).toBe("Jeon's Grill, 7 min walk from your hotel");
  });

  it("shows only the area without hotel context", () => {
    renderCard({ walkMinutes: null });
    expect(screen.getByTestId("place").textContent).toBe("Jeon's Grill, Hongdae / Yeonnam");
  });

  it("shows the meeting point when there is no walk time", () => {
    renderCard({ walkMinutes: null, meetingPoint: "Gate 2" });
    expect(screen.getByTestId("place").textContent).toBe("Jeon's Grill, meet at Gate 2");
  });

  it("falls back without error when the venue row can't be read (G19)", () => {
    renderCard({ venue: null }, "ko");
    expect(screen.getByTestId("place").textContent).toBe("지금은 장소 정보를 볼 수 없어요");
  });

  it("links the whole card to the detail page with the title as its name", () => {
    renderCard();
    const link = screen.getByRole("link", { name: "Samgyeopsal night" });
    expect(link.getAttribute("href")).toBe("/slots/00000000-0000-4000-c000-00000000d001");
    expect(screen.getByRole("article", { name: "Samgyeopsal night" })).toBeTruthy();
  });

  it("shows host chip, trust badge and tags", () => {
    renderCard();
    expect(screen.getByRole("button", { name: "Account verified" })).toBeTruthy();
    const tags = screen.getByTestId("tags").textContent;
    for (const text of ["JoinTable partner", "Women only", "Free side dish", "English"]) {
      expect(tags).toContain(text);
    }
  });

  it("korean copy", () => {
    renderCard({ startTime: "2026-12-21T09:30:00Z" }, "ko");
    expect(screen.getByTestId("day-label").textContent).toBe("내일");
    expect(screen.getByTestId("place").textContent).toBe("Jeon's Grill, 숙소에서 걸어서 7분");
  });
});
