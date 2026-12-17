// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import en from "../messages/en.json";
import ko from "../messages/ko.json";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Button } from "@/components/ui/button";
import { FilterChips } from "@/components/ui/filter-chips";
import { ScreenState } from "@/components/ui/screen-state";
import { StatusPill, type PillStatus } from "@/components/ui/status-pill";
import { TOAST_DURATION_MS, ToastProvider, useToast } from "@/components/ui/toast";

function renderWithIntl(ui: React.ReactElement, locale: "en" | "ko" = "en") {
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === "en" ? en : ko} timeZone="Asia/Seoul">
      {ui}
    </NextIntlClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Button", () => {
  it("does not call the handler again while the first call is pending", async () => {
    let resolve!: () => void;
    const handler = vi.fn(() => new Promise<void>((r) => (resolve = r)));
    renderWithIntl(<Button onClick={handler}>Join this table</Button>);
    const button = screen.getByRole("button", { name: "Join this table" });

    // 같은 틱 안의 연속 탭
    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.click(button);
    expect(handler).toHaveBeenCalledTimes(1);

    await waitFor(() => expect(button.getAttribute("aria-busy")).toBe("true"));
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByTestId("button-spinner")).toBeTruthy();
    fireEvent.click(button);
    expect(handler).toHaveBeenCalledTimes(1);

    await act(async () => resolve());
    await waitFor(() => expect(button.hasAttribute("aria-busy")).toBe(false));
    fireEvent.click(button);
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it("keeps focus on the button while pending (no native disabled)", async () => {
    const user = userEvent.setup();
    renderWithIntl(<Button onClick={() => new Promise(() => {})}>Host a table</Button>);
    const button = screen.getByRole("button", { name: "Host a table" });
    await user.click(button);
    expect((button as HTMLButtonElement).disabled).toBe(false);
    expect(document.activeElement).toBe(button);
  });

  it("blocks clicks when pending is set from outside", () => {
    const handler = vi.fn();
    renderWithIntl(
      <Button pending onClick={handler}>
        Check in
      </Button>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Check in" }));
    expect(handler).not.toHaveBeenCalled();
  });

  it("recovers after a rejected handler", async () => {
    const handler = vi.fn(() => Promise.reject(new Error("network")));
    renderWithIntl(<Button onClick={handler}>Retry</Button>);
    const button = screen.getByRole("button", { name: "Retry" });
    fireEvent.click(button);
    await waitFor(() => expect(button.hasAttribute("aria-busy")).toBe(false));
    fireEvent.click(button);
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it.each(["default", "sm", "icon"] as const)("size %s is at least 44px", (size) => {
    renderWithIntl(<Button size={size}>x</Button>);
    const classes = screen.getByRole("button").className;
    expect(classes).toMatch(size === "icon" ? /\bsize-11\b/ : /\bh-1[12]\b/);
  });
});

function SheetHarness() {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open sheet
      </button>
      <BottomSheet open={open} onOpenChange={setOpen} title="Leave this table?" footer={<button type="button">Leave</button>}>
        <p>Body</p>
      </BottomSheet>
    </>
  );
}

describe("BottomSheet", () => {
  it("closes on Escape and returns focus to the opener", async () => {
    const user = userEvent.setup();
    renderWithIntl(<SheetHarness />);
    const opener = screen.getByRole("button", { name: "Open sheet" });
    await user.click(opener);
    const dialog = await screen.findByRole("dialog", { name: "Leave this table?" });
    expect(dialog.contains(document.activeElement)).toBe(true); // 포커스가 시트 안으로

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(opener);
  });

  it("closes on browser back and returns focus to the opener", async () => {
    const user = userEvent.setup();
    renderWithIntl(<SheetHarness />);
    const opener = screen.getByRole("button", { name: "Open sheet" });
    await user.click(opener);
    await screen.findByRole("dialog");

    act(() => window.history.back());
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(opener);
  });

  it("undoes its history entry when closed another way", async () => {
    const user = userEvent.setup();
    const back = vi.spyOn(window.history, "back");
    renderWithIntl(<SheetHarness />);
    await user.click(screen.getByRole("button", { name: "Open sheet" }));
    await user.click(await screen.findByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(back).toHaveBeenCalledTimes(1);
  });

  it("traps focus inside the sheet", async () => {
    const user = userEvent.setup();
    renderWithIntl(<SheetHarness />);
    await user.click(screen.getByRole("button", { name: "Open sheet" }));
    const dialog = await screen.findByRole("dialog");
    for (let i = 0; i < 5; i += 1) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
  });
});

describe("StatusPill", () => {
  const cases: [PillStatus, string, string, string][] = [
    ["open", "2 more needed", "bg-ember-100 text-ember-text", "lucide-user-plus"],
    ["confirmed", "Confirmed", "bg-soju-100 text-soju-700", "lucide-circle-check"],
    ["full", "Full", "bg-surface-sunken text-ink", "lucide-lock"],
    ["cancelled", "Cancelled", "bg-danger-100 text-danger-600", "lucide-circle-alert"],
  ];

  it.each(cases)("%s uses the 05 6.3 colors, icon and text", (status, text, colors, icon) => {
    const { container } = renderWithIntl(<StatusPill status={status} needed={2} />);
    const pill = container.querySelector(`[data-status="${status}"]`)!;
    expect(pill.textContent).toBe(text);
    for (const c of colors.split(" ")) expect(pill.classList).toContain(c);
    expect(pill.querySelector(`svg.${icon}`)).not.toBeNull();
  });

  it("is distinguishable without color: every status has its own icon and text", () => {
    const seen = cases.map(([status]) => {
      const { container, unmount } = renderWithIntl(<StatusPill status={status} needed={1} />);
      const pill = container.querySelector("[data-status]")!;
      const result = [pill.querySelector("svg")!.getAttribute("class"), pill.textContent];
      unmount();
      return result;
    });
    expect(new Set(seen.map(([icon]) => icon)).size).toBe(4);
    expect(new Set(seen.map(([, text]) => text)).size).toBe(4);
  });

  it("uses Korean copy from 05 6.3", () => {
    const { container } = renderWithIntl(
      <>
        <StatusPill status="open" needed={1} />
        <StatusPill status="confirmed" />
        <StatusPill status="full" />
        <StatusPill status="cancelled" />
      </>,
      "ko",
    );
    expect([...container.querySelectorAll("[data-status]")].map((n) => n.textContent)).toEqual([
      "1명 더 필요해요",
      "확정됨",
      "마감",
      "취소됨",
    ]);
  });
});

function ToastHarness() {
  const toast = useToast();
  return (
    <button type="button" onClick={() => toast.show({ message: "Joined this table" })}>
      Join
    </button>
  );
}

describe("Toast", () => {
  it("announces in a polite live region and disappears after 4 seconds", () => {
    vi.useFakeTimers();
    renderWithIntl(
      <ToastProvider>
        <ToastHarness />
      </ToastProvider>,
    );
    const region = screen.getByRole("status");
    expect(region.getAttribute("aria-live")).toBe("polite");
    expect(region.textContent).toBe("");

    fireEvent.click(screen.getByRole("button", { name: "Join" }));
    expect(region.textContent).toContain("Joined this table");

    act(() => vi.advanceTimersByTime(TOAST_DURATION_MS - 1));
    expect(region.textContent).toContain("Joined this table");
    act(() => vi.advanceTimersByTime(1));
    expect(region.textContent).toBe("");
  });

  it("can be dismissed early", () => {
    renderWithIntl(
      <ToastProvider>
        <ToastHarness />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Join" }));
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.getByRole("status").textContent).toBe("");
  });
});

describe("FilterChips", () => {
  it("toggles with aria-pressed and shows a check icon when selected", async () => {
    const user = userEvent.setup();
    function Harness() {
      const [selected, setSelected] = React.useState<string[]>([]);
      return (
        <FilterChips
          label="Filters"
          options={[{ value: "tonight", label: "Tonight" }]}
          selected={selected}
          onToggle={(v) => setSelected((s) => (s.includes(v) ? [] : [v]))}
        />
      );
    }
    renderWithIntl(<Harness />);
    const chip = screen.getByRole("button", { name: "Tonight" });
    expect(chip.getAttribute("aria-pressed")).toBe("false");
    expect(chip.querySelector("svg")).toBeNull();
    await user.click(chip);
    expect(chip.getAttribute("aria-pressed")).toBe("true");
    expect(chip.querySelector("svg.lucide-check")).not.toBeNull();
    expect(chip.className).toMatch(/\bh-11\b/);
    expect(screen.getByRole("group", { name: "Filters" })).toBeTruthy();
  });
});

describe("ScreenState", () => {
  const renderState = (status: React.ComponentProps<typeof ScreenState>["status"], onRetry?: () => void) =>
    renderWithIntl(
      <ScreenState status={status} empty={<p>Empty</p>} signedOut={<p>Signed out</p>} onRetry={onRetry}>
        <p>Content</p>
      </ScreenState>,
    );

  it.each([
    ["ready", "Content"],
    ["empty", "Empty"],
    ["signedOut", "Signed out"],
  ] as const)("%s shows its content", (status, text) => {
    renderState(status);
    expect(screen.getByText(text)).toBeTruthy();
  });

  it("loading is busy and labelled for screen readers", () => {
    const { container } = renderState("loading");
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(screen.getByText("Loading")).toBeTruthy();
  });

  it("error shows the default message and a retry button", async () => {
    const retry = vi.fn();
    renderState("error", retry);
    expect(screen.getByText(en.errors.rpc.DEFAULT)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalledOnce();
  });
});
