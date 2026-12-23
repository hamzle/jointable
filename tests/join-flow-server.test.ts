import { describe, expect, it, vi } from "vitest";
import type { Db } from "@/lib/rpc/call";
import { runJoinFlow } from "@/lib/slot/join";

const USER_ID = "00000000-0000-4000-a000-00000000000a";
const SLOT_ID = "00000000-0000-4000-c000-000000000001";
const OTHER_ID = "00000000-0000-4000-c000-000000000002";
const DEADLINE = "2026-12-20T07:30:00+00:00";

function fakeDb({
  userId = USER_ID as string | null,
  history = 0,
  historyError = false,
  rpcResult = { ok: true, slot_id: SLOT_ID, swapped: false } as unknown,
  onboarded = false,
} = {}) {
  const rpc = vi.fn(async () => ({ data: rpcResult, error: null }));
  const participants = vi.fn();
  const db = {
    auth: { getClaims: async () => ({ data: userId ? { claims: { sub: userId } } : null }) },
    rpc,
    from: (table: string) => ({
      select: () => ({
        eq: (_col: string, value: string) => {
          if (table === "participants") {
            participants(value);
            return Promise.resolve(
              historyError ? { count: null, error: { code: "XX000" } } : { count: history, error: null },
            );
          }
          if (table === "users") {
            return { maybeSingle: async () => ({ data: { is_onboarded: onboarded }, error: null }) };
          }
          return {
            maybeSingle: async () =>
              value === SLOT_ID
                ? { data: { cancel_deadline: DEADLINE, activity_categories: { group_code: "dining" } }, error: null }
                : {
                    data: {
                      id: OTHER_ID,
                      title: "Ramen night",
                      start_time: "2026-12-20T10:00:00+00:00",
                      end_time: "2026-12-20T11:30:00+00:00",
                      host_id: USER_ID,
                      cancel_deadline: "2026-12-20T08:00:00+00:00",
                    },
                    error: null,
                  },
          };
        },
      }),
    }),
  };
  return { db: db as unknown as Db, rpc, participants };
}

const input = { slotId: SLOT_ID, locale: "en" as const, safetyConfirmed: false };

describe("runJoinFlow", () => {
  it("stops before join_slot for a first-time guest", async () => {
    const { db, rpc, participants } = fakeDb();
    expect(await runJoinFlow(db, input)).toEqual({ kind: "needsSafety", cancelDeadline: DEADLINE, group: "dining" });
    expect(participants).toHaveBeenCalledWith(USER_ID);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("asks when the history lookup fails (never skips the safety note)", async () => {
    const { db, rpc } = fakeDb({ history: 3, historyError: true });
    expect((await runJoinFlow(db, input)).kind).toBe("needsSafety");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("joins directly with any past participation or after confirming", async () => {
    const past = fakeDb({ history: 1 });
    expect(await runJoinFlow(past.db, input)).toEqual({ kind: "joined", group: "dining", swapped: false });
    expect(past.rpc).toHaveBeenCalledWith("join_slot", { p_slot_id: SLOT_ID, p_swap: false, p_share_social: false });

    const confirmed = fakeDb();
    expect(await runJoinFlow(confirmed.db, { ...input, safetyConfirmed: true })).toEqual({ kind: "joined", group: "dining", swapped: false });
    expect(confirmed.participants).not.toHaveBeenCalled();
  });

  it("sends signed-out users to sign in without calling anything", async () => {
    const { db, rpc } = fakeDb({ userId: null });
    expect(await runJoinFlow(db, input)).toEqual({ kind: "signedOut" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("treats PROFILE_INCOMPLETE for an onboarded user as restricted, without the onboarding sheet (JT-803)", async () => {
    const confirmed = { ...input, safetyConfirmed: true };
    expect(
      await runJoinFlow(fakeDb({ rpcResult: { ok: false, code: "PROFILE_INCOMPLETE" }, onboarded: true }).db, confirmed),
    ).toEqual({ kind: "restricted" });
  });

  it("maps PROFILE_INCOMPLETE, TIME_CONFLICT and business errors", async () => {
    const confirmed = { ...input, safetyConfirmed: true };
    expect(await runJoinFlow(fakeDb({ rpcResult: { ok: false, code: "PROFILE_INCOMPLETE" } }).db, confirmed)).toEqual({
      kind: "profileIncomplete",
    });
    expect(await runJoinFlow(fakeDb({ rpcResult: { ok: false, code: "TERMS_UPDATED" } }).db, confirmed)).toEqual({
      kind: "consent",
    });
    expect(
      await runJoinFlow(fakeDb({ rpcResult: { ok: false, code: "TIME_CONFLICT", conflict_slot_id: OTHER_ID } }).db, confirmed),
    ).toEqual({
      kind: "conflict",
      group: "dining",
      booking: {
        slotId: OTHER_ID,
        title: "Ramen night",
        startTime: "2026-12-20T10:00:00+00:00",
        endTime: "2026-12-20T11:30:00+00:00",
        role: "host",
        cancelDeadline: "2026-12-20T08:00:00+00:00",
      },
    });
    expect(await runJoinFlow(fakeDb({ rpcResult: { ok: false, code: "NOT_AVAILABLE" } }).db, confirmed)).toEqual({
      kind: "failed",
      message: { kind: "message", key: "NOT_AVAILABLE", values: {} },
    });
  });

  it("swaps with p_swap=true without asking about the first join", async () => {
    const { db, rpc, participants } = fakeDb({ rpcResult: { ok: true, slot_id: SLOT_ID, swapped: true } });
    expect(await runJoinFlow(db, { ...input, swap: true })).toEqual({ kind: "joined", group: "dining", swapped: true });
    expect(participants).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledWith("join_slot", { p_slot_id: SLOT_ID, p_swap: true, p_share_social: false });
  });

  it("passes the detail page's share toggle as p_share_social (JT-211)", async () => {
    const { db, rpc } = fakeDb();
    await runJoinFlow(db, { ...input, safetyConfirmed: true, shareSocial: true });
    expect(rpc).toHaveBeenCalledWith("join_slot", { p_slot_id: SLOT_ID, p_swap: false, p_share_social: true });
    const swap = fakeDb({ rpcResult: { ok: true, slot_id: SLOT_ID, swapped: true } });
    await runJoinFlow(swap.db, { ...input, swap: true, shareSocial: true });
    expect(swap.rpc).toHaveBeenCalledWith("join_slot", { p_slot_id: SLOT_ID, p_swap: true, p_share_social: true });
  });

  it.each(["MULTIPLE_CONFLICTS", "HOST_CANNOT_SWAP", "ALREADY_CHECKED_IN_ELSEWHERE", "SLOT_FULL"])(
    "returns the %s copy for a refused swap",
    async (code) => {
      const { db } = fakeDb({ rpcResult: { ok: false, code } });
      expect(await runJoinFlow(db, { ...input, swap: true })).toEqual({
        kind: "failed",
        message: { kind: "message", key: code, values: {} },
      });
    },
  );
});
