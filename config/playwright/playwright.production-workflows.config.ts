import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "../../e2e",
  projects: [
    { testMatch: ["production-workflows.spec.ts", "production-submission-visual-review.spec.ts", "production-voice-review.spec.ts", "studio-manuscript-offline-chrome.spec.ts"] },
    // 기존 제작 검사를 모두 유지하고, 다음 화 초안과 컷 계획을 저장한 뒤 다시 여는 두 화면을 함께 검사한다.
    { name: "episode-drafts", testMatch: "studio-episode-drafts.spec.ts", grep: /@episode-draft\b/u },
    // 검색에서 원고 도구를 열고 돌아가는 모바일 흐름 및 실제 도형 실행 취소.
    { name: "drawing-tool-entry", testMatch: "studio-drawing-tool-entry.spec.ts" },
    {
      name: "drawing-canvas",
      testMatch: ["studio-selected-panel-dialogue.spec.ts", "studio-drawing-filter-entry.spec.ts"],
      grep: /@drawing-canvas\b/u,
    },
  ],
  workers: process.env.CI ? 2 : 4,
  fullyParallel: true,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  outputDir: "../../.qa/production-workflows/results",
  reporter: [["list"], ["json", { outputFile: "../../.qa/production-workflows/results.json" }]],
  use: {
    baseURL: "http://127.0.0.1:5347",
    browserName: "chromium",
    locale: "ko-KR",
    timezoneId: "Asia/Seoul",
    headless: true,
    serviceWorkers: "block",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  webServer: {
    command: "pnpm exec vite --config apps/web/vite.config.ts --host 127.0.0.1 --port 5347 --strictPort",
    env: { TOONSTUDIO_VITE_STUDIO_HEADER_WARMUP: "1" },
    cwd: "../..",
    url: "http://127.0.0.1:5347",
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
