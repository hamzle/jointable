import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { Db } from "@/lib/rpc/call";
import { runCancelRequest } from "@/lib/venue-request/flow";
import { timeLeft } from "@/lib/venue-request/format";
import { loadMyRequests, requestState } from "@/lib/venue-request/mine";

const NOW = new Date("2026-12-20T03:00:00.000Z");
const USER = "00000000-0000-4000-a000-00000000000a";

function row(id: string, status: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    status,
    category_code: "dining_meal",
    place_name: `Place ${id}`,
    desired_start: "2026-12-22T10:00:00.000Z",
    party_size: 4,
    approved_venue_id: null,
    approved_start: null,
    approved_end: null,
    approved_party_max: null,
    used_slot_id: null,
    reject_reason: null,
    updated_at: "2026-12-19T00:00:00.000Z",
    ...extra,
  };
}

type Result = { data: unknown; error?: { code: string } | null };
function fakeDb(tables: Record<string, Result>) {
  const calls: { table: string; ops: [string, ...unknown[]][] }[] = [];
  const from = (table: string) => {
    const call = { table, ops: [] as [string, ...unknown[]][] };
    calls.push(call);
    const result = tables[table] ?? { data: [] };
    const builder: Record<string, unknown> = {};
    for (const op of ["select", "eq", "or", "order", "limit", "in", "maybeSingle"]) {
      builder[op] = (...args: unknown[]) => {
        call.ops.push([op, ...args]);
        return builder;
      };
    }
    builder.then = (resolve: (v: unknown) => void) => resolve({ data: result.data, error: result.error ?? null });
    return builder;
  };
  return { db: { from } as unknown as Db, calls };
}

describe("requestState", () => {
  it("derives the card state, an approval past its window reads as expired", () => {
    expect(requestState({ status: "new", used_slot_id: null, approved_end: null }, NOW)).toBe("new");
    expect(requestState({ status: "contacting", used_slot_id: null, approved_end: null }, NOW)).toBe("contacting");
    expect(requestState({ status: "approved", used_slot_id: null, approved_end: "2026-12-21T00:00:00Z" }, NOW)).toBe("approved");
    expect(requestState({ status: "approved", used_slot_id: "s", approved_end: "2026-12-19T00:00:00Z" }, NOW)).toBe("used");
    expect(requestState({ status: "approved", used_slot_id: null, approved_end: "2026-12-20T03:00:00Z" }, NOW)).toBe("expired");
    expect(requestState({ status: "rejected", used_slot_id: null, approved_end: null }, NOW)).toBe("rejected");
    expect(requestState({ status: "expired", used_slot_id: null, approved_end: null }, NOW)).toBe("expired");
    expect(requestState({ status: "cancelled", used_slot_id: null, approved_end: null }, NOW)).toBe("cancelled");
  });
});

describe("loadMyRequests", () => {
  it("asks for open requests plus those finished within 14 days, open ones first", async () => {
    const fake = fakeDb({
      venue_requests: {
        data: [
          row("r-cancelled", "cancelled", { updated_at: "2026-12-19T12:00:00Z" }),
          row("r-approved", "approved", {
            approved_venue_id: "v-1",
            approved_start: "2026-12-21T09:00:00Z",
            approved_end: "2026-12-21T13:00:00Z",
            approved_party_max: 6,
          }),
          row("r-rejected", "rejected", { reject_reason: "no_group" }),
          row("r-odd", "rejected", { reject_reason: "weird", category_code: "gone" }),
          row("r-new", "new"),
        ],
      },
      venues: { data: [{ id: "v-1", name_ko: "망원 국수", name_en: "Mangwon Noodle House" }] },
      activity_categories: { data: [{ code: "dining_meal", group_code: "dining", allowed_venue_types: ["restaurant"] }] },
    });
    const list = await loadMyRequests(fake.db, { userId: USER, locale: "en", now: NOW, context: null });

    const requests = fake.calls.find((c) => c.table === "venue_requests")!;
    expect(requests.ops).toContainEqual(["eq", "user_id", USER]);
    expect(requests.ops).toContainEqual([
      "or",
      "status.in.(new,contacting),and(status.eq.approved,used_slot_id.is.null),updated_at.gte.2026-12-06T03:00:00.000Z",
    ]);
    expect(list.map((r) => [r.id, r.state])).toEqual([
      ["r-approved", "approved"],
      ["r-new", "new"],
      ["r-cancelled", "cancelled"],
      ["r-rejected", "rejected"],
      ["r-odd", "rejected"],
    ]);
    expect(list[0]).toMatchObject({ venueName: "Mangwon Noodle House", approvedPartyMax: 6, group: "dining" });
    expect(list[3]).toMatchObject({ rejectReason: "no_group" });
    // 모르는 사유는 other, 카테고리가 안 보이면 기본 그룹과 대안 없음
    expect(list[4]).toMatchObject({ rejectReason: "other", group: "dining", alternatives: [] });
    // 대안은 거절된 카테고리의 허용 유형으로 제휴 장소를 찾는다
    const venues = fake.calls.filter((c) => c.table === "venues");
    expect(venues.at(-1)?.ops).toContainEqual(["in", "venue_type", ["restaurant"]]);
  });

  it("keeps at most 10 and returns nothing without requests", async () => {
    const many = Array.from({ length: 12 }, (_, i) => row(`r${i}`, i < 3 ? "cancelled" : "new"));
    const list = await loadMyRequests(fakeDb({ venue_requests: { data: many } }).db, {
      userId: USER,
      locale: "en",
      now: NOW,
      context: null,
    });
    expect(list).toHaveLength(10);
    expect(list.every((r) => r.state === "new" || r.state === "cancelled")).toBe(true);
    expect(list.slice(0, 9).every((r) => r.state === "new")).toBe(true);

    const empty = fakeDb({ venue_requests: { data: [] } });
    expect(await loadMyRequests(empty.db, { userId: USER, locale: "en", now: NOW, context: null })).toEqual([]);
    expect(empty.calls).toHaveLength(1);
  });

  it("throws a classified error when the read fails", async () => {
    await expect(
      loadMyRequests(fakeDb({ venue_requests: { data: null, error: { code: "42501" } } }).db, {
        userId: USER,
        locale: "en",
        now: NOW,
        context: null,
      }),
    ).rejects.toMatchObject({ step: "requests", code: "42501" });
  });
});

describe("timeLeft", () => {
  it("rounds down to minutes", () => {
    expect(timeLeft(new Date("2026-12-22T05:30:00Z"), NOW)).toEqual({ key: "leftDays", values: { days: 2, hours: 2 } });
    expect(timeLeft(new Date("2026-12-20T05:59:59Z"), NOW)).toEqual({ key: "leftHours", values: { hours: 2, minutes: 59 } });
    expect(timeLeft(new Date("2026-12-20T03:45:00Z"), NOW)).toEqual({ key: "leftMinutes", values: { minutes: 45 } });
    expect(timeLeft(new Date("2026-12-20T02:00:00Z"), NOW)).toEqual({ key: "leftMinutes", values: { minutes: 0 } });
  });
});

describe("runCancelRequest", () => {
  const ID = "00000000-0000-4000-8000-00000000e001";
  const rpcDb = (result: unknown) => {
    const rpc = vi.fn(async () => ({ data: result, error: null }));
    return { db: { rpc } as unknown as Db, rpc };
  };

  it("cancels through cancel_venue_request", async () => {
    const fake = rpcDb({ ok: true });
    expect(await runCancelRequest(fake.db, ID, "en")).toEqual({ kind: "cancelled" });
    expect(fake.rpc).toHaveBeenCalledWith("cancel_venue_request", { p_request_id: ID });
  });

  it("maps REQUEST_NOT_CANCELLABLE and refuses a bad id without calling", async () => {
    expect(await runCancelRequest(rpcDb({ ok: false, code: "REQUEST_NOT_CANCELLABLE" }).db, ID, "en")).toEqual({
      kind: "failed",
      message: { key: "REQUEST_NOT_CANCELLABLE", values: {} },
    });
    const fake = rpcDb({ ok: true });
    expect(await runCancelRequest(fake.db, "nope", "en")).toEqual({
      kind: "failed",
      message: { key: "REQUEST_NOT_FOUND", values: {} },
    });
    expect(fake.rpc).not.toHaveBeenCalled();
    expect(await runCancelRequest(rpcDb({ ok: false, code: "AUTH_REQUIRED" }).db, ID, "en")).toEqual({ kind: "signedOut" });
  });
});
