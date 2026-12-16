import { existsSync } from "node:fs";
import { resolve } from "node:path";

import { defineConfig, devices } from "@playwright/test";

const MARKET_E2E_PORT = Number(process.env.TOONSPECTRUM_MARKET_E2E_PORT ?? "5219");
if (!Number.isSafeInteger(MARKET_E2E_PORT) || MARKET_E2E_PORT < 1 || MARKET_E2E_PORT > 65_535) {
  throw new Error("TOONSPECTRUM_MARKET_E2E_PORT must be a valid TCP port.");
}
const HAS_DIST_BUNDLE =
  existsSync(resolve(__dirname, "../../dist/index.html"))
  && process.env.TOONSTUDIO_E2E_PREVIEW !== "0";

const CHANNEL = process.env.PLAYWRIGHT_CHANNEL ?? "chrome";
const SOFTWARE_GPU_ARGS = [
  "--use-gl=angle",
  "--use-angle=swiftshader",
  "--enable-unsafe-swiftshader",
];

/**
 * Market mock/browser gate. It owns one strict-port Vite process and never reuses an unrelated
 * checkout's server, which keeps the assertions bound to the current worktree.
 */
export default defineConfig({
  testDir: "../../e2e",
  testMatch: [
    "market.spec.ts",
    "market-asset-experience.spec.ts",
    "comprehensive-browser-audit.spec.ts",
    "studio-full-verification.spec.ts",
  ],
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  workers: process.env.CI ? 2 : 4,
  timeout: 120_000,
  expect: { timeout: 30_000 },
  reporter: [["list"]],
  use: {
    baseURL: `http://127.0.0.1:${MARKET_E2E_PORT}`,
    headless: true,
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        ...(process.env.PLAYWRIGHT_EXECUTABLE_PATH
          ? {
              launchOptions: {
                executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH,
                args: SOFTWARE_GPU_ARGS,
              },
            }
          : {
              ...(CHANNEL ? { channel: CHANNEL } : {}),
              launchOptions: { args: SOFTWARE_GPU_ARGS },
            }),
      },
    },
  ],
  webServer: {
    command: HAS_DIST_BUNDLE
      ? `pnpm exec vite preview --config apps/web/vite.config.ts --host 127.0.0.1 --port ${MARKET_E2E_PORT} --strictPort`
      : `pnpm exec vite --config apps/web/vite.config.ts --host 127.0.0.1 --port ${MARKET_E2E_PORT} --strictPort`,
    cwd: "../..",
    url: `http://127.0.0.1:${MARKET_E2E_PORT}/market`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
