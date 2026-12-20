import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const exchange = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { exchangeCodeForSession: exchange } }),
}));

import { GET } from "@/app/api/auth/callback/route";
import { logged } from "./support/log";

describe("OAuth callback", () => {
  beforeEach(() => exchange.mockReset());

  it("exchanges the code and continues", async () => {
    exchange.mockResolvedValue({ error: null });
    const response = await GET(new NextRequest("http://localhost:3000/api/auth/callback?code=abc"));
    expect(exchange).toHaveBeenCalledWith("abc");
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("http://localhost:3000/auth/continue");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("reports provider errors without calling Supabase", async () => {
    const response = await GET(
      new NextRequest("http://localhost:3000/api/auth/callback?error=access_denied&error_description=denied"),
    );
    expect(exchange).not.toHaveBeenCalled();
    expect(response.headers.get("location")).toBe("http://localhost:3000/auth/continue?error=oauth");
  });

  it("reports a failed exchange", async () => {
    exchange.mockResolvedValue({ error: { status: 400, code: "flow_state_not_found" } });
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const response = await GET(new NextRequest("http://localhost:3000/api/auth/callback?code=stale"));
    expect(response.headers.get("location")).toBe("http://localhost:3000/auth/continue?error=oauth");
    expect(logged(spy)).toContainEqual(expect.objectContaining({ level: "error", scope: "auth", event: "code exchange failed", code: "flow_state_not_found" }));
    spy.mockRestore();
  });
});
