import { defineConfig, devices } from "@playwright/test";

// E2E·접근성 검사. 개발 서버에서 돈다(개발용 컴포넌트 갤러리 /dev/ui는 운영 빌드에서 404).
const PORT = Number(process.env.E2E_PORT ?? 3200);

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
      // 모바일 우선: 기기 이름으로 에뮬레이션(Chromium 엔진)
      use: {
        ...devices["Pixel 7"],
        // 미리 설치된 Chromium을 쓰는 환경(예: 클라우드 세션)에서만 지정한다. 평소에는 playwright install 브라우저
        launchOptions: process.env.PW_CHROMIUM_EXECUTABLE
          ? { executablePath: process.env.PW_CHROMIUM_EXECUTABLE }
          : {},
      },
    },
  ],
  webServer: {
    command: `pnpm dev --port ${PORT}`,
    url: `http://localhost:${PORT}/dev/ui`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
