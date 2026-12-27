import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

import { ROOT } from "./agent-harness.mjs";
import { checkDynamicImportConsistency } from "./check-dynamic-import-consistency.mjs";

function makeTempWorkspace(setupFn) {
  const dir = mkdtempSync(path.join(tmpdir(), "toonstudio-dyn-import-"));
  try {
    mkdirSync(path.join(dir, "apps/web/src/app"), { recursive: true });
    mkdirSync(path.join(dir, "apps/web/src/domains/creator/studio-shell"), { recursive: true });
    mkdirSync(path.join(dir, "apps/web/src/shared/lib"), { recursive: true });
    writeFileSync(
      path.join(dir, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          target: "ES2022",
          module: "ESNext",
          moduleResolution: "Bundler",
          jsx: "react-jsx",
          baseUrl: ".",
          paths: { "@/*": ["apps/web/src/*"] },
        },
      }),
      "utf8",
    );
    writeFileSync(
      path.join(dir, "apps/web/index.html"),
      '<script type="module" src="/src/app/main.tsx"></script>\n',
      "utf8",
    );
    writeFileSync(path.join(dir, "apps/web/src/shared/lib/lazy-retry.ts"), "export function lazyRetry(load) { return load; }\n", "utf8");
    writeFileSync(path.join(dir, "apps/web/src/app/main.tsx"), "export const app = true;\n", "utf8");
    writeFileSync(
      path.join(dir, "apps/web/src/domains/creator/studio-legacy-editor-adapter.tsx"),
      "export const adapter = true;\n",
      "utf8",
    );
    setupFn(dir);
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }
  return dir;
}

test("실제 저장소는 동적 import 일관성, 핵심 lazyRetry 전환, 핵심 지연 경계를 통과한다", () => {
  const report = checkDynamicImportConsistency({ root: ROOT });
  assert.equal(report.ok, true, report.violations.join("\n"));
  assert.ok(report.metrics.lazyRetryCalls >= 568);
  const sceneTargets = new Set([
    "apps/web/src/domains/creator/vrm/studio-vrm-export-glb-container.ts",
    "apps/web/src/domains/creator/bg3d/studio-bg3d-cut-targets.ts",
    "apps/web/src/domains/creator/bg3d/studio-bg3d-panel-copy.ts",
  ]);
  assert.deepEqual(report.splitModules.filter(file => sceneTargets.has(file)), [],
    "인형 전송과 빈 컷 조회·복사 모듈의 정적 import와 동적 import가 섞였습니다.");
});

test("필수 lazyRetry 허브 파일에 원시 lazy()가 재도입되면 실패한다", (t) => {
  const dir = makeTempWorkspace((root) => {
    mkdirSync(path.join(root, "apps/web/src/shared/components"), { recursive: true });
    writeFileSync(
      path.join(root, "apps/web/src/shared/components/site-header.tsx"),
      'import { lazy } from "react";\nexport const M = lazy(() => import("./m"));\n',
      "utf8",
    );
  });
  (t.onTestFinished ?? t.after.bind(t))(() => rmSync(dir, { recursive: true, force: true }));

  const report = checkDynamicImportConsistency({
    root: dir,
    baseline: {
      maxRawLazyCalls: 10,
      maxRawLazyFiles: 5,
      maxStaticDynamicSplits: 5,
      requiredLazyRetryFiles: ["apps/web/src/shared/components/site-header.tsx"],
      criticalLazyBoundaries: [],
    },
  });
  assert.equal(report.ok, false);
  assert.ok(report.violations.some((v) => v.includes("site-header.tsx")));
});

test("기준선 상한을 초과하는 새 React.lazy() 호출이나 정적+동적 분할 유입 시 실패한다", (t) => {
  const dir = makeTempWorkspace((root) => {
    writeFileSync(path.join(root, "apps/web/src/app/Heavy.tsx"), "export const Heavy = () => null;\n", "utf8");
    writeFileSync(
      path.join(root, "apps/web/src/app/main.tsx"),
      'import React from "react";\nimport { Heavy } from "./Heavy";\nexport const LazyHeavy = React.lazy(() => import("./Heavy"));\nexport { Heavy };\n',
      "utf8",
    );
  });
  (t.onTestFinished ?? t.after.bind(t))(() => rmSync(dir, { recursive: true, force: true }));

  const report = checkDynamicImportConsistency({
    root: dir,
    baseline: {
      maxRawLazyCalls: 0,
      maxRawLazyFiles: 0,
      maxStaticDynamicSplits: 0,
      requiredLazyRetryFiles: [],
      criticalLazyBoundaries: ["apps/web/src/app/Heavy.tsx"],
    },
  });
  assert.equal(report.ok, false);
  assert.ok(report.violations.some((v) => v.includes("핵심 지연 경계")));
  assert.ok(report.violations.some((v) => v.includes("React.lazy()/lazy()")));
  assert.ok(report.violations.some((v) => v.includes("정적+동적")));
  assert.deepEqual(report.splitModules, ["apps/web/src/app/Heavy.tsx"]);
});

test("테스트 지원 코드의 정적 import는 운영 청크의 중복 로딩으로 세지 않는다", (t) => {
  const dir = makeTempWorkspace((root) => {
    const app = path.join(root, "apps/web/src/app");
    const staticImport = 'import { Heavy } from "./Heavy";\nexport { Heavy };\n';
    writeFileSync(path.join(app, "Heavy.tsx"), "export const Heavy = () => null;\n", "utf8");
    writeFileSync(path.join(app, "main.tsx"), 'export const load = () => import("./Heavy");\n', "utf8");
    writeFileSync(path.join(app, "heavy-test-fixture.ts"), staticImport, "utf8");
    mkdirSync(path.join(app, "__tests__"));
    writeFileSync(path.join(app, "__tests__", "helpers.ts"), staticImport.replace("./Heavy", "../Heavy"), "utf8");
  });
  (t.onTestFinished ?? t.after.bind(t))(() => rmSync(dir, { recursive: true, force: true }));

  const report = checkDynamicImportConsistency({
    root: dir,
    baseline: { maxRawLazyCalls: 0, maxRawLazyFiles: 0, maxStaticDynamicSplits: 0 },
  });
  assert.equal(report.ok, true, report.violations.join("\n"));
  assert.deepEqual(report.splitModules, []);
});
