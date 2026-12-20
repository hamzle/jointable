import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc }) }));

import { GET } from "@/app/api/health/cron/route";
import { bearerMatches } from "@/lib/cron/health";

const job = (name: string, healthy: boolean, status: string | null = "succeeded") => ({
  job_name: name,
  active: true,
  last_status: status,
  last_run_at: "2026-12-20T10:00:00+00:00",
  last_success_at: status === "succeeded" ? "2026-12-20T10:00:01+00:00" : null,
  healthy,
});
const request = (auth?: string) =>
  new NextRequest("https://jointable.test/api/health/cron", { headers: auth ? { authorization: auth } : {} });

beforeEach(() => {
  vi.stubEnv("CRON_HEALTH_SECRET", "health-secret");
  rpc.mockReset().mockResolvedValue({ data: [job("jt-email-dispatch", true), job("jt-slot-maintenance", true)], error: null });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("GET /api/health/cron (JT-901)", () => {
  it("answers only with the health secret", async () => {
    expect((await GET(request())).status).toBe(401);
    expect((await GET(request("Bearer wrong"))).status).toBe(401);
    expect((await GET(request("health-secret"))).status).toBe(401);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("is 200 when every job is healthy, with job states only", async () => {
    const res = await GET(request("Bearer health-secret"));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(rpc).toHaveBeenCalledWith("cron_health");
    expect(await res.json()).toEqual({
      ok: true,
      jobs: [
        {
          name: "jt-email-dispatch",
          healthy: true,
          active: true,
          lastStatus: "succeeded",
          lastRunAt: "2026-12-20T10:00:00+00:00",
          lastSuccessAt: "2026-12-20T10:00:01+00:00",
        },
        expect.objectContaining({ name: "jt-slot-maintenance", healthy: true }),
      ],
    });
  });

  it("is 503 when a job is late or failing, so the monitor alerts", async () => {
    rpc.mockResolvedValue({ data: [job("jt-email-dispatch", true), job("jt-slot-maintenance", false, "failed")], error: null });
    const res = await GET(request("Bearer health-secret"));
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.ok).toBe(false);
    expect(body.jobs[1]).toMatchObject({ name: "jt-slot-maintenance", healthy: false, lastStatus: "failed", lastSuccessAt: null });
  });

  it("is 503 when nothing is monitored", async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    expect((await GET(request("Bearer health-secret"))).status).toBe(503);
  });

  it("hides database errors and odd shapes behind CHECK_FAILED", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    rpc.mockResolvedValue({ data: null, error: { message: "permission denied for schema cron" } });
    const res = await GET(request("Bearer health-secret"));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ok: false, code: "CHECK_FAILED" });
    expect(JSON.stringify(log.mock.calls)).not.toContain("permission denied");

    rpc.mockResolvedValue({ data: [{ job_name: "x" }], error: null });
    expect(await (await GET(request("Bearer health-secret"))).json()).toEqual({ ok: false, code: "CHECK_FAILED" });
  });

  it("is 503 NOT_CONFIGURED without a secret", async () => {
    vi.stubEnv("CRON_HEALTH_SECRET", "");
    const res = await GET(request("Bearer "));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ok: false, code: "NOT_CONFIGURED" });
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("bearerMatches", () => {
  it("compares the whole header", () => {
    expect(bearerMatches("Bearer s3cret", "s3cret")).toBe(true);
    expect(bearerMatches("Bearer s3cret2", "s3cret")).toBe(false);
    expect(bearerMatches(null, "s3cret")).toBe(false);
  });
});
