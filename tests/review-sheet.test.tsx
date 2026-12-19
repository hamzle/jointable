// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../messages/en.json";

const submit = vi.hoisted(() => vi.fn());
const refresh = vi.hoisted(() => vi.fn());
vi.mock("@/lib/rpc/user", () => ({ submitReview: submit }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({}) }));
vi.mock("@/lib/i18n/navigation", () => ({ useRouter: () => ({ refresh }) }));

import { ReviewSheet, type ReviewTarget } from "@/components/review/review-sheet";
import { OnlineStatusProvider } from "@/components/shell/online-status";

const SLOT = "00000000-0000-4000-8000-00000000c001";
const MINA = "00000000-0000-4000-a000-00000000000b";
const LEO = "00000000-0000-4000-a000-00000000000c";
const TARGETS: ReviewTarget[] = [
  { userId: MINA, name: "Mina", host: true },
  { userId: LEO, name: "Leo", host: false },
];

function renderSheet() {
  const onOpenChange = vi.fn();
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Seoul">
      <OnlineStatusProvider>
        <ReviewSheet open onOpenChange={onOpenChange} slotId={SLOT} group="dining" targets={TARGETS} />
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
const send = () => screen.getByRole("button", { name: "Send ratings" });

beforeEach(() => {
  submit.mockReset();
  refresh.mockReset();
});
afterEach(cleanup);

describe("ReviewSheet", () => {
  it("lists each person with five stars and keeps Send disabled until someone is rated", async () => {
    renderSheet();
    screen.getByRole("dialog", { name: "How was your table?" });
    expect(screen.getAllByTestId("review-target").map((li) => li.querySelector("span")?.textContent)).toEqual(["Mina", "Leo"]);
    expect(screen.getByRole("group", { name: "Rating for Mina" })).toBeTruthy();
    expect(screen.getAllByRole("radio", { name: /stars?$/ })).toHaveLength(10);
    expect(send().getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByText("Rate at least one person to send.")).toBeTruthy();
    await click(send());
    expect(submit).not.toHaveBeenCalled();
  });

  it("sends only rated people with their tags, skipping the rest", async () => {
    submit.mockResolvedValue({ ok: true, data: { count: 1 } });
    const onOpenChange = renderSheet();
    const mina = screen.getByRole("group", { name: "Rating for Mina" });
    await click(mina.querySelectorAll("input")[4]!);
    // 별점을 준 뒤에만 태그가 보인다
    expect(screen.getAllByRole("group", { name: /^What stood out/ })).toHaveLength(1);
    await click(screen.getByRole("button", { name: "Friendly" }));
    await click(screen.getByRole("button", { name: "Good conversation" }));
    await click(screen.getByRole("button", { name: "Friendly" }));
    await click(send());
    expect(submit).toHaveBeenCalledWith(expect.anything(), {
      p_slot_id: SLOT,
      p_reviews: [{ reviewee_id: MINA, rating: 5, tags: ["good_conversation"] }],
    });
    expect(screen.getByRole("status").textContent).toBe("Thanks. Your rating was sent.");
    await click(screen.getByRole("button", { name: "Done" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(refresh).toHaveBeenCalled();
  });

  it("can skip someone after rating them", async () => {
    renderSheet();
    await click(screen.getByRole("group", { name: "Rating for Leo" }).querySelectorAll("input")[1]!);
    expect(send().getAttribute("aria-disabled")).toBeNull();
    await click(screen.getByRole("button", { name: "Skip Leo" }));
    expect(send().getAttribute("aria-disabled")).toBe("true");
  });

  it("shows the server's reason and keeps the ratings", async () => {
    submit.mockResolvedValue({ ok: false, kind: "business", code: "REVIEW_CLOSED", details: {} });
    renderSheet();
    await click(screen.getByRole("group", { name: "Rating for Mina" }).querySelectorAll("input")[3]!);
    await click(send());
    expect(screen.getByRole("alert").textContent).toBe(en.errors.rpc.REVIEW_CLOSED);
    expect(screen.getByRole("group", { name: "Rating for Mina" }).querySelectorAll("input")[3]).toHaveProperty("checked", true);
  });

  it("closes without sending on Not now", async () => {
    const onOpenChange = renderSheet();
    await click(screen.getByRole("button", { name: "Not now" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(submit).not.toHaveBeenCalled();
  });
});
