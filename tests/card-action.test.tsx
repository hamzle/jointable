// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../messages/en.json";
import { OnlineStatusProvider } from "@/components/shell/online-status";
import { CardActionButton } from "@/components/slot/card-action-button";
import { FIRST_JOIN_SEEN_KEY, JoinFlowProvider } from "@/components/slot/join-flow";
import {
  cardAction,
  findConflict,
  type Booking,
  type CardActionSlot,
  type FeedViewer,
} from "@/lib/slot/card-action";

const mocks = vi.hoisted(() => ({
  open: vi.fn(),
  show: vi.fn(),
  refresh: vi.fn(),
  join: vi.fn(),
}));
vi.mock("@/components/shell/sign-in-prompt", () => ({
  useSignInPrompt: () => ({ open: mocks.open, openOnboarding: vi.fn() }),
}));
vi.mock("@/components/ui/toast", () => ({
  useToast: () => ({ show: mocks.show }),
}));
vi.mock("@/lib/i18n/navigation", () => ({
  useRouter: () => ({ refresh: mocks.refresh }),
}));
vi.mock("@/lib/slot/actions", () => ({ joinSlotAction: mocks.join }));

const SLOT_ID = "00000000-0000-4000-8000-00000000a001";
const OTHER_ID = "00000000-0000-4000-8000-00000000b001";

// 서울 18:30~20:00
const slot: CardActionSlot = {
  id: SLOT_ID,
  status: "open",
  joined: 3,
  max: 6,
  womenOnly: false,
  startTime: "2026-12-20T09:30:00.000Z",
  endTime: "2026-12-20T11:00:00.000Z",
};

function booking(overrides: Partial<Booking> = {}): Booking {
  return {
    slotId: OTHER_ID,
    title: "Ramen night in Hongdae",
    startTime: "2026-12-20T10:00:00.000Z",
    endTime: "2026-12-20T11:30:00.000Z",
    role: "guest",
    ...overrides,
  };
}

const SIGNED_OUT: FeedViewer = { kind: "signedOut" };
function signedIn(
  gender: string | null = "female",
  bookings: Booking[] = [],
): FeedViewer {
  return { kind: "signedIn", gender, bookings };
}

// 04 S2 표의 6가지 조건
const CASES: {
  name: string;
  slot: CardActionSlot;
  viewer: FeedViewer;
  label: string;
  disabled: boolean;
  reason: string | null;
}[] = [
  {
    name: "can join",
    slot,
    viewer: signedIn(),
    label: "Join this table",
    disabled: false,
    reason: null,
  },
  {
    name: "time overlap detected",
    slot,
    viewer: signedIn("female", [booking()]),
    label: "Swap and join",
    disabled: false,
    reason: "Overlaps with “Ramen night in Hongdae”, which you've joined.",
  },
  {
    name: "full",
    slot: { ...slot, status: "full", joined: 6 },
    viewer: signedIn(),
    label: "Table is full",
    disabled: true,
    reason: "All seats are taken.",
  },
  {
    name: "women only, not female",
    slot: { ...slot, womenOnly: true },
    viewer: signedIn("male"),
    label: "Women-only table",
    disabled: true,
    reason: "Women-only tables are open to people who chose Female.",
  },
  {
    name: "already joined",
    slot,
    viewer: signedIn("male", [
      booking({
        slotId: SLOT_ID,
        startTime: slot.startTime,
        endTime: slot.endTime!,
      }),
    ]),
    label: "You're in",
    disabled: true,
    reason: "You've joined this table.",
  },
  {
    name: "signed out",
    slot,
    viewer: SIGNED_OUT,
    label: "Join this table",
    disabled: false,
    reason: null,
  },
];

function renderButton(s: CardActionSlot, viewer: FeedViewer, group = "dining") {
  return render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Seoul">
      <OnlineStatusProvider>
        <JoinFlowProvider>
          <CardActionButton slot={s} group={group} viewer={viewer} />
        </JoinFlowProvider>
      </OnlineStatusProvider>
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  // 첫 참여 안내는 join-flow 테스트에서 다룬다
  window.localStorage.setItem(FIRST_JOIN_SEEN_KEY, "1");
});
afterEach(cleanup);

describe("cardAction rules", () => {
  it("follows the precedence joined → full → women only → overlap → signed out → join", () => {
    const mine = booking({ slotId: SLOT_ID, role: "host" });
    expect(
      cardAction({ ...slot, status: "full" }, signedIn("male", [mine])),
    ).toEqual({ kind: "joined", hosting: true });
    expect(
      cardAction({ ...slot, joined: 6, womenOnly: true }, signedIn("male")),
    ).toEqual({ kind: "full" });
    expect(
      cardAction({ ...slot, womenOnly: true }, signedIn("male", [booking()])),
    ).toEqual({ kind: "womenOnly" });
    expect(cardAction({ ...slot, womenOnly: true }, SIGNED_OUT)).toEqual({
      kind: "signIn",
    });
    expect(
      cardAction({ ...slot, womenOnly: true }, signedIn("female")),
    ).toEqual({ kind: "join" });
  });

  it("leaves women-only to the server before onboarding (gender unknown)", () => {
    expect(cardAction({ ...slot, womenOnly: true }, signedIn(null))).toEqual({
      kind: "join",
    });
  });

  it("treats nonbinary and undisclosed like the server rule (female only)", () => {
    expect(
      cardAction({ ...slot, womenOnly: true }, signedIn("nonbinary")).kind,
    ).toBe("womenOnly");
    expect(
      cardAction({ ...slot, womenOnly: true }, signedIn("undisclosed")).kind,
    ).toBe("womenOnly");
  });

  it("detects overlap like tstzrange &&: touching ends do not overlap", () => {
    expect(
      findConflict(slot, [
        booking({
          startTime: slot.endTime!,
          endTime: "2026-12-20T12:00:00.000Z",
        }),
      ]),
    ).toBeNull();
    expect(
      findConflict(slot, [
        booking({
          startTime: "2026-12-20T08:00:00.000Z",
          endTime: slot.startTime,
        }),
      ]),
    ).toBeNull();
    expect(
      findConflict(slot, [
        booking({
          startTime: "2026-12-20T08:00:00.000Z",
          endTime: "2026-12-20T12:00:00.000Z",
        }),
      ])?.slotId,
    ).toBe(OTHER_ID);
    // 종료 시각을 모르면 미리 감지하지 않는다(서버가 판단)
    expect(
      findConflict({ ...slot, endTime: undefined }, [booking()]),
    ).toBeNull();
  });
});

describe("CardActionButton", () => {
  it.each(CASES)("$name", ({ slot: s, viewer, label, disabled, reason }) => {
    renderButton(s, viewer);
    const button = screen.getByRole("button", { name: label });
    expect(button.getAttribute("aria-disabled")).toBe(disabled ? "true" : null);
    if (reason) {
      const reasonEl = document.getElementById(
        button.getAttribute("aria-describedby")!,
      );
      expect(reasonEl?.textContent).toBe(reason);
    } else {
      expect(button.hasAttribute("aria-describedby")).toBe(false);
    }
  });

  it("says group instead of table outside dining and names hosting", () => {
    renderButton(slot, signedIn("female"), "tour");
    expect(
      screen.getByRole("button", { name: "Join this group" }),
    ).toBeTruthy();
    cleanup();
    renderButton(
      slot,
      signedIn("female", [booking({ slotId: SLOT_ID, role: "host" })]),
    );
    expect(screen.getByText("You're hosting this table.")).toBeTruthy();
  });

  it("opens the sign-in sheet with a join intent when signed out", async () => {
    renderButton(slot, SIGNED_OUT);
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Join this table" }));
    expect(mocks.open).toHaveBeenCalledWith({ kind: "join", slotId: SLOT_ID });
    expect(mocks.join).not.toHaveBeenCalled();
  });

  it("does nothing when a disabled button is pressed", async () => {
    renderButton({ ...slot, status: "full", joined: 6 }, signedIn());
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Table is full" }));
    expect(mocks.join).not.toHaveBeenCalled();
    expect(mocks.open).not.toHaveBeenCalled();
  });

  it("opens the swap dialog for a detected overlap without calling the server", async () => {
    renderButton(slot, signedIn("female", [booking()]));
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Swap and join" }));
    const dialog = await screen.findByRole("dialog", {
      name: "Swap to this table?",
    });
    expect(within(dialog).getByText("“Ramen night in Hongdae”")).toBeTruthy();
    expect(
      within(dialog).getByText(/You're already booked 19:00/),
    ).toBeTruthy();
    expect(
      within(dialog).getByRole("button", { name: "Keep my table" }),
    ).toBeTruthy();
    expect(mocks.join).not.toHaveBeenCalled();
  });

  it("opens the swap dialog when the server says TIME_CONFLICT without a local hint", async () => {
    const elsewhere = booking({
      slotId: "00000000-0000-4000-8000-00000000c001",
      startTime: "2026-12-21T09:00:00.000Z",
      endTime: "2026-12-21T10:00:00.000Z",
    });
    mocks.join.mockResolvedValue({
      kind: "conflict",
      group: "dining",
      booking: elsewhere,
    });
    renderButton(slot, signedIn("female", [elsewhere]));
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Join this table" }));
    expect(mocks.join).toHaveBeenCalledWith(SLOT_ID, { safetyConfirmed: true, shareSocial: false });
    const dialog = await screen.findByRole("dialog", {
      name: "Swap to this table?",
    });
    expect(within(dialog).getByText(`“${elsewhere.title}”`)).toBeTruthy();
  });

  it("refreshes after joining and shows the mapped error otherwise", async () => {
    mocks.join.mockResolvedValueOnce({ kind: "joined", group: "dining" });
    renderButton(slot, signedIn());
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Join this table" }));
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
    expect(mocks.show).toHaveBeenCalledWith({ message: "Joined this table" });

    mocks.join.mockResolvedValueOnce({
      kind: "failed",
      message: { kind: "message", key: "SLOT_FULL", values: {} },
    });
    await user.click(screen.getByRole("button", { name: "Join this table" }));
    expect(mocks.show).toHaveBeenCalledWith({
      tone: "error",
      message: en.errors.rpc.SLOT_FULL,
    });
  });
});
