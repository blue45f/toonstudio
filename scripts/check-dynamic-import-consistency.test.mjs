import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

import { ROOT } from "./agent-harness.mjs";
import { checkDynamicImportConsistency, formatReport } from "./check-dynamic-import-consistency.mjs";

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
  if (report.metrics.staticDynamicSplitHeadroom < 0) {
    // 실패한 CI에서도 전체 혼합 경로를 확인하고 기준선은 그대로 유지한다.
    for (const detail of report.splitDetails) {
      console.error("[dynamic-import-gate] split", JSON.stringify(detail));
    }
  }
  assert.equal(report.ok, true, formatReport(report));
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

test("혼합 분할은 상한 아래·동일·초과에서 양쪽 경로와 남은 여유를 일관되게 보고한다", (t) => {
  const dir = makeTempWorkspace((root) => {
    const app = path.join(root, "apps/web/src/app");
    writeFileSync(path.join(app, "Heavy.ts"), "export const Heavy = 1;\n", "utf8");
    writeFileSync(path.join(app, "Other.ts"), "export const Other = 2;\n", "utf8");
    writeFileSync(path.join(app, "main.tsx"),
      'export { Heavy } from "./Heavy";\nexport { Other } from "./Other";\nexport const loadOther = () => import("./Other");\n', "utf8");
    writeFileSync(path.join(app, "z-static.ts"), 'export { Heavy } from "@/app/Heavy";\n', "utf8");
    writeFileSync(path.join(app, "a-loader.ts"), 'export const loadHeavy = () => import("./Heavy");\n', "utf8");
    writeFileSync(path.join(app, "types.ts"), 'import type { Heavy } from "./Heavy";\nexport type T = typeof Heavy;\n', "utf8");
  });
  (t.onTestFinished ?? t.after.bind(t))(() => rmSync(dir, { recursive: true, force: true }));

  const app = "apps/web/src/app/";
  const expected = [
    { module: app + "Heavy.ts", staticImports: [
      { importer: app + "main.tsx", specifier: "./Heavy" },
      { importer: app + "z-static.ts", specifier: "@/app/Heavy" },
    ], dynamicImports: [{ importer: app + "a-loader.ts", specifier: "./Heavy" }] },
    { module: app + "Other.ts", staticImports: [{ importer: app + "main.tsx", specifier: "./Other" }],
      dynamicImports: [{ importer: app + "main.tsx", specifier: "./Other" }] },
  ];
  for (const [cap, headroom, ok] of [[8, 6, true], [3, 1, true], [2, 0, true], [1, -1, false]]) {
    const report = checkDynamicImportConsistency({
      root: dir,
      baseline: { maxRawLazyCalls: 0, maxRawLazyFiles: 0, maxStaticDynamicSplits: cap },
    });
    assert.equal(report.ok, ok);
    assert.equal(report.metrics.staticDynamicSplits, 2);
    assert.equal(report.metrics.staticDynamicSplitHeadroom, headroom);
    assert.deepEqual(report.splitModules, expected.map(item => item.module));
    assert.deepEqual(report.splitDetails, expected);
    assert.equal(report.violations.length, ok ? 0 : 1);
    if (!ok) assert.ok(report.violations[0].includes("정적+동적 동시 import 분할 모듈 상한 초과"));
    const formatted = formatReport(report);
    assert.ok(formatted.includes(headroom >= 0 ? `분할 모듈 여유: ${headroom}개` : `분할 모듈 여유: 상한 초과 ${-headroom}개`));
    if (headroom > 5) {
      assert.ok(!formatted.includes("정적+동적 분할 후보"));
    } else {
      assert.ok(formatted.includes(app + 'z-static.ts → "@/app/Heavy"'));
      assert.ok(formatted.includes(app + 'a-loader.ts → "./Heavy"'));
      assert.ok(!formatted.includes(app + "types.ts"));
    }
  }
});
