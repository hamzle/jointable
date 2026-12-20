import { defineConfig, devices } from "@playwright/test";

// JT-905 성능 측정(D-18): 운영 빌드(next start)에서 모바일 4G 프로파일로 피드 첫 화면을 잰다.
// 개발 서버는 느리고 들쭉날쭉해 측정에 쓰지 않는다. `pnpm test:perf`가 빌드부터 한다.
const PORT = Number(process.env.PERF_PORT ?? 3300);

export default defineConfig({
  testDir: "./perf",
  testMatch: /\.perf\.ts$/,
  fullyParallel: false,
  workers: 1, // 측정끼리 CPU를 나눠 쓰지 않게
  retries: 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    ...devices["Pixel 7"],
    launchOptions: process.env.PW_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PW_CHROMIUM_EXECUTABLE } : {},
    baseURL: `http://localhost:${PORT}`,
    locale: "en-US",
    timezoneId: "Asia/Seoul",
    trace: "off",
  },
  webServer: {
    command: `pnpm build && pnpm start --port ${PORT}`,
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 300_000,
  },
});
