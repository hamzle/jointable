// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import * as React from "react";
import { afterEach, describe, expect, it } from "vitest";
import en from "../messages/en.json";
import ko from "../messages/ko.json";
import { meterState, TableMeter, type TableMeterProps } from "@/components/slot/table-meter";

afterEach(cleanup);

function renderMeter(props: TableMeterProps, locale: "en" | "ko" = "en") {
  const ui = (p: TableMeterProps) => (
    <NextIntlClientProvider locale={locale} messages={locale === "en" ? en : ko} timeZone="Asia/Seoul">
      <TableMeter {...p} />
    </NextIntlClientProvider>
  );
  const result = render(ui(props));
  return { ...result, update: (next: TableMeterProps) => result.rerender(ui(next)) };
}

const seats = (kind: string) => document.querySelectorAll(`[data-seat="${kind}"]`);
const lines = () => [...document.querySelectorAll('[data-slot="table-meter"] p')].map((p) => p.textContent);

describe("TableMeter", () => {
  it("joined 3, min 4, max 6: 3 taken, 1 ember, 2 optional with two lines", () => {
    renderMeter({ joined: 3, min: 4, max: 6 });
    expect(seats("taken")).toHaveLength(3);
    expect(seats("needed")).toHaveLength(1);
    expect(seats("optional")).toHaveLength(2);
    expect(seats("needed")[0]!.className).toContain("border-ember-400");
    expect(seats("optional")[0]!.className).toContain("border-border");
    expect(lines()).toEqual(["3 of 6 seats taken", "1 more person confirms this table"]);
  });

  it("uses the Korean copy", () => {
    renderMeter({ joined: 3, min: 4, max: 6 }, "ko");
    expect(lines()).toEqual(["6자리 중 3자리가 찼어요", "1명이 더 오면 확정돼요"]);
    expect(screen.getByRole("img").getAttribute("aria-label")).toBe(
      "6자리 중 3자리가 찼어요. 확정까지 1명 더 필요해요.",
    );
  });

  it("joined 4, min 4, max 6: no ember ring and the confirmed copy", () => {
    renderMeter({ joined: 4, min: 4, max: 6 }, "ko");
    expect(seats("needed")).toHaveLength(0);
    expect(seats("optional")).toHaveLength(2);
    expect(lines()).toEqual(["6자리 중 4자리가 찼어요", "확정됨, 2자리 남았어요"]);
    expect(document.querySelector('[data-slot="table-meter"]')!.getAttribute("data-confirmed")).toBe("true");
  });

  it("exposes role=img with a label describing the state", () => {
    renderMeter({ joined: 3, min: 4, max: 6 });
    const img = screen.getByRole("img");
    expect(img.getAttribute("aria-label")).toBe("3 of 6 seats taken. 1 more person needed to confirm.");
    // 두 줄 문구는 같은 내용이라 보조기기에서 숨긴다
    expect(document.querySelector('[data-slot="table-meter"] [aria-hidden]')?.textContent).toContain(
      "3 of 6 seats taken",
    );
  });

  it.each([
    [{ joined: 1, min: 4, max: 6 }, "3 more people confirm this table", "3 more people needed to confirm."],
    [{ joined: 5, min: 4, max: 6 }, "Confirmed, 1 seat left", "Confirmed, 1 seat left."],
    [{ joined: 6, min: 4, max: 6 }, "Confirmed, no seats left", "Confirmed, no seats left."],
    [{ joined: 1, min: 3, max: 6, group: "tour" }, "2 more people confirm this group", "2 more people needed to confirm."],
  ])("copy for %o", (props, line2, ariaTail) => {
    renderMeter(props);
    expect(lines()[1]).toBe(line2);
    expect(screen.getByRole("img").getAttribute("aria-label")!.endsWith(ariaTail)).toBe(true);
  });

  it("shows initials in order and rings the host", () => {
    renderMeter({
      joined: 3,
      min: 4,
      max: 6,
      participants: [{ initial: "anna", isHost: true }, { initial: "Émile" }],
    });
    const taken = [...seats("taken")];
    expect(taken.map((s) => s.textContent)).toEqual(["A", "É", ""]);
    expect(taken[0]!.getAttribute("data-host")).toBe("true");
    expect(taken[0]!.className).toContain("ring-indigo-600");
    expect(taken[1]!.hasAttribute("data-host")).toBe(false);
  });

  it("renders more than 12 seats in a wrapping row", () => {
    renderMeter({ joined: 9, min: 4, max: 20 });
    expect(document.querySelectorAll("[data-seat]")).toHaveLength(20);
    expect(screen.getByRole("img").className).toContain("flex-wrap");
  });

  it("sizes plates for card (28px) and detail (36px)", () => {
    const { update } = renderMeter({ joined: 1, min: 2, max: 3 });
    expect(seats("taken")[0]!.className).toContain("size-7");
    update({ joined: 1, min: 2, max: 3, size: "detail" });
    expect(seats("taken")[0]!.className).toContain("size-9");
  });

  it("animates only the new plate when joined grows, never on first render", () => {
    const { update } = renderMeter({ joined: 3, min: 4, max: 6 });
    expect(document.querySelectorAll(".motion-safe\\:animate-plate-in")).toHaveLength(0);
    update({ joined: 4, min: 4, max: 6 });
    const animated = [...document.querySelectorAll('[data-seat="taken"]')].map((s) =>
      s.className.includes("motion-safe:animate-plate-in"),
    );
    expect(animated).toEqual([false, false, false, true]);
  });

  it("clamps impossible input", () => {
    expect(meterState({ joined: 9, min: 4, max: 6 })).toMatchObject({ joined: 6, left: 0, confirmed: true });
    expect(meterState({ joined: -2, min: 8, max: 6 })).toMatchObject({ joined: 0, min: 6, needed: 6 });
    expect(meterState({ joined: Number.NaN, min: 0, max: 0 })).toMatchObject({ joined: 0, min: 1, max: 1 });
  });
});
