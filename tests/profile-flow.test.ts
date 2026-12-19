import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { loadEmailAlerts, runSaveLocale, runSetEmailAlerts } from "@/lib/profile/flow";
import type { Db } from "@/lib/rpc/call";

const USER = "00000000-0000-4000-a000-00000000000a";

function db(userId: string | null = USER, error: { code: string } | null = null) {
  const eq = vi.fn(async () => ({ error }));
  const update = vi.fn(() => ({ eq }));
  const maybeSingle = vi.fn(async () => ({ data: { email_notifications: false }, error }));
  const select = vi.fn(() => ({ eq: () => ({ maybeSingle }) }));
  const from = vi.fn(() => ({ update, select }));
  const client = {
    from,
    auth: { getClaims: async () => ({ data: userId ? { claims: { sub: userId } } : null }) },
  } as unknown as Db;
  return { client, from, update, eq };
}

describe("profile settings", () => {
  it("saves a supported locale on my row only", async () => {
    const fake = db();
    expect(await runSaveLocale(fake.client, "ko")).toEqual({ kind: "done" });
    expect(fake.from).toHaveBeenCalledWith("users");
    expect(fake.update).toHaveBeenCalledWith({ locale: "ko" });
    expect(fake.eq).toHaveBeenCalledWith("id", USER);
    expect(await runSaveLocale(fake.client, "fr")).toEqual({ kind: "failed", key: "DEFAULT" });
  });

  it("switches email alerts", async () => {
    const fake = db();
    expect(await runSetEmailAlerts(fake.client, false)).toEqual({ kind: "done" });
    expect(fake.update).toHaveBeenCalledWith({ email_notifications: false });
    expect(await runSetEmailAlerts(fake.client, "no")).toEqual({ kind: "failed", key: "DEFAULT" });
    expect(await loadEmailAlerts(fake.client)).toBe(false);
  });

  it("needs a session, and hides database errors", async () => {
    expect(await runSaveLocale(db(null).client, "ko")).toEqual({ kind: "failed", key: "AUTH_REQUIRED" });
    expect(await loadEmailAlerts(db(null).client)).toBeNull();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await runSetEmailAlerts(db(USER, { code: "42501" }).client, true)).toEqual({ kind: "failed", key: "DEFAULT" });
    expect(log).toHaveBeenCalledWith("[profile] email alerts failed", "42501");
    log.mockRestore();
  });
});
