import { expect, test } from "@playwright/test";

// JT-901: 크론 감시 주소는 비밀값 없이 잡 상태를 내주지 않는다(값이 있으면 401, 없으면 503 NOT_CONFIGURED)
test("the cron health route refuses calls without the secret", async ({ request }) => {
  const cases: Record<string, string>[] = [{}, { authorization: "Bearer wrong" }];
  for (const headers of cases) {
    const res = await request.get("/api/health/cron", { headers });
    expect([401, 503]).toContain(res.status());
    expect(res.headers()["cache-control"]).toBe("no-store");
    const body = await res.json();
    expect(body.ok).toBe(false);
    expect(body).not.toHaveProperty("jobs");
  }
});
