import { defineConfig } from "@playwright/test";

import layeredStage from "./playwright.layered-stage.config";

// 15종 작화 도구 E2E와 독립 실행한다. 인증/API fixture 외에는 실제 UI·IDB·Canvas를 사용한다.
export default defineConfig(layeredStage, {
  testMatch: "studio-easy-comic-artwork-roundtrip.spec.ts",
  outputDir: "../../test-results/easy-comic-artwork-roundtrip",
  timeout: 240_000,
});
