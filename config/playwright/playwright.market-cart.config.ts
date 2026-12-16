import { join, resolve } from "node:path";

import { defineConfig } from "@playwright/test";

const root = resolve(__dirname, "../..");
const portText = process.env.MARKET_BROWSER_PORT ?? "5329";
const port = Number(portText);
if (!/^[0-9]+$/u.test(portText) || !Number.isSafeInteger(port) || port < 1 || port > 65_535) {
  throw new Error("MARKET_BROWSER_PORT는 1~65535 사이의 정수여야 합니다.");
}
const baseURL = "http://127.0.0.1:" + port;
const output = resolve(root, process.env.MARKET_BROWSER_OUTPUT || "artifacts/market-cart-browser");
const executablePath = process.env.PLAYWRIGHT_EXECUTABLE_PATH?.trim();
const desktop = { viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false };
const mobile = { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true };
const visual = ["market-cart.visual.spec.ts", "market-cart.states.spec.ts"];

// 실제 앱의 라우트·CSS를 확인한다. API 응답은 각 테스트의 명시적 loopback fixture가 소유한다.
export default defineConfig({
  testDir: resolve(root, "e2e"),
  testMatch: ["market-cart.spec.ts", "market-cart-boundaries.spec.ts", ...visual],
  outputDir: join(output, "test-results"),
  fullyParallel: true,
  forbidOnly: true,
  retries: 0,
  workers: process.env.CI ? 2 : 4,
  timeout: 180_000,
  expect: { timeout: 30_000 },
  reporter: [["line"], ["json", { outputFile: join(output, "playwright.json") }]],
  use: {
    browserName: "chromium",
    baseURL,
    headless: true,
    locale: "ko-KR",
    timezoneId: "Asia/Seoul",
    deviceScaleFactor: 1,
    reducedMotion: "reduce",
    serviceWorkers: "block",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    actionTimeout: 30_000,
    navigationTimeout: 120_000,
    // CI는 잠금파일의 Chromium을 사용하고, 로컬 실행 파일은 명시한 경우에만 허용한다.
    launchOptions: executablePath ? { executablePath } : {},
  },
  projects: [
    { name: "desktop-light", metadata: { theme: "light" },
      use: { ...desktop, colorScheme: "light" } },
    { name: "desktop-dark", testMatch: visual, metadata: { theme: "dark" },
      use: { ...desktop, colorScheme: "dark" } },
    { name: "desktop-contrast", testMatch: visual, metadata: { theme: "contrast" },
      use: { ...desktop, colorScheme: "dark" } },
    { name: "mobile-light", testMatch: visual, metadata: { theme: "light" },
      use: { ...mobile, colorScheme: "light" } },
    { name: "mobile-dark", testMatch: visual, metadata: { theme: "dark" },
      use: { ...mobile, colorScheme: "dark" } },
    { name: "mobile-contrast", testMatch: visual, metadata: { theme: "contrast" },
      use: { ...mobile, colorScheme: "dark" } },
  ],
  webServer: {
    command: "node node_modules/vite/bin/vite.js --config apps/web/vite.config.ts --host 127.0.0.1 --port " + port + " --strictPort",
    cwd: root,
    url: baseURL + "/market",
    env: { NEST_API_URL: "http://127.0.0.1:4001" },
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
