import type { Page } from "@playwright/test";

/** 첫 방문 소개 시트를 이미 본 것으로 만든다(다른 화면을 검사하는 테스트용). */
export async function skipIntro(page: Page) {
  await page.addInitScript(() => window.localStorage.setItem("jt_intro_seen", "1"));
}
