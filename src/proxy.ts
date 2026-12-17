import createMiddleware from "next-intl/middleware";
import type { NextRequest } from "next/server";
import { routing } from "./lib/i18n/routing";
import { refreshSession } from "./lib/supabase/proxy-session";

const handleI18n = createMiddleware(routing);

export default async function proxy(request: NextRequest) {
  // 세션을 먼저 갱신해 요청 쿠키에 반영한 뒤, next-intl이 그 요청 헤더로 rewrite한다.
  const session = await refreshSession(request);
  return session.applyTo(handleI18n(request));
}

export const config = {
  // api, Next 내부 경로, 확장자가 있는 파일(폰트·이미지 등)은 제외
  matcher: "/((?!api|_next|_vercel|.*\\..*).*)",
};
