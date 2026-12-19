// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../messages/en.json";

const cam = vi.hoisted(() => ({
  open: vi.fn(),
  queue: [] as string[],
  stop: vi.fn(),
}));
const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("@/lib/check-in/camera", async (orig) => ({
  ...(await orig<typeof import("@/lib/check-in/camera")>()),
  canUseCamera: () => true,
  openRearCamera: cam.open,
  createQrDecoder: async () => async () => cam.queue.shift() ?? null,
}));
vi.mock("@/lib/i18n/navigation", () => ({
  Link: ({ href, ...rest }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => <a href={href} {...rest} />,
  useRouter: () => router,
}));

import { QrScanner } from "@/components/check-in/qr-scanner";

const SLOT = "00000000-0000-4000-8000-00000000c001";
const fetchMock = vi.fn();

function stream() {
  return { getTracks: () => [{ stop: cam.stop }] } as unknown as MediaStream;
}

function renderScanner() {
  return render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Seoul">
      <QrScanner slotId={SLOT} venue="Yeonnam Grill" group="dining" />
    </NextIntlClientProvider>,
  );
}

function reply(body: unknown, status = 200) {
  fetchMock.mockResolvedValueOnce({ status, json: async () => body });
}

beforeEach(() => {
  router.refresh.mockClear();
  cam.open.mockReset().mockResolvedValue(stream());
  cam.stop.mockReset();
  cam.queue = [];
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  HTMLMediaElement.prototype.play = vi.fn(async () => {});
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("QrScanner", () => {
  it("shows how to allow the camera when permission is refused, and retries", async () => {
    cam.open.mockRejectedValueOnce(new DOMException("no", "NotAllowedError"));
    renderScanner();
    expect(await screen.findByText("Allow camera access to scan the table's QR code")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(cam.open).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(/Point your camera at the QR code on your table at Yeonnam Grill/)).toBeTruthy();
  });

  it("shows an unavailable state for other camera errors", async () => {
    cam.open.mockRejectedValueOnce(new DOMException("no", "NotFoundError"));
    renderScanner();
    expect(await screen.findByText("We can't use the camera here")).toBeTruthy();
  });

  it("posts the scanned text once, turns the camera off and shows a venue mismatch", async () => {
    cam.queue = ["  v1.other  "];
    reply({ ok: false, code: "VENUE_MISMATCH" });
    renderScanner();
    expect(await screen.findByText("This QR code is for a different place. Scan the code at Yeonnam Grill.")).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(`/api/slots/${SLOT}/check-in/qr`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ payload: "v1.other" }),
    });
    expect(cam.stop).toHaveBeenCalled();
    expect(router.refresh).not.toHaveBeenCalled();

    cam.queue = ["v1.good"];
    reply({ ok: true, already: false, checkedInCount: 2 });
    fireEvent.click(screen.getByRole("button", { name: "Scan again" }));
    expect(await screen.findByText("You're checked in")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Back to My schedule" }).getAttribute("href")).toBe("/my");
    // 성공 화면(인원·혜택 카드)은 서버가 다시 그린다(JT-406)
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it("says when the user was already checked in", async () => {
    cam.queue = ["v1.good"];
    reply({ ok: true, already: true, checkedInCount: null });
    renderScanner();
    expect(await screen.findByText("You'd already checked in to this table.")).toBeTruthy();
  });

  it.each([
    [{ ok: false, code: "RATE_LIMITED", retryAfterSeconds: 30 }, "Too many attempts. Wait a minute and try again."],
    [{ ok: false, code: "OUT_OF_WINDOW" }, en.errors.rpc.OUT_OF_WINDOW],
    [{ ok: false, code: "INVALID_QR" }, en.checkIn.scan.errors.INVALID_QR],
    [{ ok: false, code: "TIME_CONFLICT" }, en.errors.rpc.DEFAULT],
    [{ unexpected: true }, en.errors.rpc.DEFAULT],
  ])("maps the server answer %j to a message", async (body, message) => {
    cam.queue = ["v1.x"];
    reply(body);
    renderScanner();
    expect(await screen.findByText(message)).toBeTruthy();
  });

  it("shows the default message when the request fails", async () => {
    cam.queue = ["v1.x"];
    fetchMock.mockRejectedValueOnce(new TypeError("offline"));
    renderScanner();
    expect(await screen.findByText(en.errors.rpc.DEFAULT)).toBeTruthy();
  });

  it("turns the camera off when leaving the screen", async () => {
    const view = renderScanner();
    await screen.findByText(/Point your camera/);
    view.unmount();
    expect(cam.stop).toHaveBeenCalled();
  });
});
