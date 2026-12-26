import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parse } from "yaml";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");
const workflow = parse(readFileSync(new URL("../.github/workflows/codeql.yml", import.meta.url), "utf8"));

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
  assert.equal(Object.hasOwn(workflow.on, "push"), false);
  assert.deepEqual(workflow.on.schedule, [{ cron: "17 3 * * *" }]);
  assert.deepEqual(workflow.on.pull_request.branches, ["main"]);
  assert.equal(workflow.jobs.analyze.if, "github.event_name != 'workflow_dispatch' || github.ref == 'refs/heads/main'");
  assert.equal(
    workflow.jobs["analyze-swift"].if,
    "github.event_name != 'pull_request' && (github.event_name != 'workflow_dispatch' || github.ref == 'refs/heads/main')",
  );
  assert.equal(workflow.concurrency.group, "codeql-${{ github.event_name }}-${{ github.ref }}");
  assert.equal(workflow.concurrency["cancel-in-progress"], "${{ github.event_name == 'pull_request' }}");
});

test("CodeQL 분석 언어와 SARIF 기록 권한을 유지한다", () => {
  assert.deepEqual(workflow.permissions, { contents: "read" });
  const { analyze } = workflow.jobs;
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

test("JS 분석은 배포 소스를 유지한 채 테스트·데이터 경로를 제외하고 300분 상한을 사용한다", () => {
  const { analyze } = workflow.jobs;
  assert.equal(analyze["timeout-minutes"], 300);
  const jsEntry = analyze.strategy.matrix.include.find(
    ({ language }) => language === "javascript-typescript",
  );
  assert.equal(jsEntry?.["config-file"], "./.github/codeql/javascript-typescript.yml");
  const initStep = analyze.steps.find(({ name }) => name === "Initialize CodeQL");
  assert.equal(initStep?.with?.["config-file"], "${{ matrix.config-file }}");

  const jsConfig = parse(
    readFileSync(new URL("../.github/codeql/javascript-typescript.yml", import.meta.url), "utf8"),
  );
  assert.equal(Object.hasOwn(jsConfig, "paths"), false);
  assert.ok(Array.isArray(jsConfig["paths-ignore"]));
  assert.ok(jsConfig["paths-ignore"].includes("**/*.test.ts"));
  const protectedPrefixes = ["apps/web/src", "apps/api/src", "apps/admin-web/src", "packages"];
  for (const pattern of jsConfig["paths-ignore"]) {
    for (const prefix of protectedPrefixes) {
      assert.equal(
        pattern.startsWith(prefix),
        false,
        `paths-ignore는 앱·패키지 소스(${prefix})를 제외하면 안 된다: ${pattern}`,
      );
    }
  }
});
