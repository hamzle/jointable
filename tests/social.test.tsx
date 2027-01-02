// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../messages/en.json";
import { OnlineStatusProvider } from "@/components/shell/online-status";
import { DetailLiveProvider, LiveAction, type LiveSlot } from "@/components/slot-detail/detail-live";
import { ShareToggle } from "@/components/slot-detail/share-toggle";
import { MemberAccounts } from "@/components/slot-detail/social-accounts";
import type { Db } from "@/lib/rpc/call";
import type { FeedViewer } from "@/lib/slot/card-action";
import { runShareFlow } from "@/lib/slot/sharing";
import { loadSlotSocial } from "@/lib/slot/social";

const mocks = vi.hoisted(() => ({
  share: vi.fn(),
  show: vi.fn(),
  refresh: vi.fn(),
  open: vi.fn(),
  join: vi.fn(),
  openSwap: vi.fn(),
}));
vi.mock("@/lib/slot/actions", () => ({ setSocialSharingAction: mocks.share }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ show: mocks.show }) }));
vi.mock("@/lib/i18n/navigation", () => ({
  useRouter: () => ({ refresh: mocks.refresh }),
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/components/shell/sign-in-prompt", () => ({ useSignInPrompt: () => ({ open: mocks.open }) }));
vi.mock("@/components/slot/join-flow", () => ({ useJoinFlow: () => ({ join: mocks.join, openSwap: mocks.openSwap }) }));
vi.mock("@/lib/realtime/use-slot-updates", () => ({ useSlotUpdates: () => "live" }));

const SLOT_ID = "00000000-0000-4000-8000-00000000a001";
const USER_ID = "00000000-0000-4000-a000-00000000000a";
const HOUR = 60 * 60 * 1000;

const slot: LiveSlot = {
  id: SLOT_ID,
  status: "open",
  joined: 2,
  min: 4,
  max: 6,
  group: "dining",
  womenOnly: false,
  startTime: new Date(Date.now() + 26 * HOUR).toISOString(),
  endTime: new Date(Date.now() + 27.5 * HOUR).toISOString(),
  cancelDeadline: new Date(Date.now() + 24 * HOUR).toISOString(),
  participants: [],
};

function joinedViewer(shareSocial: boolean): FeedViewer {
  return {
    kind: "signedIn",
    gender: "female",
    bookings: [
      { slotId: SLOT_ID, title: "Dinner", startTime: slot.startTime, endTime: slot.endTime, role: "guest", status: "joined", shareSocial },
    ],
  };
}
const guestViewer: FeedViewer = { kind: "signedIn", gender: "female", bookings: [] };

function renderToggle({
  viewer,
  hasLink = true,
  started = false,
  withAction = false,
}: {
  viewer: FeedViewer;
  hasLink?: boolean;
  started?: boolean;
  withAction?: boolean;
}) {
  return render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Seoul">
      <OnlineStatusProvider>
        <DetailLiveProvider slot={slot} viewer={viewer} social={{ hasLink, started }}>
          <ShareToggle />
          {withAction ? <LiveAction /> : null}
        </DetailLiveProvider>
      </OnlineStatusProvider>
    </NextIntlClientProvider>,
  );
}

const toggle = () => screen.getByRole("checkbox", { name: "Share my social accounts with this table" });

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
});
afterEach(cleanup);

describe("runShareFlow", () => {
  function db(result: unknown) {
    const rpc = vi.fn(async () => ({ data: result, error: null }));
    return { db: { rpc } as unknown as Db, rpc };
  }

  it("calls set_social_sharing and maps the result", async () => {
    const ok = db({ ok: true });
    expect(await runShareFlow(ok.db, { slotId: SLOT_ID, share: true, locale: "en" })).toEqual({ kind: "saved", share: true });
    expect(ok.rpc).toHaveBeenCalledWith("set_social_sharing", { p_slot_id: SLOT_ID, p_share: true });
    expect(await runShareFlow(db({ ok: false, code: "NOT_JOINED_OR_STARTED" }).db, { slotId: SLOT_ID, share: true, locale: "en" })).toEqual({
      kind: "failed",
      message: { kind: "message", key: "NOT_JOINED_OR_STARTED", values: {} },
    });
    expect(await runShareFlow(db({ ok: false, code: "AUTH_REQUIRED" }).db, { slotId: SLOT_ID, share: false, locale: "en" })).toEqual({
      kind: "signedOut",
    });
  });
});

describe("loadSlotSocial", () => {
  function fakeDb(userId: string | null, rows: unknown[], ownCount: number, storeRows: unknown[] = []) {
    const rpc = vi.fn(async (name: string) => ({ data: name === "get_slot_host_store" ? storeRows : rows, error: null }));
    const from = vi.fn(() => ({
      select: () => ({ eq: async () => ({ count: ownCount, error: null }) }),
    }));
    const db = { auth: { getClaims: async () => ({ data: userId ? { claims: { sub: userId } } : null }) }, rpc, from };
    return { db: db as unknown as Db, rpc, from };
  }

  it("does not ask the server when signed out (badges only)", async () => {
    const { db, rpc, from } = fakeDb(null, [], 0);
    expect(await loadSlotSocial(db, SLOT_ID)).toEqual({ accounts: {}, hasLink: false });
    expect(rpc).not.toHaveBeenCalled();
    expect(from).not.toHaveBeenCalled();
  });

  it("groups the readable accounts by person and marks verified ones", async () => {
    const host = "00000000-0000-4000-a000-0000000000b1";
    const { db, rpc } = fakeDb(
      USER_ID,
      [
        { out_user_id: host, out_role: "host", out_platform: "instagram", out_handle: "anna", out_verification: "verified_oauth" },
        { out_user_id: host, out_role: "host", out_platform: "line", out_handle: "anna.l", out_verification: "unverified" },
      ],
      1,
      [{ out_user_id: host, out_name: "Mapo Kitchen", out_url: "https://map.naver.com/p/1", out_kind: "naver_map" }],
    );
    expect(await loadSlotSocial(db, SLOT_ID)).toEqual({
      accounts: {
        [host]: [
          { platform: "instagram", handle: "anna", verified: true },
          { platform: "line", handle: "anna.l", verified: false },
        ],
      },
      hasLink: true,
      stores: { [host]: { name: "Mapo Kitchen", url: "https://map.naver.com/p/1", kind: "naver_map" } },
    });
    expect(rpc).toHaveBeenCalledWith("get_slot_host_store", { p_slot_id: SLOT_ID });
    expect(rpc).toHaveBeenCalledWith("get_slot_social_links", { p_slot_id: SLOT_ID });
  });
});

describe("ShareToggle", () => {
  it("is not shown when signed out", () => {
    renderToggle({ viewer: { kind: "signedOut" } });
    expect(screen.queryByTestId("share-toggle")).toBeNull();
  });

  it("shows the host a note instead of a toggle (D-21, JT-311)", () => {
    const viewer = joinedViewer(true);
    if (viewer.kind === "signedIn") viewer.bookings[0] = { ...viewer.bookings[0]!, role: "host" };
    renderToggle({ viewer });
    expect(screen.queryByTestId("share-toggle")).toBeNull();
    expect(screen.getByTestId("share-host-note").textContent).toBe(
      "You're the host, so people who are signed in can see your social account.",
    );
  });

  it("is disabled with a link to Me and never calls the server without a social account (G6)", async () => {
    renderToggle({ viewer: joinedViewer(false), hasLink: false });
    expect(toggle()).toHaveProperty("disabled", true);
    expect(screen.getByRole("link", { name: "Add an account in Me" }).getAttribute("href")).toBe("/me");
    await userEvent.setup().click(toggle());
    expect(mocks.share).not.toHaveBeenCalled();
  });

  it("before joining, hands the value to Join this table instead of calling the server", async () => {
    mocks.join.mockResolvedValue(undefined);
    renderToggle({ viewer: guestViewer, withAction: true });
    const user = userEvent.setup();
    expect(toggle()).toHaveProperty("checked", false);
    await user.click(toggle());
    expect(toggle()).toHaveProperty("checked", true);
    expect(mocks.share).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Join this table" }));
    expect(mocks.join).toHaveBeenCalledWith(SLOT_ID, { shareSocial: true });
  });

  it("after joining, turns sharing on through set_social_sharing and shows the answer", async () => {
    mocks.share.mockResolvedValue({ kind: "saved", share: true });
    renderToggle({ viewer: joinedViewer(false) });
    await userEvent.setup().click(toggle());
    expect(mocks.share).toHaveBeenCalledWith(SLOT_ID, true);
    expect(toggle()).toHaveProperty("checked", true);
    expect(mocks.show).toHaveBeenCalledWith({ message: "Your accounts are shared with this table" });
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
  });

  it("keeps the old value and shows the copy when the server refuses", async () => {
    mocks.share.mockResolvedValue({ kind: "failed", message: { kind: "message", key: "NOT_JOINED_OR_STARTED", values: {} } });
    renderToggle({ viewer: joinedViewer(false) });
    await userEvent.setup().click(toggle());
    expect(toggle()).toHaveProperty("checked", false);
    expect(mocks.show).toHaveBeenCalledWith({ tone: "error", message: "You can't change sharing for this table now." });
  });

  it("after the start, cannot be turned on", async () => {
    renderToggle({ viewer: joinedViewer(false), started: true });
    expect(toggle()).toHaveProperty("disabled", true);
    expect(screen.getByText("Sharing can't be turned on after the table starts.")).toBeTruthy();
    await userEvent.setup().click(toggle());
    expect(mocks.share).not.toHaveBeenCalled();
  });

  it("after the start, can still be turned off", async () => {
    mocks.share.mockResolvedValue({ kind: "saved", share: false });
    renderToggle({ viewer: joinedViewer(true), started: true });
    expect(toggle()).toHaveProperty("disabled", false);
    expect(toggle()).toHaveProperty("checked", true);
    await userEvent.setup().click(toggle());
    expect(mocks.share).toHaveBeenCalledWith(SLOT_ID, false);
    expect(toggle()).toHaveProperty("checked", false);
  });
});

describe("MemberAccounts", () => {
  function renderAccounts() {
    return render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Seoul">
        <OnlineStatusProvider>
          <MemberAccounts
            name="Anna"
            group="dining"
            accounts={[
              { platform: "instagram", handle: "anna.k", verified: true },
              { platform: "kakaotalk", handle: "annak", verified: false },
            ]}
          />
        </OnlineStatusProvider>
      </NextIntlClientProvider>,
    );
  }

  it("shows the leaving notice before opening the profile in a new tab", async () => {
    renderAccounts();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "View accounts for Anna" }));
    const sheet = await screen.findByRole("dialog", { name: "Anna's accounts" });
    expect(within(sheet).getByText("anna.k")).toBeTruthy();
    expect(within(sheet).getByText("Account verified")).toBeTruthy();
    // 링크는 안내 전에는 없다
    expect(within(sheet).queryByRole("link")).toBeNull();

    await user.click(within(sheet).getByRole("button", { name: "Open Instagram profile" }));
    const notice = await screen.findByRole("dialog", { name: "You're leaving JoinTable" });
    const link = within(notice).getByRole("link", { name: "Continue to Instagram" });
    expect(link.getAttribute("href")).toBe("https://www.instagram.com/anna.k/");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");

    await user.click(within(notice).getByRole("button", { name: "Back" }));
    expect(await screen.findByRole("dialog", { name: "Anna's accounts" })).toBeTruthy();
  });

  it("shows the host's store first and opens it after the leaving notice (JT-312)", async () => {
    render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Seoul">
        <OnlineStatusProvider>
          <MemberAccounts
            name="Mina"
            group="dining"
            accounts={[]}
            store={{ name: "Mapo Kitchen", url: "https://map.naver.com/p/1", kind: "naver_map" }}
          />
        </OnlineStatusProvider>
      </NextIntlClientProvider>,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "View accounts for Mina" }));
    const sheet = await screen.findByRole("dialog", { name: "Mina's accounts" });
    expect(within(sheet).getByTestId("host-store").textContent).toContain("Mapo Kitchen");
    expect(within(sheet).queryByRole("link")).toBeNull();
    await user.click(within(sheet).getByRole("button", { name: "Open Naver Map profile" }));
    const notice = await screen.findByRole("dialog", { name: "You're leaving JoinTable" });
    const link = within(notice).getByRole("link", { name: "Continue to Naver Map" });
    expect(link.getAttribute("href")).toBe("https://map.naver.com/p/1");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
  });

  it("copies the ID for platforms without a public profile link", async () => {
    renderAccounts();
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
    await user.click(screen.getByRole("button", { name: "View accounts for Anna" }));
    const sheet = await screen.findByRole("dialog", { name: "Anna's accounts" });
    expect(within(sheet).getByText(/KakaoTalk has no public profile link/)).toBeTruthy();
    await user.click(within(sheet).getByRole("button", { name: "Copy ID for KakaoTalk" }));
    expect(writeText).toHaveBeenCalledWith("annak");
    expect(mocks.show).toHaveBeenCalledWith({ message: "KakaoTalk ID copied" });
  });
});
