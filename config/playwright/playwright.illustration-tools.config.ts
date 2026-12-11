import { defineConfig } from "@playwright/test";

import layeredStage from "./playwright.layered-stage.config";

// 정식 layered-stage 실행 환경·타임아웃·단일 워커를 그대로 사용하고 대상과 산출물만 구분한다.
export default defineConfig(layeredStage, {
  testMatch: ["studio-illustration-tools.spec.ts", "studio-illustration-request-recovery.spec.ts"],
  outputDir: "../../test-results/illustration-tools",
});
