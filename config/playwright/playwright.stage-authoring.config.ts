import { basename } from "node:path";
import { defineConfig } from "@playwright/test";

import studio from "../../playwright.config";
import suite from "./tsconfig.stage-authoring.json";

// 타입 검사와 실행에서 같은 장면을 다룬다. 기즈모 검사의 전용 서버와 러너는 사용하지 않는다.
const tests = suite.files.filter(path => path.endsWith(".spec.ts"));
if (!tests.length || !studio.webServer || Array.isArray(studio.webServer)) {
  throw new Error("장면 편집 검사 목록과 스튜디오 미리보기 서버 설정을 확인해 주세요.");
}

export default defineConfig({
  ...studio,
  testDir: "../../e2e",
  testMatch: tests.map(path => "**/" + basename(path)),
  webServer: { ...studio.webServer, cwd: "../.." },
});
