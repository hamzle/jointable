// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../messages/en.json";

const action = vi.hoisted(() => vi.fn());
vi.mock("@/lib/check-in/actions", () => ({ issueCheckinCodeAction: action }));

import { HostCodeButton } from "@/components/my/host-code-button";

const SLOT = "00000000-0000-4000-8000-00000000c001";

function renderButton() {
  return render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Seoul">
      <HostCodeButton slotId={SLOT} group="dining" />
    </NextIntlClientProvider>,
  );
}

async function flush() {
  await act(async () => {});
}

const code = () => screen.getByTestId("host-code");
const timer = () => screen.getByTestId("host-code-timer").textContent;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
  vi.setSystemTime(new Date("2026-12-20T09:00:00Z"));
  action.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("HostCodeButton", () => {
  it("issues a code when opened and counts down from 10:00 to 0:00, then asks for a new code", async () => {
    action.mockResolvedValueOnce({ kind: "issued", code: "012345" });
    renderButton();
    fireEvent.click(screen.getByRole("button", { name: "Show check-in code" }));
    await flush();
    expect(action).toHaveBeenCalledWith(SLOT);
    expect(code().textContent).toBe("012345");
    expect(code().getAttribute("aria-label")).toBe("Check-in code 0 1 2 3 4 5");
    expect(timer()).toBe("Expires in 10:00");

    await act(async () => vi.advanceTimersByTime(61_000));
    expect(timer()).toBe("Expires in 8:59");

    await act(async () => vi.advanceTimersByTime(9 * 60_000));
    expect(timer()).toBe("Expires in 0:00");
    expect(screen.getByRole("status").textContent).toBe(en.my.hostCode.expired);
  });

  it("New code replaces the code and restarts the countdown", async () => {
    action.mockResolvedValueOnce({ kind: "issued", code: "111111" }).mockResolvedValueOnce({ kind: "issued", code: "222222" });
    renderButton();
    fireEvent.click(screen.getByRole("button", { name: "Show check-in code" }));
    await flush();
    await act(async () => vi.advanceTimersByTime(30_000));
    fireEvent.click(screen.getByRole("button", { name: "New code" }));
    await flush();
    expect(action).toHaveBeenCalledTimes(2);
    expect(code().textContent).toBe("222222");
    expect(timer()).toBe("Expires in 10:00");
  });

  it("shows the same code again after closing while it is still valid", async () => {
    action.mockResolvedValueOnce({ kind: "issued", code: "333333" });
    renderButton();
    fireEvent.click(screen.getByRole("button", { name: "Show check-in code" }));
    await flush();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    await flush();
    await act(async () => vi.advanceTimersByTime(60_000));
    fireEvent.click(screen.getByRole("button", { name: "Show check-in code" }));
    await flush();
    expect(action).toHaveBeenCalledTimes(1);
    expect(code().textContent).toBe("333333");
    expect(timer()).toBe("Expires in 9:00");
  });

  it("shows the server's message when the code can't be issued", async () => {
    action.mockResolvedValueOnce({ kind: "failed", message: { kind: "message", key: "OUT_OF_WINDOW", values: {} } });
    renderButton();
    fireEvent.click(screen.getByRole("button", { name: "Show check-in code" }));
    await flush();
    expect(screen.getByRole("alert").textContent).toBe(en.errors.rpc.OUT_OF_WINDOW);
    expect(screen.queryByTestId("host-code")).toBeNull();
  });
});
