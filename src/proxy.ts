import createMiddleware from "next-intl/middleware";
import { NextResponse, type NextRequest } from "next/server";
import { ADMIN_MFA_PATH, adminAccess, FORBIDDEN_PATH, isAdminPath } from "./lib/admin/access";
import { HOTEL_QUERY_PARAM } from "./lib/entry/context";
import { LOCALE_COOKIE, routing } from "./lib/i18n/routing";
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

  // 운영자 화면(JT-801): 운영자가 아니면 403, 2단계 인증 전이면 인증 화면으로 보낸다.
  // 페이지와 Server Action도 각자 다시 확인한다(lib/admin/guard.ts). 여기는 첫 관문이다.
  if (isAdminPath(pathname)) {
    const access = await adminAccess(session.supabase, session.user);
    if (access === "signed_out" || access === "forbidden") {
      return session.applyTo(await forbidden(request));
    }
    if (access === "mfa_required" && pathname !== ADMIN_MFA_PATH) {
      return session.applyTo(NextResponse.redirect(new URL(ADMIN_MFA_PATH, request.url), 303));
    }
  }

  return session.applyTo(handleI18n(request));
}

/**
 * 주소는 그대로 두고 403 화면을 보여 준다. 화면 외의 요청(Server Action 등)은 본문 없이 403.
 * Cache Components에서는 rewrite한 페이지가 정적 셸의 200으로 나가므로, 403 화면(정적)의 HTML을 받아
 * 상태 403으로 직접 응답한다. 언어 쿠키·Accept-Language만 넘기고 로그인 쿠키는 넘기지 않는다.
 */
async function forbidden(request: NextRequest): Promise<NextResponse> {
  const headers = { "Cache-Control": "private, no-store" };
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new NextResponse(null, { status: 403, headers });
  }
  const forwarded = new Headers();
  const locale = request.cookies.get(LOCALE_COOKIE)?.value;
  if (locale) forwarded.set("cookie", `${LOCALE_COOKIE}=${encodeURIComponent(locale)}`);
  const acceptLanguage = request.headers.get("accept-language");
  if (acceptLanguage) forwarded.set("accept-language", acceptLanguage);
  try {
    const page = await fetch(new URL(FORBIDDEN_PATH, request.url), { headers: forwarded, cache: "no-store" });
    if (page.ok) {
      return new NextResponse(page.body, {
        status: 403,
        headers: { ...headers, "Content-Type": page.headers.get("content-type") ?? "text/html; charset=utf-8" },
      });
    }
  } catch {
    // 화면을 못 받아도 접근은 막는다
  }
  return new NextResponse(null, { status: 403, headers });
}

export const config = {
  // api, Next 내부 경로, 확장자가 있는 파일(폰트·이미지 등)은 제외
  matcher: "/((?!api|_next|_vercel|.*\\..*).*)",
};
