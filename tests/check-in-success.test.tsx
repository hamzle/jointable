// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../messages/en.json";
import type { BenefitView } from "@/lib/check-in/benefit";
import type { SlotChange } from "@/lib/realtime/use-slot-updates";

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
const live = vi.hoisted(() => ({ onChange: null as ((change: SlotChange) => void) | null }));
vi.mock("@/lib/i18n/navigation", () => ({
  Link: ({ href, ...rest }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => <a href={href} {...rest} />,
  useRouter: () => router,
}));
const redeem = vi.hoisted(() => ({ action: vi.fn() }));
vi.mock("@/lib/check-in/actions", () => ({ redeemBenefitAction: redeem.action }));
vi.mock("@/lib/realtime/use-slot-updates", () => ({
  useSlotUpdates: (_ids: readonly string[], onChange: (change: SlotChange) => void) => {
    live.onChange = onChange;
    return "subscribed";
  },
}));

import { CheckInSuccess, type CheckInSuccessProps } from "@/components/check-in/check-in-success";

const SLOT = "00000000-0000-4000-8000-00000000c001";
const LOCKED: BenefitView = { id: "b1", text: "Free side dish for the table", state: "locked", minCheckedIn: 4 };

function renderSuccess(props: Partial<CheckInSuccessProps> = {}) {
  const all: CheckInSuccessProps = {
    slotId: SLOT,
    venue: "Yeonnam BBQ",
    checkedIn: 2,
    total: 4,
    visitThreshold: null,
    benefits: [LOCKED],
    staffKo: null,
    ...props,
  };
  const view = (p: CheckInSuccessProps) => (
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Seoul">
      <CheckInSuccess {...p} />
    </NextIntlClientProvider>
  );
  const result = render(view(all));
  return { rerender: (next: Partial<CheckInSuccessProps>) => result.rerender(view({ ...all, ...next })) };
}

function push(checked: number, joined = 4) {
  act(() => live.onChange?.({ id: SLOT, status: "confirmed", joined_count: joined, checked_in_count: checked }));
}

beforeEach(() => {
  router.refresh.mockClear();
  redeem.action.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("CheckInSuccess", () => {
  it("shows the count and a locked card with the people still needed", () => {
    renderSuccess();
    expect(screen.getByRole("status").textContent).toBe("You're checked in");
    expect(screen.getByTestId("checked-in-count").textContent).toBe("2 of 4 checked in");
    expect(screen.getByTestId("benefit-card").getAttribute("data-state")).toBe("locked");
    expect(screen.getByTestId("benefit-locked").textContent).toBe("Check in with 2 more people to unlock this benefit.");
    expect(screen.queryByRole("button", { name: "Show to staff" })).toBeNull();
    expect(screen.getByRole("link", { name: "Back to My schedule" }).getAttribute("href")).toBe("/my");
  });

  it("updates the count live and re-reads my benefits once the threshold is reached", () => {
    const { rerender } = renderSuccess();
    push(3);
    expect(screen.getByTestId("checked-in-count").textContent).toBe("3 of 4 checked in");
    expect(screen.getByTestId("benefit-locked").textContent).toBe("Check in with 1 more person to unlock this benefit.");
    expect(router.refresh).not.toHaveBeenCalled();

    push(4);
    expect(router.refresh).toHaveBeenCalledTimes(1);
    // 같은 인원으로 다시 와도 한 번만
    push(4);
    expect(router.refresh).toHaveBeenCalledTimes(1);

    // 서버가 다시 그리면 active
    rerender({ checkedIn: 4, benefits: [{ id: "b1", text: LOCKED.text, state: "active" }] });
    expect(screen.getByTestId("benefit-card").getAttribute("data-state")).toBe("active");
    expect(screen.getByRole("button", { name: "Show to staff" })).toBeTruthy();
  });

  it("never shows a smaller count than it already knows", () => {
    renderSuccess({ checkedIn: 3 });
    push(2);
    expect(screen.getByTestId("checked-in-count").textContent).toBe("3 of 4 checked in");
  });

  it("shows the visit note for host_code tables until the minimum checks in", () => {
    renderSuccess({ visitThreshold: 4, benefits: [] });
    expect(screen.getByTestId("visit-pending").textContent).toBe("Your visit counts once 4 people have checked in.");
    push(4);
    expect(screen.queryByTestId("visit-pending")).toBeNull();
    expect(screen.queryByTestId("benefit-card")).toBeNull();
  });

  it("shows the time a used benefit was redeemed, without Show to staff", () => {
    renderSuccess({
      checkedIn: 4,
      benefits: [{ id: "b1", text: LOCKED.text, state: "used", redeemedAt: "2026-12-19T10:12:00Z" }],
    });
    expect(screen.getByTestId("benefit-used").textContent).toBe("Used at 19:12");
    expect(screen.queryByRole("button", { name: "Show to staff" })).toBeNull();
  });

  it("opens a full-screen staff view with the benefit and a clock that ticks every second", () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    vi.setSystemTime(new Date("2026-12-19T10:12:05Z"));
    renderSuccess({ checkedIn: 4, benefits: [{ id: "b1", text: LOCKED.text, state: "active" }] });

    fireEvent.click(screen.getByRole("button", { name: "Show to staff" }));
    const dialog = screen.getByRole("dialog", { name: "Show this screen to the staff" });
    expect(dialog.textContent).toContain("Free side dish for the table");
    expect(dialog.textContent).toContain("Yeonnam BBQ");
    expect(screen.getByTestId("staff-clock").textContent).toBe("19:12:05");

    act(() => vi.advanceTimersByTime(1000));
    expect(screen.getByTestId("staff-clock").textContent).toBe("19:12:06");

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("lets staff confirm with the place PIN and re-reads the card when the view closes", async () => {
    redeem.action.mockResolvedValueOnce({ kind: "failed", reason: "WRONG_PIN" }).mockResolvedValueOnce({ kind: "redeemed" });
    renderSuccess({
      checkedIn: 4,
      benefits: [{ id: "b1", text: LOCKED.text, state: "active" }],
      staffKo: { pinLabel: "직원 PIN", pinHint: "직원분 안내" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Show to staff" }));
    const pin = screen.getByLabelText(/Staff PIN/);
    expect(pin.getAttribute("type")).toBe("password");
    expect(screen.getByText("직원 PIN").getAttribute("lang")).toBe("ko");

    // 6자리가 아니면 서버에 보내지 않는다
    fireEvent.change(pin, { target: { value: "12a4" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(screen.getByRole("alert").textContent).toBe(en.checkIn.benefit.errors.PIN_FORMAT);
    expect(redeem.action).not.toHaveBeenCalled();

    fireEvent.change(pin, { target: { value: "482916" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(en.checkIn.benefit.errors.WRONG_PIN));
    expect(redeem.action).toHaveBeenLastCalledWith(SLOT, "b1", "482916");
    expect((pin as HTMLInputElement).value).toBe("");

    fireEvent.change(pin, { target: { value: "482915" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(screen.getByTestId("staff-confirmed").textContent).toBe(en.checkIn.benefit.confirmed));
    expect(screen.queryByTestId("redeem-pin-form")).toBeNull();
    expect(router.refresh).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["PIN_NOT_SET", en.checkIn.benefit.errors.PIN_NOT_SET],
    ["RATE_LIMITED", en.checkIn.benefit.errors.RATE_LIMITED],
    ["ALREADY_REDEEMED_OR_INVALID", en.errors.rpc.ALREADY_REDEEMED_OR_INVALID],
    ["DEFAULT", en.errors.rpc.DEFAULT],
  ])("shows the %s message", async (reason, text) => {
    redeem.action.mockResolvedValueOnce({ kind: "failed", reason });
    renderSuccess({ checkedIn: 4, benefits: [{ id: "b1", text: LOCKED.text, state: "active" }] });
    fireEvent.click(screen.getByRole("button", { name: "Show to staff" }));
    fireEvent.change(screen.getByLabelText(/Staff PIN/), { target: { value: "482915" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(text));
    expect(router.refresh).not.toHaveBeenCalled();
  });
});
