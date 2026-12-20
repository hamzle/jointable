import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  loadEmailAlerts,
  loadMyProfile,
  runSaveDisplayName,
  runSaveLanguages,
  runSaveLocale,
  runSetEmailAlerts,
} from "@/lib/profile/flow";
import { displayNameError } from "@/lib/profile/schema";
import type { Db } from "@/lib/rpc/call";
import { logged } from "./support/log";

const USER = "00000000-0000-4000-a000-00000000000a";

const ROW = {
  email_notifications: false,
  display_name: "Mina Park",
  nationality: "KR",
  age_group: "30s",
  gender: "female",
  languages: ["KO", "EN"],
};

function db(userId: string | null = USER, error: { code: string } | null = null) {
  const eq = vi.fn(async () => ({ error }));
  const update = vi.fn(() => ({ eq }));
  const maybeSingle = vi.fn(async () => ({ data: error ? null : ROW, error }));
  const select = vi.fn(() => ({ eq: () => ({ maybeSingle }) }));
  const from = vi.fn(() => ({ update, select }));
  const client = {
    from,
    auth: { getClaims: async () => ({ data: userId ? { claims: { sub: userId } } : null }) },
  } as unknown as Db;
  return { client, from, update, eq, select };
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
    expect(logged(log)).toContainEqual(expect.objectContaining({ scope: "profile", event: "email alerts failed", code: "42501" }));
    log.mockRestore();
  });
});

describe("display name (JT-505)", () => {
  it("checks the same rules as the database", () => {
    expect(displayNameError("Mina")).toBeNull();
    expect(displayNameError("  Mina  ")).toBeNull();
    expect(displayNameError("가".repeat(30))).toBeNull();
    expect(displayNameError("   ")).toBe("required");
    expect(displayNameError(42)).toBe("required");
    expect(displayNameError("a".repeat(31))).toBe("tooLong");
    expect(displayNameError("Mina\nPark")).toBe("invalid");
    expect(displayNameError("Mina\tPark")).toBe("invalid");
  });

  it("updates only display_name with the trimmed value", async () => {
    const fake = db();
    expect(await runSaveDisplayName(fake.client, "  Mina Kim ")).toEqual({ kind: "done", displayName: "Mina Kim" });
    expect(fake.update).toHaveBeenCalledTimes(1);
    expect(fake.update).toHaveBeenCalledWith({ display_name: "Mina Kim" });
    expect(fake.eq).toHaveBeenCalledWith("id", USER);
  });

  it("does not call the database for an invalid name", async () => {
    const fake = db();
    expect(await runSaveDisplayName(fake.client, "")).toEqual({ kind: "invalid", reason: "required" });
    expect(await runSaveDisplayName(fake.client, "x".repeat(31))).toEqual({ kind: "invalid", reason: "tooLong" });
    expect(fake.update).not.toHaveBeenCalled();
    expect(await runSaveDisplayName(db(null).client, "Mina")).toEqual({ kind: "failed", key: "AUTH_REQUIRED" });
  });

  it("maps a CHECK violation and hides other errors without logging the name", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await runSaveDisplayName(db(USER, { code: "23514" }).client, "Mina")).toEqual({ kind: "invalid", reason: "invalid" });
    expect(await runSaveDisplayName(db(USER, { code: "42501" }).client, "Mina")).toEqual({ kind: "failed", key: "DEFAULT" });
    expect(JSON.stringify(log.mock.calls)).not.toContain("Mina");
    log.mockRestore();
  });
});

describe("languages and my profile (JT-505)", () => {
  it("updates only languages, at least one and no duplicates", async () => {
    const fake = db();
    expect(await runSaveLanguages(fake.client, ["EN", "JA"])).toEqual({ kind: "done" });
    expect(fake.update).toHaveBeenCalledWith({ languages: ["EN", "JA"] });
    expect(await runSaveLanguages(fake.client, [])).toEqual({ kind: "failed", key: "DEFAULT" });
    expect(await runSaveLanguages(fake.client, ["EN", "EN"])).toEqual({ kind: "failed", key: "DEFAULT" });
    expect(await runSaveLanguages(fake.client, ["XX"])).toEqual({ kind: "failed", key: "DEFAULT" });
    expect(fake.update).toHaveBeenCalledTimes(1);
  });

  it("loads only the columns the Me screen shows", async () => {
    const fake = db();
    expect(await loadMyProfile(fake.client)).toEqual({
      kind: "ok",
      profile: { displayName: "Mina Park", nationality: "KR", ageGroup: "30s", gender: "female", languages: ["KO", "EN"] },
    });
    expect(fake.select).toHaveBeenCalledWith("display_name, nationality, age_group, gender, languages");
    expect(await loadMyProfile(db(null).client)).toEqual({ kind: "signedOut" });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await loadMyProfile(db(USER, { code: "XX000" }).client)).toEqual({ kind: "error" });
    log.mockRestore();
  });
});
