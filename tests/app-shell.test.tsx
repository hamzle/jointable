// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../messages/en.json";
import { Button } from "@/components/ui/button";
import { OFFLINE_REASON_ID, OnlineStatusProvider } from "@/components/shell/online-status";
import { SignInPromptProvider } from "@/components/shell/sign-in-prompt";
import { TabBar } from "@/components/shell/tab-bar";
import { ToastProvider } from "@/components/ui/toast";
import { detectInAppBrowser, externalBrowserUrl } from "@/lib/browser/in-app";
import { INTENT_COOKIE, parseIntent, serializeIntent } from "@/lib/intent";

const auth = vi.hoisted(() => ({
  status: "signedOut" as "loading" | "signedIn" | "signedOut",
  hasCookie: false,
}));
vi.mock("@/components/shell/auth-status", () => ({
  useAuthStatus: () => auth.status,
  hasSessionCookie: () => auth.hasCookie,
}));
vi.mock("@/lib/auth/actions", () => ({ resumeIntentAction: vi.fn(async () => ({ kind: "none" })) }));
vi.mock("@/lib/i18n/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  Link: ({ href, ...rest }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...rest} />
  ),
}));

function renderWithIntl(ui: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Seoul">
      {ui}
    </NextIntlClientProvider>,
  );
}

function setOnline(online: boolean) {
  Object.defineProperty(window.navigator, "onLine", { configurable: true, get: () => online });
  act(() => {
    window.dispatchEvent(new Event(online ? "online" : "offline"));
  });
}

function clearIntentCookie() {
  document.cookie = `${INTENT_COOKIE}=; Path=/; Max-Age=0`;
}

afterEach(() => {
  cleanup();
  clearIntentCookie();
  setOnline(true);
});

describe("intent", () => {
  it("round-trips valid intents", () => {
    const join = { kind: "join", slotId: "00000000-0000-0000-0000-000000000001" } as const;
    expect(parseIntent(serializeIntent(join))).toEqual(join);
    expect(parseIntent(serializeIntent({ kind: "navigate", to: "/my" }))).toEqual({ kind: "navigate", to: "/my" });
  });

  it("rejects tampered or unknown values", () => {
    expect(parseIntent(undefined)).toBeNull();
    expect(parseIntent("%%%")).toBeNull();
    expect(parseIntent(encodeURIComponent(JSON.stringify({ kind: "navigate", to: "https://evil.example" })))).toBeNull();
    expect(parseIntent(encodeURIComponent(JSON.stringify({ kind: "join", slotId: "x" })))).toBeNull();
    expect(parseIntent(encodeURIComponent(JSON.stringify({ kind: "admin" })))).toBeNull();
  });
});

describe("in-app browser", () => {
  const ua = {
    kakaoIos:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 KAKAOTALK 10.8.0",
    lineAndroid:
      "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36 Line/14.0.0",
    instagramAndroid:
      "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36 Instagram 300.0.0",
    wechatIos:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.50",
    safari:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
  };

  it("detects the four in-app browsers and ignores regular ones", () => {
    expect(detectInAppBrowser(ua.kakaoIos)).toBe("kakaotalk");
    expect(detectInAppBrowser(ua.lineAndroid)).toBe("line");
    expect(detectInAppBrowser(ua.instagramAndroid)).toBe("instagram");
    expect(detectInAppBrowser(ua.wechatIos)).toBe("wechat");
    expect(detectInAppBrowser(ua.safari)).toBeNull();
  });

  it("builds an external-browser url per app", () => {
    const href = "https://jointable.example/slots/1?x=1";
    expect(externalBrowserUrl("kakaotalk", href, ua.kakaoIos)).toBe(
      `kakaotalk://web/openExternal?url=${encodeURIComponent(href)}`,
    );
    expect(externalBrowserUrl("line", href, ua.lineAndroid)).toBe(
      "https://jointable.example/slots/1?x=1&openExternalBrowser=1",
    );
    const intent = externalBrowserUrl("instagram", href, ua.instagramAndroid);
    expect(intent?.startsWith("intent://jointable.example/slots/1?x=1#Intent;scheme=https;package=com.android.chrome;")).toBe(true);
    expect(externalBrowserUrl("wechat", href, ua.wechatIos)).toBeNull();
  });
});

describe("Button offline", () => {
  it("blocks primary and secondary buttons and points to the offline reason", () => {
    const primary = vi.fn();
    const quiet = vi.fn();
    renderWithIntl(
      <OnlineStatusProvider>
        <Button onClick={primary} aria-describedby="hint">Join this table</Button>
        <Button variant="quiet" onClick={quiet}>Close</Button>
      </OnlineStatusProvider>,
    );
    setOnline(false);
    const button = screen.getByRole("button", { name: "Join this table" });
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.getAttribute("aria-describedby")).toBe(`hint ${OFFLINE_REASON_ID}`);
    fireEvent.click(button);
    expect(primary).not.toHaveBeenCalled();

    // 읽기·닫기 같은 quiet 버튼은 막지 않는다
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(quiet).toHaveBeenCalledTimes(1);

    setOnline(true);
    expect(button.hasAttribute("aria-disabled")).toBe(false);
    expect(button.getAttribute("aria-describedby")).toBe("hint");
    fireEvent.click(button);
    expect(primary).toHaveBeenCalledTimes(1);
  });

  it("does not block offlineSafe buttons", () => {
    const handler = vi.fn();
    renderWithIntl(
      <OnlineStatusProvider>
        <Button offlineSafe onClick={handler}>Open in browser</Button>
      </OnlineStatusProvider>,
    );
    setOnline(false);
    fireEvent.click(screen.getByRole("button", { name: "Open in browser" }));
    expect(handler).toHaveBeenCalledTimes(1);
  });
});

describe("TabBar", () => {
  beforeEach(() => {
    auth.status = "signedOut";
    auth.hasCookie = false;
  });

  function renderTabBar() {
    return renderWithIntl(
      <ToastProvider>
        <SignInPromptProvider>
          <TabBar />
        </SignInPromptProvider>
      </ToastProvider>,
    );
  }

  it("marks the current tab and exposes 4 links", () => {
    renderTabBar();
    const nav = screen.getByRole("navigation", { name: "Main" });
    expect(nav.querySelectorAll("a")).toHaveLength(4);
    expect(screen.getByRole("link", { name: "Tables" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("link", { name: "My" }).hasAttribute("aria-current")).toBe(false);
  });

  it.each([
    ["My", "/my"],
    ["Alerts", "/notifications"],
    ["Me", "/me"],
  ])("signed out: %s opens the sign-in sheet and keeps the intent", async (name, to) => {
    renderTabBar();
    const event = fireEvent.click(screen.getByRole("link", { name }));
    expect(event).toBe(false); // preventDefault → 이동하지 않음
    await waitFor(() => expect(screen.getByRole("dialog", { name: "Sign in to continue" })).toBeTruthy());
    const raw = document.cookie
      .split("; ")
      .find((c) => c.startsWith(`${INTENT_COOKIE}=`))
      ?.slice(INTENT_COOKIE.length + 1);
    expect(parseIntent(raw)).toEqual({ kind: "navigate", to });
  });

  it("signed in: tabs navigate without the sheet", () => {
    auth.status = "signedIn";
    renderTabBar();
    const event = fireEvent.click(screen.getByRole("link", { name: "My" }));
    expect(event).toBe(true);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.cookie.includes(INTENT_COOKIE)).toBe(false);
  });

  it("while the session is still loading, no session cookie means signed out", async () => {
    auth.status = "loading";
    renderTabBar();
    expect(fireEvent.click(screen.getByRole("link", { name: "Me" }))).toBe(false);
    await waitFor(() => expect(screen.getByRole("dialog", { name: "Sign in to continue" })).toBeTruthy());
  });

  it("while loading with a session cookie, the tab navigates (the page checks again)", () => {
    auth.status = "loading";
    auth.hasCookie = true;
    renderTabBar();
    expect(fireEvent.click(screen.getByRole("link", { name: "Me" }))).toBe(true);
  });

  it("Tables never asks for sign-in", () => {
    renderTabBar();
    expect(fireEvent.click(screen.getByRole("link", { name: "Tables" }))).toBe(true);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
