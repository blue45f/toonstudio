import { existsSync } from "node:fs";
import { resolve } from "node:path";

import { defineConfig } from "@playwright/test";

const hasDistBundle =
  existsSync(resolve(__dirname, "../../dist/index.html"))
  && process.env.TOONSTUDIO_E2E_PREVIEW !== "0";

export default defineConfig({
  testDir: "../../e2e", testMatch: ["engineering-seminar.spec.ts"],
  fullyParallel: true, forbidOnly: Boolean(process.env.CI), retries: 0, workers: process.env.CI ? 2 : 4,
  timeout: 90_000, expect: { timeout: 20_000 }, reporter: [["list"]],
  use: { baseURL: "http://127.0.0.1:5319", browserName: "chromium", channel: process.env.CI ? undefined : "chrome", locale: "ko-KR", screenshot: "only-on-failure", trace: "retain-on-failure" },
  webServer: {
    command: hasDistBundle
      ? "pnpm exec vite preview --config apps/web/vite.config.ts --host 127.0.0.1 --port 5319 --strictPort"
      : "pnpm exec vite --config apps/web/vite.config.ts --host 127.0.0.1 --port 5319 --strictPort",
    cwd: "../..",
    env: { TOONSPECTRUM_VITE_CACHE_DIR: "node_modules/.cache/seminar-e2e" },
    url: "http://127.0.0.1:5319", reuseExistingServer: false, timeout: 120_000,
  },
});
