import createMiddleware from "next-intl/middleware";
import { routing } from "./lib/i18n/routing";

export default createMiddleware(routing);

export const config = {
  // api, Next 내부 경로, 확장자가 있는 파일(폰트·이미지 등)은 제외
  matcher: "/((?!api|_next|_vercel|.*\\..*).*)",
};
