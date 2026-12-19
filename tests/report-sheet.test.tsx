// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../messages/en.json";

const action = vi.hoisted(() => vi.fn());
vi.mock("@/lib/report/actions", () => ({ submitReportAction: action }));

import { ReportSheet, type ReportTarget } from "@/components/report/report-sheet";
import { OnlineStatusProvider } from "@/components/shell/online-status";

const SLOT = "00000000-0000-4000-8000-00000000c001";
const PERSON: ReportTarget = { kind: "person", userId: "00000000-0000-4000-a000-00000000000b", name: "Mina" };

function renderSheet(target: ReportTarget = PERSON) {
  const onOpenChange = vi.fn();
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Seoul">
      <OnlineStatusProvider>
        <ReportSheet open onOpenChange={onOpenChange} slotId={SLOT} target={target} />
      </OnlineStatusProvider>
    </NextIntlClientProvider>,
  );
  return onOpenChange;
}
async function click(el: Element) {
  await act(async () => {
    fireEvent.click(el);
  });
}
const send = () => screen.getByRole("button", { name: "Send report" });

beforeEach(() => action.mockReset());
afterEach(cleanup);

describe("ReportSheet", () => {
  it("lists the seven reasons and keeps Send report disabled until one is chosen", async () => {
    renderSheet();
    screen.getByRole("dialog", { name: "Report Mina" });
    const reasons = screen.getAllByRole("radio").map((r) => r.closest("label")?.textContent);
    expect(reasons).toEqual(["Harassment", "Felt unsafe", "No-show", "Fake profile", "Spam", "Social media misuse", "Other"]);
    expect(send().getAttribute("aria-disabled")).toBe("true");
    expect(send().getAttribute("aria-describedby")).toBeTruthy();
    expect(screen.getByText("Choose what happened to send a report.")).toBeTruthy();
    await click(send());
    expect(action).not.toHaveBeenCalled();
  });

  it("sends the reason and detail for the person, then thanks the user", async () => {
    action.mockResolvedValue({ kind: "sent" });
    renderSheet();
    await click(screen.getByRole("radio", { name: "Social media misuse" }));
    expect(send().getAttribute("aria-disabled")).toBeNull();
    fireEvent.change(screen.getByLabelText("Tell us more (optional)"), { target: { value: "Kept messaging me" } });
    expect(screen.getByText("17 of 500 characters")).toBeTruthy();
    await click(send());
    expect(action).toHaveBeenCalledWith({
      reason: "sns_misuse",
      detail: "Kept messaging me",
      slotId: SLOT,
      targetUserId: PERSON.kind === "person" ? PERSON.userId : null,
    });
    expect(screen.getByRole("status").textContent).toBe("Thanks. We'll review this.");
    expect(screen.queryByRole("button", { name: "Send report" })).toBeNull();
  });

  it("reports the table from the menu without a person", async () => {
    action.mockResolvedValue({ kind: "sent" });
    renderSheet({ kind: "table", group: "dining" });
    screen.getByRole("dialog", { name: "Report this table" });
    await click(screen.getByRole("radio", { name: "Spam" }));
    await click(send());
    expect(action).toHaveBeenCalledWith(expect.objectContaining({ reason: "spam", targetUserId: null, detail: "" }));
  });

  it("caps the detail at 500 characters", () => {
    renderSheet();
    expect(screen.getByLabelText("Tell us more (optional)").getAttribute("maxlength")).toBe("500");
  });

  it("shows a failure and keeps the form", async () => {
    action.mockResolvedValue({ kind: "failed", key: "AUTH_REQUIRED" });
    renderSheet();
    await click(screen.getByRole("radio", { name: "Harassment" }));
    await click(send());
    expect(screen.getByRole("alert").textContent).toBe(en.errors.rpc.AUTH_REQUIRED);
    expect(send()).toBeTruthy();
  });
});
