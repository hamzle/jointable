import { expect, test, type Page } from "@playwright/test";

import { createSlotFixture, createTestUser, deleteSlotFixture, deleteTestUser, markOnboarded } from "../e2e/support/supabase";

// JT-905 인수 조건(D-18 결정): 모바일 4G 프로파일에서 피드를 처음 열면 첫 카드가 2.5초 안에 보이고,
// LCP 2.5초 이하, CLS 0.1 이하. 서버를 데운 뒤 매번 새 브라우저 컨텍스트(빈 캐시)로 3번 재서 중앙값을 본다.
// 측정값은 docs/06-backlog.md JT-905에 기록한다.

/** Lighthouse 모바일 기본값과 같은 수준: RTT 150ms, 내려받기 1.6Mbps, 올리기 750Kbps, CPU 4배 느리게 */
export const SLOW_4G = { latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 };
export const CPU_SLOWDOWN = 4;
export const TARGET = { lcp: 2500, firstCard: 2500, cls: 0.1 };
const RUNS = 3;

type Sample = { lcp: number; firstCard: number; cls: number; lcpElement: string };

/** 재는 진입 두 가지: 지역 선택이 뜨는 첫 방문, 숙소 QR(실제 첫 방문 경로, 도보 시간 포함) */
const ENTRIES = [
  { name: "first visit", path: "/" },
  { name: "hotel QR", path: "/?h=h-mono-hongdae" },
] as const;

async function measure(page: Page, path: string): Promise<Sample> {
  // 문서 파싱 전에 관측을 건다: 첫 카드가 DOM에 붙은 시각, LCP, 레이아웃 이동
  await page.addInitScript(() => {
    const w = window as unknown as { __perf: { firstCard: number; lcp: number; cls: number; lcpElement: string } };
    w.__perf = { firstCard: -1, lcp: -1, cls: 0, lcpElement: "" };
    localStorage.setItem("jt_intro_seen", "1");
    new MutationObserver((_, observer) => {
      if (document.querySelector('[data-slot="slot-card"]')) {
        w.__perf.firstCard = performance.now();
        observer.disconnect();
      }
    }).observe(document, { childList: true, subtree: true });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceEntry & { element?: Element | null })[]) {
        w.__perf.lcp = entry.startTime;
        const el = entry.element;
        w.__perf.lcpElement = el ? `${el.tagName.toLowerCase()} ${(el.textContent ?? "").trim().slice(0, 40)}` : "";
      }
    }).observe({ type: "largest-contentful-paint", buffered: true });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) {
        if (!entry.hadRecentInput) w.__perf.cls += entry.value;
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", { offline: false, ...SLOW_4G });
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: CPU_SLOWDOWN });

  await page.goto(path, { waitUntil: "load" });
  await expect(page.locator('[data-slot="slot-card"]').first()).toBeVisible();
  // LCP는 입력 전까지 갱신되므로 잠깐 더 기다린 뒤 읽는다
  await page.waitForTimeout(1500);
  return page.evaluate(() => (window as unknown as { __perf: Sample }).__perf);
}

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

for (const entry of ENTRIES) {
  test(`feed first view on a mobile 4G profile: ${entry.name}`, async ({ browser, baseURL }) => {
    test.setTimeout(180_000);
    const host = await createTestUser();
    let slotId: string | null = null;
    try {
      await markOnboarded(host.id);
      // 숙소(홍대)와 같은 지역의 제휴 장소에 카드 하나
      slotId = await createSlotFixture({ hostId: host.id, max: 6, min: 4, joinedCount: 1, hoursFromNow: 30, title: "Perf table" });

      // 서버 데우기(첫 요청의 컴파일·연결 비용은 측정하지 않는다)
      const warm = await browser.newContext({ baseURL });
      await (await warm.newPage()).goto(entry.path);
      await warm.close();

      const samples: Sample[] = [];
      for (let i = 0; i < RUNS; i++) {
        const context = await browser.newContext({ ...test.info().project.use, baseURL });
        const page = await context.newPage();
        samples.push(await measure(page, entry.path));
        await context.close();
      }
      const result = {
        lcp: median(samples.map((s) => s.lcp)),
        firstCard: median(samples.map((s) => s.firstCard)),
        cls: median(samples.map((s) => s.cls)),
        lcpElements: [...new Set(samples.map((s) => s.lcpElement))],
      };
      console.log(`[perf] ${entry.name} ${JSON.stringify(result)}`);
      test.info().annotations.push({ type: "perf", description: JSON.stringify({ ...result, samples }) });

      expect(result.firstCard, "first card (ms)").toBeGreaterThan(0);
      expect(result.firstCard, "first card (ms)").toBeLessThanOrEqual(TARGET.firstCard);
      expect(result.lcp, "LCP (ms)").toBeLessThanOrEqual(TARGET.lcp);
      expect(result.cls, "CLS").toBeLessThanOrEqual(TARGET.cls);
    } finally {
      if (slotId) await deleteSlotFixture(slotId);
      await deleteTestUser(host.id);
    }
  });
}
