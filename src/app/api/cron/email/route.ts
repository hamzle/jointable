import "server-only";

import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";

import { emailConfig } from "@/lib/email/config";
import { runEmailDispatch } from "@/lib/email/dispatch";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * 이메일 알림 발송(JT-605). pg_cron(request_email_dispatch)이 pg_net으로 1분마다 POST한다.
 * Authorization: Bearer EMAIL_CRON_SECRET이 맞을 때만 service role로 발송한다. 응답에는 건수만 담는다.
 */
export async function POST(request: NextRequest) {
  const config = emailConfig();
  if (!config) return NextResponse.json({ ok: false, code: "NOT_CONFIGURED" }, { status: 503 });

  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${config.cronSecret}`);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return NextResponse.json({ ok: false, code: "AUTH_REQUIRED" }, { status: 401 });
  }

  const result = await runEmailDispatch(createAdminClient(), config);
  return NextResponse.json({ ok: true, ...result }, { headers: { "Cache-Control": "no-store" } });
}
