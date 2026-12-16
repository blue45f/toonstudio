import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "../../e2e",
  testMatch: [
    "studio-layered-stage-workbench.spec.ts",
    "studio-illustration-tools.spec.ts",
    "studio-illustration-request-recovery.spec.ts",
    "studio-illustration-receipt-cancel.spec.ts",
  ],
  outputDir: "../../test-results/layered-stage",
  timeout: 120_000,
  expect: { timeout: 20_000 },
  workers: process.env.CI ? 2 : 4,
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:5317", locale: "ko-KR",
    viewport: { width: 1440, height: 900 }, headless: true,
    serviceWorkers: "block", trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: {
    env: { TOONSPECTRUM_VITE_CACHE_DIR: ".qa/layered-stage-vite" },
    cwd: "../..",
    command: "pnpm exec vite --config apps/web/vite.config.ts --host 127.0.0.1 --port 5317 --strictPort",
    url: "http://127.0.0.1:5317/studio/generate",
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
