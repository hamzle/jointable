import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { PostgrestError } from "@supabase/supabase-js";
import { createTranslator } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../messages/en.json";
import ko from "../messages/ko.json";
import { callRpc, type Db } from "@/lib/rpc/call";
import { ACTION_CODES, OPERATOR_CODES, RPC_ERROR_CODES } from "@/lib/rpc/codes";
import { rpcErrorMessage } from "@/lib/rpc/messages";
import { parseRpcResult, type RpcFailure } from "@/lib/rpc/result";
import { createSlotOk, emptyOk, issueCheckinCodeOk, joinSlotOk } from "@/lib/rpc/schemas";
import { getSlotSocialLinks, joinSlot, listMyBlocks } from "@/lib/rpc/user";

const SLOT_ID = "00000000-0000-4000-c000-000000000001";
const pgError = (message: string, code = "23514"): PostgrestError =>
  ({ message, code, details: "Failing row contains (secret@example.com)", hint: "", name: "PostgrestError" }) as PostgrestError;

// rpc()만 흉내 내는 클라이언트
function fakeDb(response: { data: unknown; error: PostgrestError | null } | Error): Db {
  return {
    rpc: vi.fn(async () => {
      if (response instanceof Error) throw response;
      return response;
    }),
  } as unknown as Db;
}

const business = (code: string, details: Record<string, unknown> = {}) =>
  parseRpcResult("test_rpc", { data: { ok: false, code, ...details }, error: null }, emptyOk) as RpcFailure;

let errorSpy: ReturnType<typeof vi.spyOn>;
let warnSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("error codes and messages", () => {
  const exceptions = new Set<string>([...ACTION_CODES, ...OPERATOR_CODES]);

  it("lists the exceptions explicitly", () => {
    expect([...ACTION_CODES].sort()).toEqual(["HOST_VERIFICATION_REQUIRED", "TIME_CONFLICT", "VENUE_APPROVAL_REQUIRED"]);
    expect([...OPERATOR_CODES].sort()).toEqual([
      "INVALID_DECISION", "INVALID_METHOD", "INVALID_REASON", "INVALID_WINDOW", "LINK_NOT_FOUND", "REQUEST_NOT_OPEN",
    ]);
  });

  it.each([
    ["en", en.errors.rpc],
    ["ko", ko.errors.rpc],
  ])("%s has a message for every code except the exceptions", (_, rpc) => {
    const missing = RPC_ERROR_CODES.filter((c) => !exceptions.has(c) && !(c in rpc));
    expect(missing).toEqual([]);
    expect(rpc.DEFAULT).toBeTruthy();
  });

  it("has no messages for unknown codes or exceptions (so nothing drifts)", () => {
    const known = new Set<string>([...RPC_ERROR_CODES, "DEFAULT"]);
    expect(Object.keys(en.errors.rpc).filter((k) => !known.has(k) || exceptions.has(k))).toEqual([]);
  });

  it("uses the same variables in en and ko", () => {
    const vars = (s: string) => [...s.matchAll(/\{(\w+)[,}]/g)].map((m) => m[1]).sort();
    for (const [key, text] of Object.entries(en.errors.rpc)) {
      expect(vars(ko.errors.rpc[key as keyof typeof ko.errors.rpc]), key).toEqual(vars(text));
    }
  });

  it("covers every code the SQL migrations return", () => {
    const dir = join(__dirname, "..", "supabase", "migrations");
    const sql = readdirSync(dir).map((f) => readFileSync(join(dir, f), "utf8")).join("\n");
    const returned = new Set([...sql.matchAll(/'code',\s*'([A-Z_]+)'/g)].map((m) => m[1]));
    const listed = new Set<string>(RPC_ERROR_CODES);
    expect([...returned].filter((c) => !listed.has(c))).toEqual([]);
  });
});

describe("parseRpcResult", () => {
  it("returns typed data on success and drops unknown fields", () => {
    const outcome = parseRpcResult("join_slot", { data: { ok: true, slot_id: SLOT_ID, swapped: false, extra: 1 }, error: null }, joinSlotOk);
    expect(outcome).toEqual({ ok: true, data: { slot_id: SLOT_ID, swapped: false } });
  });

  it("keeps a 6-digit check-in code (ok response that has a code field)", () => {
    const outcome = parseRpcResult("issue_checkin_code", { data: { ok: true, code: "012345", host_checked_in: true }, error: null }, issueCheckinCodeOk);
    expect(outcome).toEqual({ ok: true, data: { code: "012345", host_checked_in: true } });
  });

  it("returns a business failure with details", () => {
    expect(business("TIME_CONFLICT", { conflict_slot_id: SLOT_ID })).toEqual({
      ok: false, kind: "business", code: "TIME_CONFLICT", details: { conflict_slot_id: SLOT_ID },
    });
  });

  it("maps an unknown code to the default message", () => {
    const failure = business("BRAND_NEW_CODE");
    expect(failure).toMatchObject({ ok: false, kind: "unknown_code", code: "BRAND_NEW_CODE" });
    expect(rpcErrorMessage(failure, "en")).toEqual({ kind: "message", key: "DEFAULT", values: {} });
    expect(warnSpy).toHaveBeenCalledOnce();
  });

  it("treats a Supabase error as a system failure and keeps DB text out of the result and logs", () => {
    const outcome = parseRpcResult("create_slot", {
      data: null,
      error: pgError('new row for relation "slots" violates check constraint "slots_cap_chk"'),
    }, createSlotOk);
    expect(outcome).toEqual({ ok: false, kind: "system" });
    expect(rpcErrorMessage(outcome as RpcFailure, "en")).toEqual({ kind: "message", key: "DEFAULT", values: {} });
    const logged = errorSpy.mock.calls.flat().join(" ");
    expect(logged).toContain("create_slot");
    expect(logged).toContain("23514");
    expect(logged).not.toContain("slots_cap_chk");
    expect(logged).not.toContain("secret@example.com");
  });

  it.each([
    ["not an object", "oops"],
    ["null", null],
    ["missing ok", { slot_id: SLOT_ID }],
    ["ok without payload", { ok: true }],
    ["payload of the wrong type", { ok: true, slot_id: "not-a-uuid" }],
    ["failure without code", { ok: false }],
    ["failure with empty code", { ok: false, code: "" }],
  ])("treats a response that does not match RpcResult (%s) as a system failure", (_, data) => {
    expect(parseRpcResult("create_slot", { data, error: null }, createSlotOk)).toEqual({ ok: false, kind: "system" });
  });
});

describe("rpcErrorMessage", () => {
  const t = createTranslator({ locale: "en", messages: en, namespace: "errors" });
  const tKo = createTranslator({ locale: "ko", messages: ko, namespace: "errors" });
  const render = (failure: RpcFailure, locale: "en" | "ko" = "en") => {
    const m = rpcErrorMessage(failure, locale);
    if (m.kind !== "message") throw new Error(`expected a message, got action ${m.code}`);
    return (locale === "en" ? t : tKo)(`rpc.${m.key}`, m.values);
  };

  it("fills variables from the RPC details", () => {
    expect(render(business("START_TOO_SOON", { min_lead_hours: 3 }))).toBe("Start time must be at least 3 hours from now.");
    expect(render(business("START_TOO_FAR", { max_lead_hours: 72 }))).toBe("You can host up to 3 days ahead.");
    expect(render(business("REQUEST_TOO_SOON", { min_lead_hours: 24 }), "ko")).toBe("장소 요청은 최소 24시간 전까지 해야 해요.");
    expect(render(business("END_TOO_LATE", { latest_end_local: "17:30" }))).toBe("This must finish by 17:30.");
  });

  it("formats an approval window in Seoul time", () => {
    const text = render(business("APPROVAL_OUT_OF_RANGE", {
      approved_start: "2026-12-19T09:00:00+00:00", // 18:00 KST
      approved_end: "2026-12-19T12:00:00+00:00", // 21:00 KST
      party_max: 4,
    }));
    expect(text).toMatch(/^This place was confirmed for Dec 19, 6:00\s?–\s?9:00\sPM, up to 4 people\./);
    expect(render(business("APPROVAL_OUT_OF_RANGE", { party_max: 6 }))).toBe(
      "This place takes groups of up to 6 people. Adjust your table to fit.",
    );
  });

  it("falls back to the default message when a variable is missing", () => {
    expect(rpcErrorMessage(business("START_TOO_SOON"), "en")).toEqual({ kind: "message", key: "DEFAULT", values: {} });
  });

  it("returns an action for dialog and redirect codes", () => {
    expect(rpcErrorMessage(business("TIME_CONFLICT", { conflict_slot_id: SLOT_ID }), "en")).toEqual({
      kind: "action", code: "TIME_CONFLICT", details: { conflict_slot_id: SLOT_ID },
    });
    expect(rpcErrorMessage(business("VENUE_APPROVAL_REQUIRED"), "en")).toMatchObject({ kind: "action" });
  });

  it("uses the default message for operator codes until JT-801", () => {
    expect(rpcErrorMessage(business("INVALID_WINDOW"), "en")).toEqual({ kind: "message", key: "DEFAULT", values: {} });
  });

  it("renders every plain message without leftover placeholders", () => {
    for (const code of Object.keys(en.errors.rpc)) {
      const m = rpcErrorMessage(business(code), "en");
      if (m.kind === "message" && m.key !== "DEFAULT") expect(t(`rpc.${m.key}`, m.values)).not.toMatch(/[{}]/);
    }
  });
});

describe("wrappers", () => {
  it("call the RPC with SQL argument names and parse the result", async () => {
    const db = fakeDb({ data: { ok: true, slot_id: SLOT_ID, swapped: true }, error: null });
    const outcome = await joinSlot(db, { p_slot_id: SLOT_ID, p_swap: true });
    expect(db.rpc).toHaveBeenCalledWith("join_slot", { p_slot_id: SLOT_ID, p_swap: true });
    expect(outcome).toEqual({ ok: true, data: { slot_id: SLOT_ID, swapped: true } });
  });

  it("turn a thrown network error into a system failure", async () => {
    const outcome = await callRpc(fakeDb(new TypeError("fetch failed")), "leave_slot", { p_slot_id: SLOT_ID }, emptyOk);
    expect(outcome).toEqual({ ok: false, kind: "system" });
  });

  it("parse get_slot_social_links rows and reject unexpected rows", async () => {
    const row = { out_user_id: SLOT_ID, out_role: "host", out_platform: "instagram", out_handle: "a.b", out_verification: "verified_oauth" };
    expect(await getSlotSocialLinks(fakeDb({ data: [row], error: null }), { p_slot_id: SLOT_ID })).toEqual({ ok: true, data: [row] });
    expect(
      await getSlotSocialLinks(fakeDb({ data: [{ ...row, out_platform: "myspace" }], error: null }), { p_slot_id: SLOT_ID }),
    ).toEqual({ ok: false, kind: "system" });
  });

  it("parse list_my_blocks rows, with a missing first name as null", async () => {
    const rows = [
      { out_user_id: SLOT_ID, out_first_name: "Mina", out_blocked_at: "2026-12-19T03:00:00+00:00" },
      { out_user_id: SLOT_ID, out_first_name: null, out_blocked_at: "2026-12-18T03:00:00+00:00" },
    ];
    expect(await listMyBlocks(fakeDb({ data: rows, error: null }))).toEqual({ ok: true, data: rows });
    expect(await listMyBlocks(fakeDb({ data: [{ out_user_id: "x" }], error: null }))).toEqual({ ok: false, kind: "system" });
  });
});
