import { defineConfig, devices } from "@playwright/test";

// E2E·접근성 검사. 개발 서버에서 돈다(개발용 컴포넌트 갤러리 /dev/ui는 운영 빌드에서 404).
const PORT = Number(process.env.E2E_PORT ?? 3200);

// 모바일 우선: 기기 이름으로 에뮬레이션(Chromium 엔진)
const mobile = {
  ...devices["Pixel 7"],
  // 미리 설치된 Chromium을 쓰는 환경(예: 클라우드 세션)에서만 지정한다. 평소에는 playwright install 브라우저
  launchOptions: process.env.PW_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PW_CHROMIUM_EXECUTABLE } : {},
};
const GLOBAL_STATE_SPECS = /feed-groups\.spec\.ts$/;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: "en-US",
    timezoneId: "Asia/Seoul",
    trace: "off",
  },
  projects: [
    {
      name: "mobile-chromium",
      use: mobile,
      testIgnore: GLOBAL_STATE_SPECS,
    },
    {
      // 전역 데이터(activity_categories.enabled 등)를 잠깐 바꾸는 스펙. 다른 테스트가 모두 끝난 뒤 worker 1개로만 돈다:
      // fullyParallel에서 다른 worker의 테스트(또는 --repeat-each의 다른 회차)가 바뀐 값을 보지 않게 한다.
      // 앞 프로젝트에 실패가 있으면 Playwright가 이 프로젝트를 건너뛴다(--no-deps로 따로 돌릴 수 있다).
      name: "global-state",
      use: mobile,
      testMatch: GLOBAL_STATE_SPECS,
      dependencies: ["mobile-chromium"],
      workers: 1,
    },
  ],
  webServer: {
    command: `pnpm dev --port ${PORT}`,
    url: `http://localhost:${PORT}/dev/ui`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    // 로비 QR 주소의 기준(JT-809). 따로 주지 않으면 이 개발 서버 주소
    env: { APP_URL: process.env.APP_URL ?? `http://localhost:${PORT}` },
  },
});
