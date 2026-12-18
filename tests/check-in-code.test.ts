import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { CHECKIN_CODE_TTL_MS, formatCountdown, secondsLeft } from "@/lib/check-in/code";
import { runIssueCodeFlow } from "@/lib/check-in/issue-code";
import { hostCodeAvailable, type HostCodeSlot } from "@/lib/my/checkin";
import type { Db } from "@/lib/rpc/call";

const MIN = 60_000;
const start = Date.parse("2026-12-20T09:00:00Z");
const slot = (over: Partial<HostCodeSlot> = {}): HostCodeSlot => ({
  status: "confirmed",
  start: new Date(start).toISOString(),
  end: new Date(start + 120 * MIN).toISOString(),
  hosting: true,
  checkinMethod: "host_code",
  ...over,
});
const at = (offsetMin: number) => new Date(start + offsetMin * MIN);

describe("hostCodeAvailable", () => {
  it("is on for the host of a confirmed host_code table inside the check-in window", () => {
    expect(hostCodeAvailable(slot(), at(-30))).toBe(true);
    expect(hostCodeAvailable(slot({ status: "full" }), at(60))).toBe(true);
    expect(hostCodeAvailable(slot(), at(120))).toBe(true);
  });

  it("is off before confirmation (G9), for guests, for venue_qr tables and outside the window", () => {
    expect(hostCodeAvailable(slot({ status: "open" }), at(0))).toBe(false);
    expect(hostCodeAvailable(slot({ hosting: false }), at(0))).toBe(false);
    expect(hostCodeAvailable(slot({ checkinMethod: "venue_qr" }), at(0))).toBe(false);
    expect(hostCodeAvailable(slot(), at(-31))).toBe(false);
    expect(hostCodeAvailable(slot(), at(121))).toBe(false);
  });
});

describe("countdown helpers", () => {
  it("counts whole seconds down to zero", () => {
    expect(secondsLeft(10_000, 0)).toBe(10);
    expect(secondsLeft(10_000, 9_001)).toBe(1);
    expect(secondsLeft(10_000, 10_000)).toBe(0);
    expect(secondsLeft(10_000, 20_000)).toBe(0);
  });

  it("formats minutes and seconds", () => {
    expect(formatCountdown(600)).toBe("10:00");
    expect(formatCountdown(65)).toBe("1:05");
    expect(formatCountdown(0)).toBe("0:00");
    expect(formatCountdown(-3)).toBe("0:00");
  });

  it("matches the lifetime issue_checkin_code sets in the latest migration", () => {
    const dir = join(__dirname, "..", "supabase", "migrations");
    const latest = readdirSync(dir)
      .sort()
      .map((f) => readFileSync(join(dir, f), "utf8"))
      .filter((sql) => sql.includes("FUNCTION issue_checkin_code"))
      .at(-1)!;
    const body = latest.slice(latest.indexOf("FUNCTION issue_checkin_code"));
    const minutes = Number(/NOW\(\) \+ INTERVAL '(\d+) minutes'/.exec(body)?.[1]);
    expect(minutes * MIN).toBe(CHECKIN_CODE_TTL_MS);
  });
});

describe("runIssueCodeFlow", () => {
  const db = (data: unknown) => {
    const rpc = vi.fn(async () => ({ data, error: null }));
    return { db: { rpc } as unknown as Db, rpc };
  };

  it("returns the code and whether the host got checked in (JT-404b)", async () => {
    const fake = db({ ok: true, code: "012345", host_checked_in: true });
    expect(await runIssueCodeFlow(fake.db, { slotId: "s", locale: "en" })).toEqual({
      kind: "issued",
      code: "012345",
      hostCheckedIn: true,
    });
    expect(await runIssueCodeFlow(db({ ok: true, code: "000001", host_checked_in: false }).db, { slotId: "s", locale: "en" })).toEqual({
      kind: "issued",
      code: "000001",
      hostCheckedIn: false,
    });
    expect(fake.rpc).toHaveBeenCalledWith("issue_checkin_code", { p_slot_id: "s" });
  });

  it.each(["HOST_ONLY", "OUT_OF_WINDOW", "CHECKIN_METHOD_MISMATCH"])("maps %s to its message", async (code) => {
    expect(await runIssueCodeFlow(db({ ok: false, code }).db, { slotId: "s", locale: "en" })).toEqual({
      kind: "failed",
      message: { kind: "message", key: code, values: {} },
    });
  });

  it("hides a malformed code", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await runIssueCodeFlow(db({ ok: true, code: "12", host_checked_in: true }).db, { slotId: "s", locale: "en" })).toEqual({
      kind: "failed",
      message: { kind: "message", key: "DEFAULT", values: {} },
    });
  });
});
