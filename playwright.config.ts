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
  // 개발 서버 하나를 여러 worker가 함께 쓴다. 처음 요청한 화면·라우트는 그때 컴파일되므로 worker가 많으면 응답이 5초를 넘겨
  // 동작과 무관한 실패가 난다(기본값은 논리 코어의 절반, 12코어에서 6개일 때 38개 실패). 로컬은 4개, E2E_WORKERS로 바꾼다
  workers: process.env.E2E_WORKERS ? Number(process.env.E2E_WORKERS) : process.env.CI ? undefined : 4,
  // 같은 이유로 기대값 대기를 5초에서 늘린다. 실제로 멈춘 화면은 이 시간이나 테스트 제한(30초)에서 실패한다
  expect: { timeout: 15_000 },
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
