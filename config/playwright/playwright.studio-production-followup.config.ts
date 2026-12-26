import { existsSync } from "node:fs";

import { defineConfig } from "@playwright/test";

import baseConfig from "../../playwright.config";
import { VISUAL_TITLES } from "../../scripts/studio-stabilization-followup-cases.mjs";

// 목록 확인은 브라우저·서버를 시작하지 않는다. 실제 실행에는 production 빌드를 요구한다.
if (!process.argv.includes("--list") && !existsSync("dist/index.html")) throw new Error("정확한 SHA의 production build가 먼저 필요합니다.");

// 공용 설정의 개발·미리보기 포트와 무관하게 이 검사가 띄운 서버만 사용한다.
const port = 5199;
const baseURL = `http://127.0.0.1:${port}`;

/** 원래 두 시각 검사의 임계값·timeout을 유지하고 서버만 production preview로 고정한다. */
export default defineConfig({
  ...baseConfig,
  testDir: "../../e2e",
  testMatch: "studio-3d-visual-verification.spec.ts",
  grep: VISUAL_TITLES.map(title => new RegExp(`${RegExp.escape(title)}$`, "u")),
  reporter: [["list"], ["json"]],
  retries: 0,
  workers: 1,
  use: { ...baseConfig.use, baseURL },
  webServer: {
    command: `pnpm exec vite preview --config apps/web/vite.config.ts --host 127.0.0.1 --port ${port} --strictPort`,
    cwd: "../..",
    url: `${baseURL}/`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
