import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parse } from "yaml";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");
const workflow = parse(readFileSync(new URL("../.github/workflows/codeql.yml", import.meta.url), "utf8"));
const codeqlConfig = parse(readFileSync(new URL("../.github/codeql/codeql-config.yml", import.meta.url), "utf8"));

test("Swift 빌드는 공유 scheme으로 SPM 패키지 그래프 전체를 한 번의 일관된 빌드로 처리한다", () => {
  const steps = workflow.jobs["analyze-swift"].steps;
  const resolve = steps.find(({ name }) => name === "Resolve Swift packages");
  const build = steps.find(({ name }) => name === "Build iOS app");
  // -target 빌드는 CodeQL #3206에서 KeyboardPlugin.modulemap을 찾지 못해
  // 실패했고, OBJROOT/SYMROOT 통일로는 고칠 수 없었다(참조 경로가 로컬
  // 패키지 자체의 build/ 디렉터리라 빌드 설정과 무관하다). 스킴 빌드로
  // 바꾸고 산출물은 -derivedDataPath 하나로 통일한다.
  assert.ok(steps.indexOf(resolve) !== -1 && steps.indexOf(resolve) < steps.indexOf(build));
  assert.match(resolve.run, /xcodebuild -resolvePackageDependencies -project apps\/mobile\/ios\/App\/App\.xcodeproj/u);
  assert.match(build.run, /-scheme App/u);
  assert.match(build.run, /-derivedDataPath "\$RUNNER_TEMP\//u);
  assert.doesNotMatch(build.run, /-target App/u);
  assert.doesNotMatch(build.run, /\bOBJROOT=/u);
  assert.doesNotMatch(build.run, /\bSYMROOT=/u);
});

test("Swift 분석은 빌드 추적이 가능한 macOS 26 러너와 Xcode 26 툴체인을 먼저 선택한다", () => {
  const analyzeSwift = workflow.jobs["analyze-swift"];
  assert.equal(analyzeSwift["runs-on"], "macos-26");
  const steps = analyzeSwift.steps;
  const selectXcode = steps.find(({ name }) => name === "Select Xcode 26 toolchain");
  const resolve = steps.find(({ name }) => name === "Resolve Swift packages");
  const init = steps.find(({ name }) => name === "Initialize CodeQL");
  assert.ok(selectXcode, "Select Xcode 26 toolchain 단계가 있어야 한다");
  assert.match(selectXcode.run, /Xcode_26\*\.app/u);
  assert.match(selectXcode.run, /xcode-select -s/u);
  assert.ok(steps.indexOf(selectXcode) < steps.indexOf(resolve));
  assert.ok(steps.indexOf(selectXcode) < steps.indexOf(init));
});

test("CodeQL은 더미 커밋 없이 main 기준 분석을 다시 실행할 수 있다", () => {
  assert.ok(Object.hasOwn(workflow.on, "workflow_dispatch"));
  assert.deepEqual(workflow.on.workflow_dispatch.inputs.run_swift, {
    description: "Swift(macOS 26) 분석 포함 여부",
    type: "boolean",
    default: false,
  });
  assert.equal(Object.hasOwn(workflow.on, "push"), false);
  assert.deepEqual(workflow.on.schedule, [
    { cron: "17 3 * * *" },
    { cron: "43 5 * * 1" },
  ]);
  assert.deepEqual(workflow.on.pull_request.branches, ["main"]);
  assert.deepEqual(workflow.on.pull_request.types, ["opened", "synchronize", "reopened", "closed"]);
  assert.equal(
    workflow.jobs.analyze.if,
    "(github.event_name != 'pull_request' || github.event.action != 'closed') && (github.event_name != 'workflow_dispatch' || github.ref == 'refs/heads/main') && (github.event_name != 'schedule' || github.event.schedule != '43 5 * * 1')",
  );
  assert.equal(
    workflow.jobs["analyze-swift"].if,
    "needs.swift-needed.result == 'success' && needs.swift-needed.outputs.run == 'true'",
  );
  assert.equal(
    workflow.concurrency.group,
    "codeql-${{ github.event_name }}-${{ github.event.pull_request.number || github.ref }}${{ github.event_name == 'schedule' && github.event.schedule == '43 5 * * 1' && '-swift' || '' }}",
  );
  assert.equal(workflow.concurrency["cancel-in-progress"], "${{ github.event_name == 'pull_request' }}");
  const decision = workflow.jobs["swift-needed"];
  assert.equal(decision.if, "github.event_name == 'schedule' || (github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/main' && inputs.run_swift == true)");
  assert.equal(workflow.jobs["analyze-swift"].needs, "swift-needed");
  assert.deepEqual(decision.permissions, { actions: "read", contents: "read" });
  const shell = decision.steps[0].run;
  assert.match(shell, /run=true/u);
  assert.match(shell, /Analyze \(swift\).*conclusion == "success"/u);
  assert.match(shell, /pnpm-lock\.yaml/u);
  assert.match(shell, /select\(\.path == "mobile"\)/u);
  assert.match(shell, /current_sig.*previous_sig.*run=false/su);

});

test("CodeQL 분석 설정 파일로 벤더·테스트·문서·보조 스크립트를 제외한다", () => {
  const initStep = workflow.jobs.analyze.steps.find(({ uses }) => uses.startsWith("github/codeql-action/init@"));
  assert.equal(initStep?.with["config-file"], "./.github/codeql/codeql-config.yml");
  assert.deepEqual(codeqlConfig["paths-ignore"], [
    "crates/vendor/**",
    "third_party/**",
    "apps/web/public/wasm/**",
    "apps/web/public/assets/3d/**",
    "apps/web/public/audio/**",
    "apps/web/public/video/**",
    "apps/web/public/brand/**",
    "apps/web/public/data/**",
    "apps/web/public/fonts/**",
    "apps/web/public/i18n/**",
    "apps/web/public/models/**",
    "apps/web/public/images/**",
    "**/*.test.*",
    "**/*.spec.*",
    "**/__tests__/**",
    "**/__fixtures__/**",
    "tests/**",
    "e2e/**",
    "scripts/**/*.test.*",
    "scripts/__tests__/**",
    "docs/**",
    "data/**",
    "openwiki/**",
    "tools/blender/**",
    "tools/blender-research/**",
    ".agents/**",
    ".opencode/**",
  ]);
});

test("CodeQL 분석 언어와 SARIF 기록 권한을 유지한다", () => {
  assert.deepEqual(workflow.permissions, { contents: "read" });
  const { analyze } = workflow.jobs;
  assert.equal(analyze["timeout-minutes"], 300);
  assert.deepEqual(analyze.permissions, { actions: "read", contents: "read", "security-events": "write" });
  assert.deepEqual(analyze.strategy.matrix.include.map(({ language }) => language).sort(), [
    "actions", "c-cpp", "javascript-typescript", "python", "rust",
  ]);
  assert.equal(analyze.steps[0].with["persist-credentials"], false);
  assert.ok(analyze.steps.every(({ uses }) => /@[0-9a-f]{40}$/u.test(uses)));
  const uploadStep = analyze.steps.find(({ uses }) => uses.startsWith("github/codeql-action/analyze@"));
  assert.equal(uploadStep?.with.category, "/language:${{ matrix.language }}");

  const analyzeSwift = workflow.jobs["analyze-swift"];
  assert.deepEqual(analyzeSwift.permissions, { actions: "read", contents: "read", "security-events": "write" });
  assert.equal(analyzeSwift.steps[0].with["persist-credentials"], false);
  assert.ok(
    analyzeSwift.steps
      .filter(({ uses }) => typeof uses === "string")
      .every(({ uses }) => /@[0-9a-f]{40}$/u.test(uses)),
  );
});
