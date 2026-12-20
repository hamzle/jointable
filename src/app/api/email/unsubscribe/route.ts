import "server-only";

import { NextResponse, type NextRequest } from "next/server";

import { emailConfig } from "@/lib/email/config";
import { verifyUnsubscribe } from "@/lib/email/unsubscribe";
import { createAdminClient } from "@/lib/supabase/admin";
import { log } from "@/lib/log";

/**
 * 원클릭 수신 거부(RFC 8058, JT-605). 메일 클라이언트가 List-Unsubscribe-Post로 POST한다.
 * 서명(EMAIL_LINK_SECRET)이 맞으면 서버 전용 disable_email_notifications를 부른다.
 * 링크를 그냥 열면(GET, 링크 미리보기 포함) 아무것도 바꾸지 않고 Me 화면으로 보낸다.
 */
export async function POST(request: NextRequest) {
  const config = emailConfig();
  if (!config) return NextResponse.json({ ok: false }, { status: 503 });
  const { searchParams } = request.nextUrl;
  const userId = verifyUnsubscribe(searchParams.get("u"), searchParams.get("t"), config.linkSecret);
  if (!userId) return NextResponse.json({ ok: false }, { status: 400 });

  const { error } = await createAdminClient().rpc("disable_email_notifications", { p_user_id: userId });
  if (error) {
    log.error("email", "unsubscribe failed", { code: error.code });
    return NextResponse.json({ ok: false }, { status: 500 });
  }
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}

export function GET(request: NextRequest) {
  return NextResponse.redirect(new URL("/me", request.nextUrl.origin), 303);
}
