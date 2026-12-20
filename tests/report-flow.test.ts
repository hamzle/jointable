import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { runReport } from "@/lib/report/flow";
import type { Db } from "@/lib/rpc/call";
import { logged } from "./support/log";

const USER = "00000000-0000-4000-a000-00000000000a";
const OTHER = "00000000-0000-4000-a000-00000000000b";
const SLOT = "00000000-0000-4000-8000-00000000c001";

function db(error: { code: string } | null = null, userId: string | null = USER) {
  const insert = vi.fn(async () => ({ error }));
  const from = vi.fn(() => ({ insert }));
  const client = {
    from,
    auth: { getClaims: async () => ({ data: userId ? { claims: { sub: userId } } : null }) },
  } as unknown as Db;
  return { client, from, insert };
}
const input = { reason: "sns_misuse", detail: "  kept messaging me  ", slotId: SLOT, targetUserId: OTHER };

describe("runReport", () => {
  it("inserts my report with only the fields a user fills in", async () => {
    const fake = db();
    expect(await runReport(fake.client, input)).toEqual({ kind: "sent" });
    expect(fake.from).toHaveBeenCalledWith("reports");
    expect(fake.insert).toHaveBeenCalledWith({
      reporter_id: USER,
      reason: "sns_misuse",
      detail: "kept messaging me",
      slot_id: SLOT,
      target_user_id: OTHER,
    });
  });

  it("stores an empty detail as null and allows a table report without a person", async () => {
    const fake = db();
    await runReport(fake.client, { reason: "other", detail: "   ", slotId: SLOT, targetUserId: null });
    expect(fake.insert).toHaveBeenCalledWith(expect.objectContaining({ detail: null, target_user_id: null }));
  });

  it("needs a session", async () => {
    const fake = db(null, null);
    expect(await runReport(fake.client, input)).toEqual({ kind: "failed", key: "AUTH_REQUIRED" });
    expect(fake.insert).not.toHaveBeenCalled();
  });

  it.each([
    ["no reason", { ...input, reason: undefined }],
    ["unknown reason", { ...input, reason: "rude" }],
    ["too long", { ...input, detail: "a".repeat(501) }],
    ["bad slot id", { ...input, slotId: "nope" }],
    ["myself", { ...input, targetUserId: USER }],
  ])("refuses %s without writing", async (_name, bad) => {
    const fake = db();
    expect(await runReport(fake.client, bad)).toEqual({ kind: "failed", key: "DEFAULT" });
    expect(fake.insert).not.toHaveBeenCalled();
  });

  it("hides database errors behind the default message", async () => {
    const fake = db({ code: "42501" });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await runReport(fake.client, input)).toEqual({ kind: "failed", key: "DEFAULT" });
    expect(logged(log)).toContainEqual(expect.objectContaining({ scope: "report", event: "insert failed", code: "42501" }));
    log.mockRestore();
  });
});
