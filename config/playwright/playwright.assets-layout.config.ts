import { existsSync } from "node:fs";
import { resolve } from "node:path";

import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:5388";
const channel = process.env.PLAYWRIGHT_CHANNEL ?? "chrome";
const hasDistBundle =
  existsSync(resolve(__dirname, "../../dist/index.html"))
  && process.env.TOONSTUDIO_E2E_PREVIEW !== "0";

export default defineConfig({
  testDir: "../../e2e",
  testMatch: "studio-assets-layout.spec.ts",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  workers: process.env.CI ? 2 : 3,
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: {
    baseURL,
    ...(channel ? { channel } : {}),
    headless: true,
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  // Exercise this checkout's CSS chunks when built, with a dev fallback if dist is absent.
  webServer: {
    command: hasDistBundle
      ? "pnpm exec vite preview --config apps/web/vite.config.ts --host 127.0.0.1 --port 5388 --strictPort"
      : "pnpm exec vite --config apps/web/vite.config.ts --host 127.0.0.1 --port 5388 --strictPort",
    cwd: "../..",
    url: baseURL,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
