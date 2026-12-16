import { existsSync } from "node:fs";
import { resolve } from "node:path";

import { defineConfig } from "@playwright/test";

const external = process.env.STUDIO_3D_GENRE_URL;
const port = 5_261;
const hasDistBundle =
  existsSync(resolve(__dirname, "../../dist/index.html"))
  && process.env.TOONSTUDIO_E2E_PREVIEW !== "0";
const executablePath = process.env.PLAYWRIGHT_EXECUTABLE_PATH;
const channel = process.env.PLAYWRIGHT_CHANNEL ?? "chrome";
const SOFTWARE_GPU_ARGS = [
  "--use-gl=angle",
  "--use-angle=swiftshader",
  "--enable-unsafe-swiftshader",
];

/**
 * V30~V31 8대 장르 확장·세부 히어로 소품·19개 서랍 한글 초성 검색·GLB 바이너리 사전 가드
 * 실브라우저 UX·반응형·접근성(axe-core) 전용 Playwright 설정.
 * 로컬 터미널: `pnpm exec playwright test --config config/playwright/playwright.studio-3d-genre.config.ts`
 * CI 번들 Chromium: `PLAYWRIGHT_CHANNEL="" pnpm exec playwright test --config config/playwright/playwright.studio-3d-genre.config.ts`
 */
export default defineConfig({
  testDir: "../../e2e",
  testMatch: "studio-3d-genre-search-ux.spec.ts",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  workers: process.env.CI ? 2 : 3,
  timeout: 180_000,
  expect: { timeout: 25_000 },
  reporter: "list",
  outputDir: "../../test-results/studio-3d-genre-ux",
  use: {
    baseURL: external ?? `http://127.0.0.1:${port}`,
    headless: true,
    locale: "ko-KR",
    timezoneId: "Asia/Seoul",
    reducedMotion: "reduce",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    viewport: { width: 1440, height: 960 },
    ...(executablePath
      ? { launchOptions: { executablePath, args: SOFTWARE_GPU_ARGS } }
      : {
          ...(channel ? { channel } : {}),
          launchOptions: { args: SOFTWARE_GPU_ARGS },
        }),
  },
  webServer: external
    ? undefined
    : {
        command: hasDistBundle
          ? `pnpm exec vite preview --config apps/web/vite.config.ts --host 127.0.0.1 --port ${port} --strictPort`
          : `pnpm exec vite --config apps/web/vite.config.ts --host 127.0.0.1 --port ${port} --strictPort`,
        cwd: "../..",
        url: `http://127.0.0.1:${port}/studio/3d/dcc/model`,
        reuseExistingServer: !process.env.CI,
        timeout: 180_000,
      },
});
