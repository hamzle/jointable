import { defineRouting } from "next-intl/routing";

/**
 * 주소에 언어 접두사를 붙이지 않는다(`/`, `/?h=<hotel_code>` 그대로).
 * 프록시가 첫 방문에 Accept-Language로 언어를 고르고 NEXT_LOCALE 쿠키에 저장하며,
 * 내부적으로 /[locale]/... 로 rewrite해 언어별 화면을 미리 렌더할 수 있게 한다.
 */
export const routing = defineRouting({
  locales: ["en", "ko", "ja", "zh"],
  defaultLocale: "en",
  localePrefix: "never",
  localeCookie: { maxAge: 60 * 60 * 24 * 365 },
  // 접두사가 없으므로 hreflang Link 헤더는 의미가 없다.
  alternateLinks: false,
});

export type Locale = (typeof routing.locales)[number];

/** next-intl이 쓰는 언어 쿠키 이름(기본값) */
export const LOCALE_COOKIE = "NEXT_LOCALE";

/** 화면 시간대. 저장은 UTC(TIMESTAMPTZ), 표시는 서울 기준(BR-13). */
export const TIME_ZONE = "Asia/Seoul";
