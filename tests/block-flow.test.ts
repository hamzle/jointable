import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { runBlock, runUnblock } from "@/lib/block/flow";
import type { Db } from "@/lib/rpc/call";
import { logged } from "./support/log";

const USER = "00000000-0000-4000-a000-00000000000a";
const OTHER = "00000000-0000-4000-a000-00000000000b";

function db(error: { code: string } | null = null, userId: string | null = USER) {
  const insert = vi.fn(async () => ({ error }));
  const eqs: [string, string][] = [];
  const chain = {
    eq: vi.fn((column: string, value: string) => {
      eqs.push([column, value]);
      return eqs.length >= 2 ? Promise.resolve({ error }) : chain;
    }),
  };
  const del = vi.fn(() => chain);
  const from = vi.fn(() => ({ insert, delete: del }));
  const client = {
    from,
    auth: { getClaims: async () => ({ data: userId ? { claims: { sub: userId } } : null }) },
  } as unknown as Db;
  return { client, from, insert, del, eqs };
}

describe("runBlock", () => {
  it("inserts my block", async () => {
    const fake = db();
    expect(await runBlock(fake.client, OTHER)).toEqual({ kind: "done" });
    expect(fake.from).toHaveBeenCalledWith("blocks");
    expect(fake.insert).toHaveBeenCalledWith({ blocker_id: USER, blocked_id: OTHER });
  });

  it("treats an existing block as done", async () => {
    expect(await runBlock(db({ code: "23505" }).client, OTHER)).toEqual({ kind: "done" });
  });

  it("needs a session", async () => {
    const fake = db(null, null);
    expect(await runBlock(fake.client, OTHER)).toEqual({ kind: "failed", key: "AUTH_REQUIRED" });
    expect(fake.insert).not.toHaveBeenCalled();
  });

  it.each([
    ["myself", USER],
    ["not an id", "mina"],
    ["nothing", undefined],
  ])("refuses %s without writing", async (_, target) => {
    const fake = db();
    expect(await runBlock(fake.client, target)).toEqual({ kind: "failed", key: "DEFAULT" });
    expect(fake.insert).not.toHaveBeenCalled();
  });

  it("hides database errors and logs only the code", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await runBlock(db({ code: "42501" }).client, OTHER)).toEqual({ kind: "failed", key: "DEFAULT" });
    expect(logged(log)).toContainEqual(expect.objectContaining({ scope: "block", event: "insert failed", code: "42501" }));
    log.mockRestore();
  });
});

describe("runUnblock", () => {
  it("deletes only my block of that person", async () => {
    const fake = db();
    expect(await runUnblock(fake.client, OTHER)).toEqual({ kind: "done" });
    expect(fake.del).toHaveBeenCalled();
    expect(fake.eqs).toEqual([
      ["blocker_id", USER],
      ["blocked_id", OTHER],
    ]);
  });

  it("needs a session and a valid id", async () => {
    expect(await runUnblock(db(null, null).client, OTHER)).toEqual({ kind: "failed", key: "AUTH_REQUIRED" });
    const fake = db();
    expect(await runUnblock(fake.client, "mina")).toEqual({ kind: "failed", key: "DEFAULT" });
    expect(fake.del).not.toHaveBeenCalled();
  });

  it("hides database errors", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await runUnblock(db({ code: "XX000" }).client, OTHER)).toEqual({ kind: "failed", key: "DEFAULT" });
    expect(logged(log)).toContainEqual(expect.objectContaining({ scope: "block", event: "delete failed", code: "XX000" }));
    log.mockRestore();
  });
});
