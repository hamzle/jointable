import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { log } from "@/lib/log";

/**
 * OAuth(Google, Apple) 콜백. 코드를 세션으로 바꾸고 /auth/continue로 보낸다.
 * 이어서 할 동작(의도)은 그 화면이 서버 Action으로 실행한다.
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");
  const target = new URL("/auth/continue", origin);

  if (!code || searchParams.has("error")) {
    target.searchParams.set("error", "oauth");
  } else {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      log.error("auth", "code exchange failed", { code: error.code, status: error.status });
      target.searchParams.set("error", "oauth");
    }
  }

  const response = NextResponse.redirect(target, 303);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
