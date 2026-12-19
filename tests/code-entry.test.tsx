// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../messages/en.json";

const action = vi.hoisted(() => vi.fn());
const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("@/lib/check-in/actions", () => ({ checkInWithCodeAction: action }));
vi.mock("@/lib/i18n/navigation", () => ({
  Link: ({ href, ...rest }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => <a href={href} {...rest} />,
  useRouter: () => router,
}));

import { CodeEntry } from "@/components/check-in/code-entry";

const SLOT = "00000000-0000-4000-8000-00000000c001";

function renderEntry() {
  return render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Seoul">
      <CodeEntry slotId={SLOT} min={4} />
    </NextIntlClientProvider>,
  );
}

const input = () => screen.getByLabelText(en.checkIn.code.label) as HTMLInputElement;
async function type(value: string) {
  await act(async () => {
    fireEvent.change(input(), { target: { value } });
  });
}

beforeEach(() => {
  action.mockReset();
  router.refresh.mockClear();
});
afterEach(cleanup);

describe("CodeEntry", () => {
  it("keeps digits only and sends once when the sixth digit arrives", async () => {
    action.mockResolvedValue({ kind: "checkedIn", already: false, checkedInCount: 2 });
    renderEntry();
    await type("12a3");
    expect(input().value).toBe("123");
    expect(action).not.toHaveBeenCalled();
    await type("123456");
    expect(action).toHaveBeenCalledTimes(1);
    expect(action).toHaveBeenCalledWith(SLOT, "123456");
    expect(screen.getByRole("status").textContent).toBe("You're checked in");
    expect(router.refresh).toHaveBeenCalledTimes(1);
    // min(4) 미만이면 방문 인증 안내
    expect(screen.getByTestId("visit-pending").textContent).toBe("Your visit counts once 4 people have checked in.");
  });

  it("takes a pasted code with spaces", async () => {
    action.mockResolvedValue({ kind: "checkedIn", already: false, checkedInCount: 4 });
    renderEntry();
    await type("123 456");
    expect(action).toHaveBeenCalledWith(SLOT, "123456");
    // min에 도달했으면 안내 없음
    expect(screen.queryByTestId("visit-pending")).toBeNull();
  });

  it("shows the error, clears the boxes and lets the user try again", async () => {
    action.mockResolvedValueOnce({ kind: "failed", message: { kind: "message", key: "RATE_LIMITED", values: {} } });
    renderEntry();
    await type("000000");
    expect(screen.getByRole("alert").textContent).toBe("Too many attempts. Wait a minute and try again.");
    expect(input().value).toBe("");
    expect(input().getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(input());
    expect(router.refresh).not.toHaveBeenCalled();
    await type("1");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows CHECKIN_METHOD_MISMATCH from the server", async () => {
    action.mockResolvedValueOnce({ kind: "failed", message: { kind: "message", key: "CHECKIN_METHOD_MISMATCH", values: {} } });
    renderEntry();
    await type("123456");
    expect(screen.getByRole("alert").textContent).toBe("This table checks in with the venue's QR code.");
  });

  it("says when the user had already checked in", async () => {
    action.mockResolvedValue({ kind: "checkedIn", already: true, checkedInCount: null });
    renderEntry();
    await type("123456");
    expect(screen.getByText("You'd already checked in to this table.")).toBeTruthy();
  });

  it("shows the default message when the request fails", async () => {
    action.mockRejectedValueOnce(new TypeError("network"));
    renderEntry();
    await type("123456");
    expect(screen.getByRole("alert").textContent).toBe(en.errors.rpc.DEFAULT);
  });
});
