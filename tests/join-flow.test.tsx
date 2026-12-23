// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../messages/en.json";
import { OnlineStatusProvider } from "@/components/shell/online-status";
import { FIRST_JOIN_SEEN_KEY, JoinFlowProvider, useJoinFlow } from "@/components/slot/join-flow";
import type { Booking } from "@/lib/slot/card-action";
import { requestJoin } from "@/lib/slot/join-requests";

const mocks = vi.hoisted(() => ({
  open: vi.fn(),
  openOnboarding: vi.fn(),
  show: vi.fn(),
  refresh: vi.fn(),
  join: vi.fn(),
  saveIntent: vi.fn(),
}));
vi.mock("@/components/shell/sign-in-prompt", () => ({
  useSignInPrompt: () => ({ open: mocks.open, openOnboarding: mocks.openOnboarding }),
}));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ show: mocks.show }) }));
vi.mock("@/lib/i18n/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));
vi.mock("@/lib/slot/actions", () => ({ joinSlotAction: mocks.join }));
vi.mock("@/lib/intent", () => ({ saveIntent: mocks.saveIntent }));

const SLOT_ID = "00000000-0000-4000-8000-00000000a001";
// 서울 기준 12월 20일 16:30
const DEADLINE = "2026-12-20T07:30:00.000Z";

function Trigger() {
  const flow = useJoinFlow();
  return (
    <>
      <button type="button" onClick={() => void flow.join(SLOT_ID)}>
        start
      </button>
      <button type="button" onClick={() => void flow.join(SLOT_ID, { shareSocial: true })}>
        start sharing
      </button>
    </>
  );
}

function renderFlow() {
  return render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Seoul">
      <OnlineStatusProvider>
        <JoinFlowProvider>
          <Trigger />
        </JoinFlowProvider>
      </OnlineStatusProvider>
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  window.localStorage.clear();
});
afterEach(cleanup);

describe("first join safety sheet", () => {
  it("keeps the share toggle value through the safety sheet (JT-211)", async () => {
    mocks.join
      .mockResolvedValueOnce({ kind: "needsSafety", cancelDeadline: DEADLINE, group: "dining" })
      .mockResolvedValueOnce({ kind: "joined", group: "dining" });
    renderFlow();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "start sharing" }));
    expect(mocks.join).toHaveBeenCalledWith(SLOT_ID, { safetyConfirmed: false, shareSocial: true });
    const sheet = await screen.findByRole("dialog", { name: "Before your first table" });
    await user.click(within(sheet).getByRole("button", { name: "Got it, join this table" }));
    expect(mocks.join).toHaveBeenLastCalledWith(SLOT_ID, { safetyConfirmed: true, shareSocial: true });
  });

  it("asks before the first join and calls join_slot only after Got it", async () => {
    mocks.join
      .mockResolvedValueOnce({ kind: "needsSafety", cancelDeadline: DEADLINE, group: "dining" })
      .mockResolvedValueOnce({ kind: "joined", group: "dining" });
    renderFlow();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "start" }));

    expect(mocks.join).toHaveBeenCalledWith(SLOT_ID, { safetyConfirmed: false, shareSocial: false });
    const sheet = await screen.findByRole("dialog", { name: "Before your first table" });
    const list = within(sheet).getByTestId("first-join-safety");
    expect(list.textContent).toContain("Meet at the public venue shown here.");
    expect(list.textContent).toContain("Tell a friend where you're going.");
    expect(list.textContent).toMatch(/You can cancel free until .*16:30\./);
    // 시트를 연 것만으로는 참여하지 않는다(서버가 needsSafety로 RPC 전에 멈춤)
    expect(mocks.refresh).not.toHaveBeenCalled();
    expect(mocks.show).not.toHaveBeenCalled();

    await user.click(within(sheet).getByRole("button", { name: "Got it, join this table" }));
    expect(mocks.join).toHaveBeenLastCalledWith(SLOT_ID, { safetyConfirmed: true, shareSocial: false });
    expect(mocks.show).toHaveBeenCalledWith({ message: "Joined this table" });
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem(FIRST_JOIN_SEEN_KEY)).toBe("1");
  });

  it("joins nothing when the guest closes the sheet with Not now", async () => {
    mocks.join.mockResolvedValueOnce({ kind: "needsSafety", cancelDeadline: DEADLINE, group: "tour" });
    renderFlow();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "start" }));
    const sheet = await screen.findByRole("dialog", { name: "Before your first group" });
    await user.click(within(sheet).getByRole("button", { name: "Not now" }));
    expect(mocks.join).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem(FIRST_JOIN_SEEN_KEY)).toBeNull();
  });

  it("does not ask again on this device once confirmed, even if that join failed", async () => {
    window.localStorage.setItem(FIRST_JOIN_SEEN_KEY, "1");
    mocks.join.mockResolvedValueOnce({ kind: "joined", group: "dining" });
    renderFlow();
    await userEvent.setup().click(screen.getByRole("button", { name: "start" }));
    expect(mocks.join).toHaveBeenCalledWith(SLOT_ID, { safetyConfirmed: true, shareSocial: false });
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("join results", () => {
  const CODES = [
    "WOMEN_ONLY",
    "SLOT_FULL",
    "ADULT_REQUIRED",
    "NOT_AVAILABLE",
    "SLOT_CLOSED",
  ] as const;

  it.each(CODES)("%s shows the docs/04 §4 copy without refreshing", async (code) => {
    window.localStorage.setItem(FIRST_JOIN_SEEN_KEY, "1");
    mocks.join.mockResolvedValueOnce({ kind: "failed", message: { kind: "message", key: code, values: {} } });
    renderFlow();
    await userEvent.setup().click(screen.getByRole("button", { name: "start" }));
    expect(mocks.show).toHaveBeenCalledWith({ tone: "error", message: en.errors.rpc[code] });
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it("NOT_AVAILABLE never reveals a block", () => {
    expect(en.errors.rpc.NOT_AVAILABLE).not.toMatch(/block/i);
  });

  it("PROFILE_INCOMPLETE shows the copy, keeps the join intent and opens onboarding", async () => {
    window.localStorage.setItem(FIRST_JOIN_SEEN_KEY, "1");
    mocks.join.mockResolvedValueOnce({ kind: "profileIncomplete" });
    renderFlow();
    await userEvent.setup().click(screen.getByRole("button", { name: "start" }));
    expect(mocks.show).toHaveBeenCalledWith({ tone: "error", message: en.errors.rpc.PROFILE_INCOMPLETE });
    expect(mocks.saveIntent).toHaveBeenCalledWith({ kind: "join", slotId: SLOT_ID });
    expect(mocks.openOnboarding).toHaveBeenCalledTimes(1);
  });

  it("opens the sign-in sheet when the session is gone", async () => {
    mocks.join.mockResolvedValueOnce({ kind: "signedOut" });
    renderFlow();
    await userEvent.setup().click(screen.getByRole("button", { name: "start" }));
    expect(mocks.open).toHaveBeenCalledWith({ kind: "join", slotId: SLOT_ID });
  });

  it("opens the swap dialog on TIME_CONFLICT", async () => {
    mocks.join.mockResolvedValueOnce({
      kind: "conflict",
      group: "dining",
      booking: {
        slotId: "00000000-0000-4000-8000-00000000b001",
        title: "Ramen night in Hongdae",
        startTime: "2026-12-20T10:00:00.000Z",
        endTime: "2026-12-20T11:30:00.000Z",
        role: "guest",
      },
    });
    renderFlow();
    await userEvent.setup().click(screen.getByRole("button", { name: "start" }));
    const dialog = await screen.findByRole("dialog", { name: "Swap to this table?" });
    expect(within(dialog).getByText("“Ramen night in Hongdae”")).toBeTruthy();
  });
});

describe("resumed joins", () => {
  it("runs a join handed over after sign-in through the same flow", async () => {
    mocks.join.mockResolvedValueOnce({ kind: "needsSafety", cancelDeadline: DEADLINE, group: "dining" });
    renderFlow();
    await act(async () => requestJoin(SLOT_ID));
    expect(mocks.join).toHaveBeenCalledWith(SLOT_ID, { safetyConfirmed: false, shareSocial: false });
    expect(await screen.findByRole("dialog", { name: "Before your first table" })).toBeTruthy();
  });

  it("picks up a request made before the flow mounted, once", async () => {
    mocks.join.mockResolvedValue({ kind: "joined", group: "dining" });
    requestJoin(SLOT_ID);
    await act(async () => void renderFlow());
    expect(mocks.join).toHaveBeenCalledTimes(1);
  });
});

describe("swap (JT-209)", () => {
  const BOOKING: Booking = {
    slotId: "00000000-0000-4000-8000-00000000b001",
    title: "Ramen night in Hongdae",
    startTime: "2026-12-20T10:00:00.000Z",
    endTime: "2026-12-20T11:30:00.000Z",
    role: "guest",
  };
  const CONFLICT = { kind: "conflict", group: "dining", booking: BOOKING };

  async function openDialog() {
    window.localStorage.setItem(FIRST_JOIN_SEEN_KEY, "1");
    mocks.join.mockResolvedValueOnce(CONFLICT);
    renderFlow();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "start" }));
    const dialog = await screen.findByRole("dialog", { name: "Swap to this table?" });
    return { user, dialog };
  }

  it("re-calls join_slot with swap and keeps the dialog pending until the answer", async () => {
    const { user, dialog } = await openDialog();
    let answer!: (value: unknown) => void;
    mocks.join.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const swapButton = within(dialog).getByRole("button", { name: "Swap and join" });
    await user.click(swapButton);

    expect(mocks.join).toHaveBeenLastCalledWith(SLOT_ID, { safetyConfirmed: true, shareSocial: false, swap: true });
    // 응답 전: 대화상자는 열린 채 버튼만 처리 중, 화면은 바뀌지 않는다
    expect(swapButton.getAttribute("aria-busy")).toBe("true");
    expect(screen.getByRole("dialog", { name: "Swap to this table?" })).toBeTruthy();
    expect(mocks.refresh).not.toHaveBeenCalled();

    await act(async () => answer({ kind: "joined", group: "dining", swapped: true }));
    expect(mocks.show).toHaveBeenCalledWith({ message: "Swapped to this table" });
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog", { name: "Swap to this table?" })).toBeNull();
  });

  it.each(["MULTIPLE_CONFLICTS", "HOST_CANNOT_SWAP", "ALREADY_CHECKED_IN_ELSEWHERE", "SLOT_FULL"] as const)(
    "%s shows its copy and changes nothing",
    async (code) => {
      const { user, dialog } = await openDialog();
      mocks.join.mockResolvedValueOnce({ kind: "failed", message: { kind: "message", key: code, values: {} } });
      await user.click(within(dialog).getByRole("button", { name: "Swap and join" }));
      expect(mocks.show).toHaveBeenCalledWith({ tone: "error", message: en.errors.rpc[code] });
      expect(mocks.refresh).not.toHaveBeenCalled();
    },
  );

  it("warns that swapping is a late cancellation once that table's cancel deadline has passed (D-9 G7)", async () => {
    window.localStorage.setItem(FIRST_JOIN_SEEN_KEY, "1");
    mocks.join.mockResolvedValueOnce({ ...CONFLICT, booking: { ...BOOKING, cancelDeadline: "2000-01-01T00:00:00.000Z" } });
    renderFlow();
    await userEvent.setup().click(screen.getByRole("button", { name: "start" }));
    const dialog = await screen.findByRole("dialog", { name: "Swap to this table?" });
    expect(within(dialog).getByTestId("swap-late-cancel").textContent).toBe(
      "The free cancellation time for that table has passed, so swapping lowers your manner score.",
    );
  });

  it("does not warn before the cancel deadline or when it is unknown", async () => {
    const { dialog } = await openDialog();
    expect(within(dialog).queryByTestId("swap-late-cancel")).toBeNull();
    cleanup();
    window.localStorage.setItem(FIRST_JOIN_SEEN_KEY, "1");
    mocks.join.mockResolvedValueOnce({ ...CONFLICT, booking: { ...BOOKING, cancelDeadline: "2999-01-01T00:00:00.000Z" } });
    renderFlow();
    await userEvent.setup().click(screen.getByRole("button", { name: "start" }));
    const later = await screen.findByRole("dialog", { name: "Swap to this table?" });
    expect(within(later).queryByTestId("swap-late-cancel")).toBeNull();
  });

  it("Keep my table closes without calling the server", async () => {
    const { user, dialog } = await openDialog();
    await user.click(within(dialog).getByRole("button", { name: "Keep my table" }));
    expect(mocks.join).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog", { name: "Swap to this table?" })).toBeNull();
  });

  it("swaps from a detected overlap opened by the card", async () => {
    function Card() {
      const flow = useJoinFlow();
      return (
        <button type="button" onClick={() => flow.openSwap(SLOT_ID, BOOKING, "dining")}>
          card swap
        </button>
      );
    }
    mocks.join.mockResolvedValueOnce({ kind: "joined", group: "dining", swapped: true });
    render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Seoul">
        <OnlineStatusProvider>
          <JoinFlowProvider>
            <Card />
          </JoinFlowProvider>
        </OnlineStatusProvider>
      </NextIntlClientProvider>,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "card swap" }));
    const dialog = await screen.findByRole("dialog", { name: "Swap to this table?" });
    expect(mocks.join).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Swap and join" }));
    expect(mocks.join).toHaveBeenCalledWith(SLOT_ID, { safetyConfirmed: true, shareSocial: false, swap: true });
    expect(mocks.show).toHaveBeenCalledWith({ message: "Swapped to this table" });
  });
});
