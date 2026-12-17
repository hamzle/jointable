import type { Page } from "@playwright/test";

/** 첫 방문 소개 시트를 이미 본 것으로 만든다(다른 화면을 검사하는 테스트용). */
export async function skipIntro(page: Page) {
  await page.addInitScript(() => window.localStorage.setItem("jt_intro_seen", "1"));
}

/** 하이드레이션 전의 탭 클릭은 일반 링크 이동이 되므로, 클릭 전에 기다린다. */
export async function waitForHydration(page: Page) {
  await page.locator('[data-slot="app-column"][data-hydrated]').waitFor();
}
