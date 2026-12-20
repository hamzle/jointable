// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../messages/en.json";

const send = vi.hoisted(() => vi.fn());
vi.mock("@/lib/venue-request/actions", () => ({ requestPlaceAction: send }));
vi.mock("@/lib/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("@/components/shell/sign-in-prompt", () => ({
  useSignInPrompt: () => ({ open: vi.fn(), openOnboarding: vi.fn() }),
}));

import { RequestForm } from "@/components/place-request/request-form";
import type { RequestCategory } from "@/lib/venue-request/options";

const CATEGORY: RequestCategory = {
  code: "dining_meal",
  label: "Korean Meal",
  group: "dining",
  defaultMin: 4,
  time: {
    minLeadHours: 3,
    maxLeadHours: 72,
    latestEndLocal: "22:00",
    nonPartnerMinLeadHours: 6,
    confirmHoursBefore: 1,
    nonPartnerConfirmHoursBefore: 3,
    requestLeadHours: 24,
    durationMin: 120,
  },
};
const ALTERNATIVES = [
  { id: "v1", name: "Gwangjang Table", walkMinutes: 5, areaLabel: "Jongno" },
  { id: "v2", name: "Insadong Kitchen", walkMinutes: null, areaLabel: "Jongno" },
];

function renderForm(alternatives = ALTERNATIVES) {
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Seoul">
      <RequestForm category={CATEGORY} alternatives={alternatives} />
    </NextIntlClientProvider>,
  );
}
async function click(el: Element) {
  await act(async () => {
    fireEvent.click(el);
  });
}
function chooseFirstTime() {
  const select = screen.getByTestId("request-time") as HTMLSelectElement;
  const first = [...select.options].find((o) => o.value && !o.disabled);
  if (!first) throw new Error("no time");
  fireEvent.change(select, { target: { value: first.value } });
  return first.value;
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-20T03:00:00.000Z"), toFake: ["Date"] });
  send.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("RequestForm (JT-701)", () => {
  it("offers times from the request deadline and shows 'Request by'", () => {
    renderForm();
    const select = screen.getByTestId("request-time") as HTMLSelectElement;
    const allowed = [...select.options].filter((o) => o.value && !o.disabled).map((o) => o.value);
    // 지금(12:00 서울) + 24시간 이후만 고를 수 있다
    expect(allowed[0]).toBe("2026-12-21T03:00:00.000Z");
    const value = chooseFirstTime();
    expect(value).toBe("2026-12-21T03:00:00.000Z");
    expect(screen.getByTestId("request-by").textContent).toBe("Request by Today 12:00");
    expect(screen.getByTestId("share-notice").textContent).toContain("We only share the group size, the time and your first name");
    expect(screen.getByText("Please don't include personal details.")).toBeTruthy();
  });

  it("Zod blocks over-long input before the server", async () => {
    renderForm();
    fireEvent.change(screen.getByLabelText(/Place name/), { target: { value: "x".repeat(121) } });
    fireEvent.change(screen.getByLabelText("Note for our team"), { target: { value: "y".repeat(501) } });
    await click(screen.getByRole("button", { name: "Send request" }));
    expect(send).not.toHaveBeenCalled();
    expect(screen.getAllByText("Use 120 characters or fewer.")).toHaveLength(1);
    expect(screen.getByText("Use 500 characters or fewer.")).toBeTruthy();
    expect(screen.getByText("Choose a date and time.")).toBeTruthy();
    expect(screen.getByLabelText(/Place name/).getAttribute("aria-invalid")).toBe("true");
  });

  it("shows REQUEST_TOO_SOON next to the time input", async () => {
    send.mockResolvedValue({ kind: "failed", field: "start", message: { key: "REQUEST_TOO_SOON", values: { hours: 24 } } });
    renderForm();
    fireEvent.change(screen.getByLabelText(/Place name/), { target: { value: "Hanok Bapsang" } });
    chooseFirstTime();
    await click(screen.getByRole("button", { name: "Send request" }));
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ category: "dining_meal", placeName: "Hanok Bapsang", partySize: 4, start: "2026-12-21T03:00:00.000Z" }),
    );
    const error = screen.getByTestId("request-start-error");
    expect(error.textContent).toBe("Place requests need at least 24 hours' notice.");
    expect(screen.getByTestId("request-time").getAttribute("aria-describedby")).toContain(error.id);
  });

  it("TOO_MANY_REQUESTS links to my requests; INVALID_INPUT shows the general message", async () => {
    send.mockResolvedValueOnce({ kind: "failed", field: "tooMany", message: { key: "TOO_MANY_REQUESTS", values: {} } });
    renderForm();
    fireEvent.change(screen.getByLabelText(/Place name/), { target: { value: "Hanok Bapsang" } });
    chooseFirstTime();
    await click(screen.getByRole("button", { name: "Send request" }));
    const alert = screen.getByTestId("request-error");
    expect(alert.textContent).toContain("You already have 2 open requests.");
    expect(within(alert).getByRole("link", { name: "See my requests" }).getAttribute("href")).toBe("/my");

    send.mockResolvedValueOnce({ kind: "failed", field: "form", message: { key: "INVALID_INPUT", values: {} } });
    await click(screen.getByRole("button", { name: "Send request" }));
    expect(screen.getByTestId("request-error").textContent).toBe("Please check the highlighted fields.");
  });

  it("changes to the sent screen", async () => {
    send.mockResolvedValue({ kind: "sent", requestId: "00000000-0000-4000-8000-00000000e001" });
    renderForm();
    fireEvent.change(screen.getByLabelText(/Place name/), { target: { value: "Hanok Bapsang" } });
    await click(screen.getByRole("button", { name: "More people" }));
    chooseFirstTime();
    await click(screen.getByRole("button", { name: "Send request" }));
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ partySize: 5 }));
    expect(screen.getByRole("heading", { name: "Request sent" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "See my requests" }).getAttribute("href")).toBe("/my");
  });

  it("shows up to the given partner places as a sure thing", () => {
    renderForm();
    const section = screen.getByTestId("alternatives");
    expect(within(section).getByText("Gwangjang Table")).toBeTruthy();
    expect(within(section).getByText("5 min walk from your hotel")).toBeTruthy();
    expect(within(section).getByText("Jongno")).toBeTruthy();
    expect(within(section).getByRole("link", { name: "Host at a partner place" }).getAttribute("href")).toBe("/slots/new");
    cleanup();
    renderForm([]);
    expect(screen.queryByTestId("alternatives")).toBeNull();
  });
});
