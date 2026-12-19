// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../messages/en.json";

const unblock = vi.hoisted(() => vi.fn());
const refresh = vi.hoisted(() => vi.fn());
vi.mock("@/lib/block/actions", () => ({ unblockUserAction: unblock }));
vi.mock("@/lib/i18n/navigation", () => ({ useRouter: () => ({ refresh }) }));

import { BlockedRows, type BlockedRow } from "@/components/blocks/blocked-rows";
import { ToastProvider } from "@/components/ui/toast";

const ROWS: BlockedRow[] = [
  { userId: "00000000-0000-4000-a000-00000000000b", name: "Mina", blockedOn: "Blocked Dec 19" },
  { userId: "00000000-0000-4000-a000-00000000000c", name: "Leo", blockedOn: "Blocked Dec 18" },
];

function renderRows() {
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Seoul">
      <ToastProvider>
        <BlockedRows rows={ROWS} />
      </ToastProvider>
    </NextIntlClientProvider>,
  );
}
async function click(el: Element) {
  await act(async () => {
    fireEvent.click(el);
  });
}

beforeEach(() => {
  unblock.mockReset();
  refresh.mockReset();
});
afterEach(cleanup);

describe("BlockedRows", () => {
  it("lists blocked people with their date and a labelled Unblock button", () => {
    renderRows();
    const items = screen.getAllByRole("listitem").map((li) => li.textContent);
    expect(items).toEqual(["MinaBlocked Dec 19Unblock", "LeoBlocked Dec 18Unblock"]);
    screen.getByRole("button", { name: "Unblock Leo" });
  });

  it("unblocks, tells the user and reloads the list", async () => {
    unblock.mockResolvedValue({ kind: "done" });
    renderRows();
    await click(screen.getByRole("button", { name: "Unblock Mina" }));
    expect(unblock).toHaveBeenCalledWith(ROWS[0]!.userId);
    expect(screen.getByText("Mina is unblocked.")).toBeTruthy();
    expect(refresh).toHaveBeenCalled();
  });

  it("shows a failure under that row and keeps the list", async () => {
    unblock.mockResolvedValue({ kind: "failed", key: "DEFAULT" });
    renderRows();
    await click(screen.getByRole("button", { name: "Unblock Leo" }));
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toBe(en.errors.rpc.DEFAULT);
    expect(screen.getByRole("button", { name: "Unblock Leo" }).getAttribute("aria-describedby")).toBe(alert.id);
    expect(refresh).not.toHaveBeenCalled();
  });
});
