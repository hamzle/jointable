import createMiddleware from "next-intl/middleware";
import { NextResponse, type NextRequest } from "next/server";
import { HOTEL_QUERY_PARAM } from "./lib/entry/context";
import { routing } from "./lib/i18n/routing";
import { refreshSession } from "./lib/supabase/proxy-session";

const handleI18n = createMiddleware(routing);

export default async function proxy(request: NextRequest) {
  // 세션을 먼저 갱신해 요청 쿠키에 반영한 뒤, next-intl이 그 요청 헤더로 rewrite한다.
  const session = await refreshSession(request);

  // 호텔 로비 QR(`/?h=<code>`): 처리 경로로 rewrite한다. 갱신된 세션 쿠키가 담긴 요청 헤더를 넘긴다.
  const { pathname, searchParams } = request.nextUrl;
  if (pathname === "/" && searchParams.has(HOTEL_QUERY_PARAM)) {
    const entry = new URL(`/api/entry${request.nextUrl.search}`, request.url);
    return session.applyTo(NextResponse.rewrite(entry, { request: { headers: request.headers } }));
  }

  return session.applyTo(handleI18n(request));
}

export const config = {
  // api, Next 내부 경로, 확장자가 있는 파일(폰트·이미지 등)은 제외
  matcher: "/((?!api|_next|_vercel|.*\\..*).*)",
};
