import { existsSync } from "node:fs";

import { defineConfig } from "@playwright/test";

import baseConfig from "../../playwright.config";

const isListing = process.argv.includes("--list");
if (process.env.STUDIO_BG3D_WEBGPU_GIZMO !== "1") {
  throw new Error("BG3D runtime verification requires STUDIO_BG3D_WEBGPU_GIZMO=1.");
}
if (!isListing && !existsSync("dist/index.html")) {
  throw new Error("Missing production build. Run pnpm run build:bundle before the BG3D runtime gate.");
}

const port = 5_207;
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  ...baseConfig,
  testDir: "../../e2e",
  // A .runtime.ts file is intentionally outside ordinary Playwright .spec/.test discovery.
  // Only this explicit production configuration collects it, without skipping any assertions.
  testMatch: "studio-bg3d-production-rotation.runtime.ts",
  grep: /WebGPU 기즈모 연속 회전은 이전 실루엣을 누적하지 않는다/u,
  retries: 0,
  workers: 1,
  globalSetup: "../../scripts/studio-bg3d-runtime-setup.mts",
  outputDir: "../../test-results/bg3d-runtime",
  reporter: isListing
    ? [["list"]]
    : [
        ["list"],
        ["html", { outputFolder: "../../test-results/bg3d-runtime-report", open: "never" }],
        ["json", { outputFile: "../../test-results/bg3d-runtime-results.json" }],
        ["../../scripts/studio-bg3d-runtime-reporter.ts"],
      ],
  use: {
    ...baseConfig.use,
    baseURL,
    screenshot: "only-on-failure",
    trace: { mode: "on", screenshots: false, snapshots: true, sources: true },
  },
  webServer: {
    command: `pnpm exec vite preview --config apps/web/vite.config.ts --host 127.0.0.1 --port ${port} --strictPort`,
    cwd: "../..",
    url: `${baseURL}/`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
