import { readFileSync } from "node:fs";
import { createTranslator } from "next-intl";
import type { BrowserContext, Page } from "@playwright/test";

// JT-903 시나리오 공통: 같은 시나리오를 en·ko로 한 번씩 돌린다.
// 화면 문구는 테스트에 직접 쓰지 않고 messages/*.json에서 같은 키로 읽는다(번역 누락·깨짐도 잡는다).
export const LOCALES = ["en", "ko"] as const;
export type Locale = (typeof LOCALES)[number];

type Messages = Record<string, unknown>;
const cache = new Map<Locale, Messages>();
function messages(locale: Locale): Messages {
  if (!cache.has(locale)) cache.set(locale, JSON.parse(readFileSync(`messages/${locale}.json`, "utf8")) as Messages);
  return cache.get(locale)!;
}

export type T = (key: string, values?: Record<string, string | number | Date>) => string;

/** 앱과 같은 ICU 규칙으로 문구를 만든다. 다이닝 화면의 {group}은 dining이 기본이다. */
export function translator(locale: Locale): T {
  const translate = createTranslator({ locale, messages: messages(locale), timeZone: "Asia/Seoul" });
  return (key, values) => translate(key as never, { group: "dining", ...values } as never);
}

/** 언어 쿠키(NEXT_LOCALE)를 먼저 넣어 첫 화면부터 그 언어로 본다 */
export async function setLocaleCookie(context: BrowserContext, baseURL: string, locale: Locale) {
  await context.addCookies([{ name: "NEXT_LOCALE", value: locale, url: baseURL }]);
}

/** DB의 다국어 칸(name_en/name_ko, label_en/label_ko) */
export function localized<R extends Record<string, unknown>>(row: R, base: string, locale: Locale): string {
  return String(row[`${base}_${locale}`] ?? row[`${base}_en`]);
}

/** 문자열을 정규식으로 쓸 때 */
export const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** 여러 화면을 잇는 시나리오라 기본 30초보다 길게 둔다 */
export const SCENARIO_TIMEOUT = 120_000;

/**
 * 개발 서버의 Next.js 배지(nextjs-portal)가 모바일 화면 아래쪽 탭을 가린다(프로덕션에는 없다).
 * 시나리오는 하단 탭을 직접 누르므로 페이지마다 숨긴다.
 */
export async function hideDevOverlay(page: Page) {
  await page.addInitScript(() => {
    const style = document.createElement("style");
    style.textContent = "nextjs-portal { display: none !important; }";
    document.addEventListener("DOMContentLoaded", () => document.head.appendChild(style));
  });
}

/** 하단 탭 이동 */
export async function tapTab(page: Page, t: T, tab: "tables" | "my" | "alerts" | "me") {
  await page.getByRole("navigation", { name: t("tabs.label") }).getByRole("link", { name: t(`tabs.${tab}`) }).click();
}

/** TableMeter의 접근성 이름(04 TableMeter 문구 두 줄을 한 문장으로) */
export function meterLabel(t: T, joined: number, max: number, min: number) {
  const line1 = t("tableMeter.taken", { joined, max });
  return joined >= min
    ? `${line1}. ${t("tableMeter.confirmed", { left: max - joined })}.`
    : `${line1}. ${t("tableMeter.ariaNeeded", { count: min - joined })}`;
}

/** 피드의 모임 카드(제목 링크로 찾는다) */
export function feedCard(page: Page, title: string) {
  return page.locator('[data-slot="slot-card"]').filter({ has: page.getByRole("link", { name: title, exact: true }) });
}
