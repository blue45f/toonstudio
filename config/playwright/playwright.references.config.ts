import { defineConfig } from "@playwright/test";

import { shouldUsePreviewBundle } from "./preview-bundle";

const port = Number(process.env.PLAYWRIGHT_REFERENCES_PORT ?? 4174);
const baseURL = `http://127.0.0.1:${port}`;
const hasDistBundle = shouldUsePreviewBundle();

export default defineConfig({
  testDir: "../../e2e",
  testMatch: "kmas-references.spec.ts",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  reporter: [["list"], ["html", { outputFolder: "../../test-results/references/report", open: "never" }]],
  outputDir: "../../test-results/references/results",
  use: { baseURL, locale: "ko-KR", reducedMotion: "reduce", trace: "retain-on-failure", screenshot: "only-on-failure" },
  webServer: {
    command: hasDistBundle
      ? `pnpm exec vite preview --config apps/web/vite.config.ts --host 127.0.0.1 --port ${port} --strictPort`
      : `pnpm exec vite --config apps/web/vite.config.ts --host 127.0.0.1 --port ${port} --strictPort`,
    cwd: "../..",
    url: baseURL,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
