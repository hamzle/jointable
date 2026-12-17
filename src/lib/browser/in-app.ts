/**
 * 인앱 브라우저 감지와 외부 브라우저로 열기 (04 2절: WeChat, LINE, Instagram, KakaoTalk).
 * 인앱 브라우저에서는 Google 로그인이 막히는 경우가 많아 외부 브라우저를 안내한다.
 */
export type InAppBrowser = "kakaotalk" | "line" | "instagram" | "wechat";

const PATTERNS: [InAppBrowser, RegExp][] = [
  ["kakaotalk", /KAKAOTALK/i],
  ["line", /\bLine\//],
  ["instagram", /Instagram/i],
  ["wechat", /MicroMessenger/i],
];

export function detectInAppBrowser(userAgent: string): InAppBrowser | null {
  return PATTERNS.find(([, re]) => re.test(userAgent))?.[0] ?? null;
}

/**
 * 외부 브라우저로 여는 주소. 앱이 지원하는 방법이 없으면 null(주소 복사로 안내).
 * - KakaoTalk: kakaotalk://web/openExternal
 * - LINE: openExternalBrowser=1 파라미터
 * - 그 외 Android: Chrome intent (실패하면 원래 주소)
 * - iOS의 Instagram·WeChat: 방법이 없다
 */
export function externalBrowserUrl(app: InAppBrowser, href: string, userAgent: string): string | null {
  if (app === "kakaotalk") return `kakaotalk://web/openExternal?url=${encodeURIComponent(href)}`;
  if (app === "line") {
    const url = new URL(href);
    url.searchParams.set("openExternalBrowser", "1");
    return url.toString();
  }
  if (/Android/i.test(userAgent)) {
    const url = new URL(href);
    return `intent://${url.host}${url.pathname}${url.search}#Intent;scheme=${url.protocol.replace(":", "")};package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(href)};end`;
  }
  return null;
}
