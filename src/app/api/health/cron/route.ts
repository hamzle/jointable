import "server-only";

import { NextResponse, type NextRequest } from "next/server";

import { bearerMatches, loadCronHealth } from "@/lib/cron/health";
import { log } from "@/lib/log";
import { createAdminClient } from "@/lib/supabase/admin";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * 크론 감시(JT-901). 외부 업타임 모니터가 Authorization: Bearer CRON_HEALTH_SECRET으로 호출한다.
 * 모든 잡이 정상이면 200, 지연·실패·미등록이면 503(모니터가 알림을 보낸다).
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_HEALTH_SECRET;
  if (!secret) return NextResponse.json({ ok: false, code: "NOT_CONFIGURED" }, { status: 503, headers: NO_STORE });
  if (!bearerMatches(request.headers.get("authorization"), secret)) {
    return NextResponse.json({ ok: false, code: "AUTH_REQUIRED" }, { status: 401, headers: NO_STORE });
  }

  const health = await loadCronHealth(createAdminClient());
  if (!health.ok) {
    log.error("cron", "health query failed");
    return NextResponse.json({ ok: false, code: "CHECK_FAILED" }, { status: 503, headers: NO_STORE });
  }
  return NextResponse.json(
    { ok: health.healthy, jobs: health.jobs },
    { status: health.healthy ? 200 : 503, headers: NO_STORE },
  );
}
