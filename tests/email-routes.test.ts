import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const dispatch = vi.hoisted(() => vi.fn());
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/lib/email/dispatch", () => ({ runEmailDispatch: dispatch }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc }) }));

import { POST as cron } from "@/app/api/cron/email/route";
import { GET as unsubscribeGet, POST as unsubscribe } from "@/app/api/email/unsubscribe/route";
import { unsubscribeUrl } from "@/lib/email/unsubscribe";

const ENV = {
  RESEND_API_KEY: "re_test",
  EMAIL_FROM: "JoinTable <alerts@jointable.test>",
  APP_URL: "https://jointable.test/",
  EMAIL_CRON_SECRET: "cron-secret",
  EMAIL_LINK_SECRET: "link-secret",
};
const USER = "00000000-0000-4000-a000-00000000000a";

beforeEach(() => {
  for (const [k, v] of Object.entries(ENV)) vi.stubEnv(k, v);
  dispatch.mockReset().mockResolvedValue({ sent: 2, failed: 0 });
  rpc.mockReset().mockResolvedValue({ data: null, error: null });
});
afterEach(() => vi.unstubAllEnvs());

const cronRequest = (auth?: string) =>
  new NextRequest("https://jointable.test/api/cron/email", { method: "POST", headers: auth ? { authorization: auth } : {} });

describe("POST /api/cron/email", () => {
  it("sends only with the cron secret", async () => {
    expect((await cron(cronRequest())).status).toBe(401);
    expect((await cron(cronRequest("Bearer wrong"))).status).toBe(401);
    expect(dispatch).not.toHaveBeenCalled();
    const ok = await cron(cronRequest("Bearer cron-secret"));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ ok: true, sent: 2, failed: 0 });
    expect(dispatch).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ appUrl: "https://jointable.test" }));
  });

  it("does nothing when email isn't configured", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    expect((await cron(cronRequest("Bearer cron-secret"))).status).toBe(503);
    expect(dispatch).not.toHaveBeenCalled();
  });
});

describe("/api/email/unsubscribe", () => {
  it("turns email alerts off for a signed link (one-click POST)", async () => {
    const url = unsubscribeUrl("https://jointable.test", USER, "link-secret");
    const res = await unsubscribe(new NextRequest(url, { method: "POST", body: "List-Unsubscribe=One-Click" }));
    expect(res.status).toBe(200);
    expect(rpc).toHaveBeenCalledWith("disable_email_notifications", { p_user_id: USER });
  });

  it("refuses a link that wasn't signed for that user", async () => {
    const url = new URL(unsubscribeUrl("https://jointable.test", USER, "link-secret"));
    url.searchParams.set("u", "00000000-0000-4000-a000-00000000000b");
    expect((await unsubscribe(new NextRequest(url, { method: "POST" }))).status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("opening the link changes nothing and goes to Me", () => {
    const res = unsubscribeGet(new NextRequest(unsubscribeUrl("https://jointable.test", USER, "link-secret")));
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("https://jointable.test/me");
    expect(rpc).not.toHaveBeenCalled();
  });
});
