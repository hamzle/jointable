// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../messages/en.json";
import { OnlineStatusProvider } from "@/components/shell/online-status";
import { LeaveButton } from "@/components/slot-detail/leave-button";
import type { Db } from "@/lib/rpc/call";
import { runLeaveFlow } from "@/lib/slot/leave";

const mocks = vi.hoisted(() => ({
  leave: vi.fn(),
  show: vi.fn(),
  refresh: vi.fn(),
  replace: vi.fn(),
  open: vi.fn(),
}));
vi.mock("@/lib/slot/actions", () => ({ leaveSlotAction: mocks.leave }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ show: mocks.show }) }));
vi.mock("@/lib/i18n/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh, replace: mocks.replace }) }));
vi.mock("@/components/shell/sign-in-prompt", () => ({ useSignInPrompt: () => ({ open: mocks.open }) }));

const SLOT_ID = "00000000-0000-4000-8000-00000000a001";
const FUTURE = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
const PAST = new Date(Date.now() - 60 * 1000).toISOString();

function renderLeave(props: Partial<React.ComponentProps<typeof LeaveButton>> = {}) {
  return render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Seoul">
      <OnlineStatusProvider>
        <LeaveButton slotId={SLOT_ID} group="dining" cancelDeadline={FUTURE} hosting={false} joined={3} {...props} />
      </OnlineStatusProvider>
    </NextIntlClientProvider>,
  );
}

async function openSheet() {
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Leave this table" }));
  const sheet = await screen.findByRole("dialog", { name: "Leave this table?" });
  return { user, sheet };
}

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
});
afterEach(cleanup);

describe("runLeaveFlow", () => {
  function db(result: unknown) {
    const rpc = vi.fn(async () => ({ data: result, error: null }));
    return { db: { rpc } as unknown as Db, rpc };
  }

  it("maps the two success shapes", async () => {
    const before = db({ ok: true, late_cancel: false });
    expect(await runLeaveFlow(before.db, { slotId: SLOT_ID, locale: "en" })).toEqual({ kind: "left", late: false });
    expect(before.rpc).toHaveBeenCalledWith("leave_slot", { p_slot_id: SLOT_ID });
    expect(await runLeaveFlow(db({ ok: true, late_cancel: true }).db, { slotId: SLOT_ID, locale: "en" })).toEqual({
      kind: "left",
      late: true,
    });
    expect(await runLeaveFlow(db({ ok: true, slot_cancelled: true }).db, { slotId: SLOT_ID, locale: "en" })).toEqual({
      kind: "slotCancelled",
    });
  });

  it("maps NOT_JOINED to its copy and AUTH_REQUIRED to sign-in", async () => {
    expect(await runLeaveFlow(db({ ok: false, code: "NOT_JOINED" }).db, { slotId: SLOT_ID, locale: "en" })).toEqual({
      kind: "failed",
      message: { kind: "message", key: "NOT_JOINED", values: {} },
    });
    expect(await runLeaveFlow(db({ ok: false, code: "AUTH_REQUIRED" }).db, { slotId: SLOT_ID, locale: "en" })).toEqual({
      kind: "signedOut",
    });
  });
});

describe("LeaveButton", () => {
  it("asks before leaving and shows no late warning before the deadline", async () => {
    renderLeave();
    const { sheet } = await openSheet();
    expect(within(sheet).getByText("Your seat opens up for someone else.")).toBeTruthy();
    expect(within(sheet).queryByTestId("late-warning")).toBeNull();
    expect(mocks.leave).not.toHaveBeenCalled();
  });

  it("warns about a late cancellation after the deadline", async () => {
    renderLeave({ cancelDeadline: PAST });
    const { sheet } = await openSheet();
    expect(within(sheet).getByTestId("late-warning").textContent).toBe(
      "Leaving now counts as a late cancellation and lowers your reliability score.",
    );
  });

  it("tells a host that another guest takes over, or that the table is cancelled when alone", async () => {
    renderLeave({ hosting: true, joined: 3 });
    let { sheet } = await openSheet();
    expect(within(sheet).getByText("Another guest will become host.")).toBeTruthy();
    cleanup();
    renderLeave({ hosting: true, joined: 1 });
    ({ sheet } = await openSheet());
    expect(within(sheet).getByText("No one else has joined yet, so this table will be cancelled.")).toBeTruthy();
  });

  it("leaves only after confirming, stays pending until the answer, then refreshes", async () => {
    renderLeave();
    const { user, sheet } = await openSheet();
    let answer!: (value: unknown) => void;
    mocks.leave.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const confirm = within(sheet).getByRole("button", { name: "Leave this table" });
    await user.click(confirm);
    expect(mocks.leave).toHaveBeenCalledWith(SLOT_ID);
    expect(confirm.getAttribute("aria-busy")).toBe("true");
    expect(mocks.refresh).not.toHaveBeenCalled();

    await act(async () => answer({ kind: "left", late: false }));
    expect(mocks.show).toHaveBeenCalledWith({ message: "You left this table" });
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog", { name: "Leave this table?" })).toBeNull();
  });

  it("Stay closes without calling the server", async () => {
    renderLeave();
    const { user, sheet } = await openSheet();
    await user.click(within(sheet).getByRole("button", { name: "Stay" }));
    expect(mocks.leave).not.toHaveBeenCalled();
  });

  it("goes back to the feed when the table was cancelled", async () => {
    mocks.leave.mockResolvedValueOnce({ kind: "slotCancelled" });
    renderLeave({ hosting: true, joined: 1 });
    const { user, sheet } = await openSheet();
    await user.click(within(sheet).getByRole("button", { name: "Leave this table" }));
    expect(mocks.show).toHaveBeenCalledWith({ message: "You left, so this table was cancelled." });
    // 피드 이동은 시트가 닫히며 부른 history.back()의 popstate(별도 태스크, 없으면 1초 대기) 뒤에 일어난다.
    // 바로 확인하면 부하에 따라 popstate가 아직 오지 않아 실패하므로 이동을 기다린다.
    await vi.waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/"), { timeout: 2000 });
    expect(mocks.replace).toHaveBeenCalledTimes(1);
  });

  it("shows NOT_JOINED copy and re-reads the server state", async () => {
    mocks.leave.mockResolvedValueOnce({ kind: "failed", message: { kind: "message", key: "NOT_JOINED", values: {} } });
    renderLeave();
    const { user, sheet } = await openSheet();
    await user.click(within(sheet).getByRole("button", { name: "Leave this table" }));
    expect(mocks.show).toHaveBeenCalledWith({ tone: "error", message: en.errors.rpc.NOT_JOINED });
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
  });

  it("says group outside dining", async () => {
    renderLeave({ group: "tour" });
    expect(screen.getByRole("button", { name: "Leave this group" })).toBeTruthy();
  });
});
