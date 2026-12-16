import { existsSync } from "node:fs";
import { resolve } from "node:path";

import { defineConfig } from "@playwright/test";

const PORT = Number(process.env.PLAYWRIGHT_PORT || "5339");
const SINGLE_PROCESS_ARGS =
  process.env.PLAYWRIGHT_SINGLE_PROCESS === "1"
    ? ["--single-process", "--no-zygote", "--no-sandbox"]
    : undefined;
const PREVIEW_OUT_DIR = process.env.PLAYWRIGHT_PREVIEW_OUT_DIR;
const HAS_DIST_BUNDLE =
  existsSync(resolve(__dirname, "../../dist/index.html"))
  && process.env.TOONSTUDIO_E2E_PREVIEW !== "0";

export default defineConfig({
  testDir: "../../e2e",
  testMatch: "studio-conti-collab-dubbing-e2e.spec.ts",
  outputDir: "../../test-results/conti-collab-dubbing",
  timeout: 240_000,
  expect: { timeout: 90_000 },
  workers: 1,
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: "list",
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    locale: "ko-KR",
    viewport: { width: 1440, height: 900 },
    headless: true,
    serviceWorkers: "block",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    ...(SINGLE_PROCESS_ARGS
      ? { launchOptions: { args: SINGLE_PROCESS_ARGS } }
      : {}),
    ...(process.env.PLAYWRIGHT_CHANNEL !== undefined
      ? process.env.PLAYWRIGHT_CHANNEL
        ? { channel: process.env.PLAYWRIGHT_CHANNEL }
        : {}
      : { channel: "chrome" }),
  },
  webServer: {
    cwd: "../..",
    command: PREVIEW_OUT_DIR
      ? `vite preview --config apps/web/vite.config.ts --outDir "${PREVIEW_OUT_DIR}" --host 127.0.0.1 --port ${PORT} --strictPort`
      : HAS_DIST_BUNDLE
        ? `vite preview --config apps/web/vite.config.ts --host 127.0.0.1 --port ${PORT} --strictPort`
        : `vite --config apps/web/vite.config.ts --host 127.0.0.1 --port ${PORT} --strictPort --bypass-lock`,
    url: `http://127.0.0.1:${PORT}/studio/generate`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
