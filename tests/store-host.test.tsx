// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../messages/en.json";
import type { TrustStore } from "@/lib/trust/status";

const rpc = vi.hoisted(() => ({ saveStoreHost: vi.fn(), removeStoreHost: vi.fn() }));
vi.mock("@/lib/rpc/user", () => rpc);
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({}) }));
const refresh = vi.hoisted(() => vi.fn());
vi.mock("@/lib/i18n/navigation", () => ({ useRouter: () => ({ refresh }) }));

import { OnlineStatusProvider } from "@/components/shell/online-status";
import { StoreHost } from "@/components/trust/store-host";

const AREAS = [
  { code: "hongdae", label: "Hongdae" },
  { code: "myeongdong", label: "Myeongdong" },
];
const STORE: TrustStore = {
  name: "Mapo Kitchen",
  storeType: "guesthouse",
  areaCode: "hongdae",
  address: "Seoul Mapo-gu 1",
  url: "https://map.naver.com/p/1",
  urlKind: "naver_map",
  partner: null,
};

function renderStore(store: TrustStore | null) {
  return render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Seoul">
      <OnlineStatusProvider>
        <StoreHost store={store} areas={AREAS} />
      </OnlineStatusProvider>
    </NextIntlClientProvider>,
  );
}

async function click(element: Element) {
  await act(async () => {
    fireEvent.click(element);
  });
}

function fill(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

beforeEach(() => {
  rpc.saveStoreHost.mockReset();
  rpc.removeStoreHost.mockReset();
  refresh.mockReset();
});
afterEach(cleanup);

describe("StoreHost (JT-312)", () => {
  it("offers hosting as a store when there is none", () => {
    renderStore(null);
    expect(screen.getByTestId("store-host").textContent).toContain("Host for your hotel, guesthouse, restaurant or bar.");
    expect(screen.getByRole("button", { name: "Host as a store" })).toBeTruthy();
  });

  it("checks the fields before calling the server", async () => {
    renderStore(null);
    await click(screen.getByRole("button", { name: "Host as a store" }));
    fill("Map link or website", "https://naver.me/abc");
    await click(screen.getByRole("button", { name: "Save store" }));
    expect(rpc.saveStoreHost).not.toHaveBeenCalled();
    expect(screen.getByText("Enter the store name (up to 80 characters).")).toBeTruthy();
    expect(screen.getByText("Enter the address (up to 200 characters).")).toBeTruthy();
    expect(screen.getByLabelText("Map link or website").getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText(en.errors.rpc.INVALID_STORE_URL)).toBeTruthy();
  });

  it("saves a store, then refreshes", async () => {
    rpc.saveStoreHost.mockResolvedValue({ ok: true, data: { venueId: "v" } });
    renderStore(null);
    await click(screen.getByRole("button", { name: "Host as a store" }));
    fill("Store name", " Mapo Kitchen ");
    fireEvent.change(screen.getByLabelText("Store type"), { target: { value: "hotel" } });
    fireEvent.change(screen.getByLabelText("Area"), { target: { value: "myeongdong" } });
    fill("Address", "Seoul Jung-gu 2");
    fill("Map link or website", "https://place.map.kakao.com/1");
    await click(screen.getByRole("button", { name: "Save store" }));
    expect(rpc.saveStoreHost).toHaveBeenCalledWith(
      {},
      { p_name: "Mapo Kitchen", p_store_type: "hotel", p_area_code: "myeongdong", p_address: "Seoul Jung-gu 2", p_url: "https://place.map.kakao.com/1" },
    );
    expect(refresh).toHaveBeenCalled();
  });

  it("shows the server's link check on the link field", async () => {
    rpc.saveStoreHost.mockResolvedValue({ ok: false, kind: "business", code: "INVALID_STORE_URL", details: {} });
    renderStore(STORE);
    await click(screen.getByRole("button", { name: "Edit store" }));
    await click(screen.getByRole("button", { name: "Save store" }));
    expect(rpc.saveStoreHost).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText("Map link or website").getAttribute("aria-invalid")).toBe("true");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("shows the saved store with its link, and explains why it can't stop yet", async () => {
    rpc.removeStoreHost.mockResolvedValue({ ok: false, kind: "business", code: "STORE_HAS_TABLES", details: {} });
    renderStore(STORE);
    const summary = screen.getByTestId("store-summary");
    expect(summary.textContent).toContain("Mapo Kitchen");
    expect(summary.textContent).toContain("Guesthouse");
    expect(summary.textContent).toContain("Hongdae, Seoul Mapo-gu 1");
    const link = within(summary).getByRole("link", { name: "Naver Map" });
    expect(link.getAttribute("href")).toBe("https://map.naver.com/p/1");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");

    await click(screen.getByRole("button", { name: "Stop hosting as a store" }));
    const dialog = screen.getByRole("dialog", { name: "Stop hosting as a store?" });
    await click(within(dialog).getByRole("button", { name: "Stop hosting as a store" }));
    expect(within(dialog).getByRole("alert").textContent).toBe(en.errors.rpc.STORE_HAS_TABLES);
  });

  it("shows the linked partner place (JT-312b)", () => {
    renderStore({ ...STORE, partner: { nameKo: "연남 한상", nameEn: "Yeonnam Hansang" } });
    expect(screen.getByTestId("store-partner").textContent).toBe(
      "Linked to Yeonnam Hansang, a JoinTable partner. Tables you host there use its QR check-in and benefits, and guests see a Partner store badge.",
    );
    cleanup();
    renderStore(STORE);
    expect(screen.queryByTestId("store-partner")).toBeNull();
  });
});
