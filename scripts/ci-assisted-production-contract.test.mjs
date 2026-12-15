import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { resolveRequiredCoreLane } from "./ci-assisted-production-contract.mjs";
import { assertCoreResults, REQUIRED_CORE_GATES } from "./ci-core-gate.mjs";
import { executionTargetsByShard, REQUIRED_VITEST_TARGETS, SHARD_NAMES, targetIsCovered } from "./ci-core-regression-shards-impl.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");
const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const ci = read(".github/workflows/ci.yml");
const called = read(".github/workflows/studio-assisted-production.yml");
const expected = new Map([["studio-ai-drawing-layer.spec.ts",8],["studio-auto-color-workflow.spec.ts",2],["studio-shading-region.spec.ts",2],["studio-perspective-hand-reference.spec.ts",4],["studio-depth-normal-refinement.spec.ts",2],["studio-ai-relighting.spec.ts",4],["studio-production-workflow.spec.ts",6],["studio-reference-loupe.spec.ts",2],["studio-color-layer-pair-output.spec.ts",2],["studio-image-layer-output.spec.ts",2],["studio-eyedropper-sampling.spec.ts",2],["production-cover-planning.spec.ts",2],["studio-openpose-reference.spec.ts",2],["studio-clean-pen-image.spec.ts",2],["studio-mapped-humanoid-import.spec.ts",2],["studio-normal-cel-shading.spec.ts",2]]);
const expectedHead = "a".repeat(40);
const originalGates = ["lint", "typecheck", "static", "serial", "a11y", "build", "database", "vello"];

function job(source, name) {
  const body = source.split("\n  " + name + ":\n")[1]?.split(/\n {2}[a-z][a-z0-9-]*:\n/u)[0];
  assert.ok(body, "실제 CI job이 없습니다: " + name);
  return "  " + name + ":\n" + body;
}
function step(source, name) {
  const body = source.split(/(?=^ {6}- (?:name|uses):)/mu).find(value => value.startsWith("      - name: " + name + "\n"));
  assert.ok(body, "실제 검사 단계가 없습니다: " + name);
  return body;
}
const browserStep = step(called, "실제 데스크톱·터치 제작 UI 46사례");
const verdictStep = step(called, "정확한 46사례·재시도·누락·실패 검사");
const verdictBody = verdictStep.match(/node --input-type=module <<'NODE'\n([\s\S]*?)\n {10}NODE/u)?.[1]?.replace(/^ {10}/gmu, "");
assert.ok(verdictBody, "실제 workflow의 JSON 판정 본문을 읽어야 합니다.");

test("증거 경로는 job 구문 분석 후 실행기의 임시 폴더에서 초기화한다", () => {
  const jobSetup = job(called, "verify").split("\n    steps:\n")[0];
  assert.doesNotMatch(jobSetup, /\$\{\{[^}]*\brunner\./u, "job env에서는 runner context를 사용할 수 없습니다.");
  const setup = step(called, "검사 증거 임시 경로 준비");
  assert.ok(called.indexOf(setup) < called.indexOf("      - uses: actions/checkout@"));
  const body = setup.split("        run: |\n")[1]?.replace(/^ {10}/gmu, "");
  assert.ok(body, "실제 workflow의 경로 초기화 셸을 실행해야 합니다.");
  const dir = mkdtempSync(join(tmpdir(), "toonstudio-assisted-environment-"));
  try {
    const runnerTemp = join(dir, "runner temp");
    const githubEnv = join(dir, "github env");
    writeFileSync(githubEnv, "EXISTING_VALUE=preserved\n");
    const env = { ...process.env, RUNNER_TEMP: runnerTemp, GITHUB_ENV: githubEnv };
    const result = spawnSync("bash", ["--noprofile", "--norc", "-c", body], { encoding: "utf8", env, timeout: 10_000 });
    assert.equal(result.status, 0, result.stderr);
    const expected = join(runnerTemp, "studio-assisted-production");
    assert.equal(statSync(expected).isDirectory(), true);
    const saved = readFileSync(githubEnv, "utf8");
    assert.equal(saved, "EXISTING_VALUE=preserved\nASSISTED_EVIDENCE_DIR=" + expected + "\n");
    for (const missing of ["RUNNER_TEMP", "GITHUB_ENV"]) {
      const failedEnv = { ...env };
      delete failedEnv[missing];
      const failed = spawnSync("bash", ["--noprofile", "--norc", "-c", body], { encoding: "utf8", env: failedEnv, timeout: 10_000 });
      assert.notEqual(failed.status, 0, missing + " 누락은 실행을 중단해야 합니다.");
      assert.equal(readFileSync(githubEnv, "utf8"), saved);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("새 UI는 typecheck와 병렬로 시작하고 필수 core·verify가 실제 성공을 기다린다", () => {
  assert.deepEqual(REQUIRED_CORE_GATES, [...originalGates, "assisted-ui"]);
  const source = job(ci, "assisted-ui");
  assert.equal(resolveRequiredCoreLane("assisted-ui", source), called.split("\njobs:\n")[1]);
  assert.ok(job(ci, "core").includes("needs: [" + REQUIRED_CORE_GATES.join(", ") + "]"));
  assert.match(job(ci, "verify"), /^ {4}needs: core$/mu);
  const results = Object.fromEntries(originalGates.map(name => [name, { result: "success" }]));
  assert.throws(() => assertCoreResults(results), /assisted-ui/u);
  for (const result of ["failure", "skipped", "cancelled", "pending", "neutral"]) {
    assert.throws(() => assertCoreResults({ ...results, "assisted-ui": { result } }), /assisted-ui/u);
  }
  assert.doesNotThrow(() => assertCoreResults({ ...results, "assisted-ui": { result: "success" } }));
  const preflight = job(ci, "typecheck");
  assert.ok(preflight.includes("scripts/ci-assisted-production-contract.test.mjs"));
  assert.ok(preflight.indexOf("scripts/ci-assisted-production-contract.test.mjs") < preflight.indexOf("pnpm install --frozen-lockfile"));
});

test("셀 명암과 기존 조명의 13개 단위 회귀는 필수 foundation에서 한 번 실행한다", () => {
  const targets = [
    "apps/web/src/domains/creator/shading/StudioNormalCelControls.test.tsx",
    "apps/web/src/domains/creator/shading/studio-depth-normal-map.test.ts",
    "apps/web/src/domains/creator/shading/studio-depth-normal-refinement.test.ts",
    "apps/web/src/domains/creator/shading/studio-normal-cel-contract.test.ts",
    "apps/web/src/domains/creator/shading/studio-normal-cel-runtime.test.ts",
    "apps/web/src/domains/creator/shading/studio-normal-cel-tone.test.ts",
    "apps/web/src/domains/creator/shading/studio-normal-lighting-artistic-contract.test.ts",
    "apps/web/src/domains/creator/shading/studio-normal-lighting-artistic-worker.test.ts",
    "apps/web/src/domains/creator/shading/studio-normal-lighting-artistic.test.ts",
    "apps/web/src/domains/creator/shading/studio-normal-lighting-commit.test.ts",
    "apps/web/src/domains/creator/shading/studio-normal-lighting-history.test.tsx",
    "apps/web/src/domains/creator/shading/studio-normal-lighting-runtime.test.ts",
    "apps/web/src/domains/creator/shading/studio-normal-lighting.test.ts",
  ];
  const requireCoverage = (manifest) => {
    const execution = executionTargetsByShard(manifest);
    for (const target of targets) {
      assert.ok(read(target).length > 0, "실제 단위 회귀가 없습니다: " + target);
      assert.deepEqual(SHARD_NAMES.filter(name => targetIsCovered(target, execution[name])), ["studio-foundation"], target);
    }
  };
  requireCoverage(REQUIRED_VITEST_TARGETS);
  for (const missing of targets) {
    assert.throws(() => requireCoverage(REQUIRED_VITEST_TARGETS.filter(target => target !== missing)), { name: "AssertionError" });
  }
});

test("기존 8개 lane의 독립 실행·이름과 접근성 35분 예산은 그대로 유지한다", () => {
  for (const name of originalGates) {
    const source = job(ci, name);
    assert.equal(resolveRequiredCoreLane(name, source), source);
    assert.throws(() => resolveRequiredCoreLane(name, source.replace("  " + name + ":\n", "  " + name + ":\n    needs: typecheck\n")), /independently/u);
  }
  assert.match(job(ci, "a11y"), /^ {4}timeout-minutes: 35$/mu);
});

test("새 reusable 경계의 직렬 의존 금지·callee·실제 설치·보고서 계약 누락을 거부한다", () => {
  const source = job(ci, "assisted-ui");
  for (const wrong of [
    source.replace("    uses: ", "    needs: typecheck\n    uses: "),
    source.replace("    uses: ", "    needs: lint\n    uses: "),
    source.replace("studio-assisted-production.yml", "unknown.yml"),
    source.replace("    uses: ", "    continue-on-error: true\n    uses: "),
  ]) assert.throws(() => resolveRequiredCoreLane("assisted-ui", wrong));
  for (const wrong of [
    called.replace("  workflow_call:\n", ""),
    called.replace("contents: read", "contents: write"),
    called.replace("      NODE_OPTIONS: --max-old-space-size=6144", "      NODE_OPTIONS: --max-old-space-size=6144\n      ASSISTED_EVIDENCE_DIR: ${{ runner.temp }}/studio-assisted-production"),
    called.replace("ref: ${{ github.sha }}", "ref: ${{ github.event.pull_request.head.sha }}"),
    called.replace("pnpm install --frozen-lockfile --prefer-offline", "echo no-install"),
    called.replace("pnpm exec playwright install --with-deps chromium", "echo no-browser"),
    called.replace("--workers=1", "--workers=3"),
    called.replace("--retries=0", "--retries=1"),
    called.replace("assert.equal(ids.size, 46);", "assert.equal(ids.size, 16);"),
    called.replace("assert.equal(stable, true,", "assert.equal(stable, false,"),
    called.replace("      - name: 잠금 파일대로 의존성 준비", "      - run: pnpm harness:verify --pre-push\n      - name: 잠금 파일대로 의존성 준비"),
  ]) assert.throws(() => resolveRequiredCoreLane("assisted-ui", source, () => wrong));
});

test("16개 실제 spec을 루트 GPU 설정으로 한 워커에서 재시도 없이 실행한다", () => {
  assert.equal(expected.size, 16);
  assert.equal([...expected.values()].reduce((sum, value) => sum + value, 0), 46);
  const actual = [...browserStep.matchAll(/^ {12}e2e\/([^\s]+\.spec\.ts) \\$/gmu)].map(match => match[1]);
  assert.deepEqual(actual, [...expected.keys()]);
  for (const name of expected.keys()) assert.ok(read("e2e/" + name).length > 0, "실제 spec이 없습니다: " + name);
  assert.match(browserStep, /--config=playwright\.config\.ts --project=chromium/u);
  assert.match(browserStep, /--workers=1 --retries=0 --reporter=list,json --trace=retain-on-failure/u);
  assert.match(browserStep, /^ {8}timeout-minutes: 150$/mu);
  assert.match(browserStep, /^ {10}PLAYWRIGHT_CHANNEL: ""$/mu);
  assert.doesNotMatch(browserStep, /--grep|--shard|--max-failures|pass-with-no-tests|continue-on-error/u);
  assert.ok(called.indexOf("pnpm exec playwright install --with-deps chromium") < called.indexOf("pnpm exec playwright test"));
  assert.match(verdictStep, /if: \$\{\{ always\(\) && steps\.browser\.outcome != 'skipped' \}\}/u);
});

test("수동 실행은 browser-only 증거이며 sourceStable·실패 artifact와 읽기 권한을 보존한다", () => {
  const events = called.split("\non:\n")[1]?.split("\npermissions:\n")[0];
  assert.equal(events, "  workflow_call:\n  workflow_dispatch:\n");
  assert.match(called, /^ {10}ref: \$\{\{ github\.sha \}\}$/mu);
  assert.match(called, /^ {10}ASSISTED_EXPECTED_HEAD: \$\{\{ github\.sha \}\}$/mu);
  const source = step(called, "호출한 CI의 정확한 HEAD와 UI 입력 고정");
  assert.match(source, /^ {10}ASSISTED_EVIDENCE_DIR: \$\{\{ runner\.temp \}\}\/studio-assisted-production$/mu);
  assert.ok(source.includes("ASSISTED_EVIDENCE_DIR=${process.env.ASSISTED_EVIDENCE_DIR}"));
  assert.doesNotMatch(called, /harness:verify|typecheck-shards|PRE_PUSH_BASE|typecheck-verdict|ASSISTED_HARNESS_OUTCOME/u);
  const final = step(called, "성공·실패 보고서와 최종 소스 상태 보존");
  assert.match(final, /if: \$\{\{ always\(\) \}\}/u);
  assert.match(final, /^ {10}ASSISTED_EVIDENCE_DIR: \$\{\{ runner\.temp \}\}\/studio-assisted-production$/mu);
  assert.match(final, /head === process\.env\.ASSISTED_CHECKOUT_HEAD && status === ''/u);
  assert.match(final, /scope: 'browser-only', fullTypeProof: false/u);
  const artifact = step(called, "검사 증거 업로드");
  assert.match(artifact, /if: \$\{\{ always\(\) \}\}/u);
  assert.match(artifact, /path: \$\{\{ runner\.temp \}\}\/studio-assisted-production\//u);
  assert.match(browserStep, /--output="\$ASSISTED_EVIDENCE_DIR\/test-results"/u);
});

function passingReport() {
  return {
    errors: [], stats: { expected: 46, unexpected: 0, skipped: 0, flaky: 0 },
    suites: [...expected].map(([file, count]) => ({
      title: file, file, suites: ["1440", "375"].map(width => ({
        title: width + "px 실제 검증", file,
        specs: Array.from({ length: count / 2 }, (_, index) => ({
          id: file + ":" + width + ":" + index, file, title: "실제 사례 " + index, ok: true,
          tests: [{ projectName: "chromium", expectedStatus: "passed", status: "expected",
            results: [{ status: "passed", retry: 0, errors: [] }] }],
        })),
      })),
    })),
  };
}
function runVerdict(report) {
  const dir = mkdtempSync(join(tmpdir(), "toonstudio-assisted-verdict-"));
  try {
    writeFileSync(join(dir, "playwright.json"), JSON.stringify(report));
    const result = spawnSync(process.execPath, ["--input-type=module", "-"], {
      input: verdictBody, encoding: "utf8", timeout: 10_000,
      env: { ...process.env, ASSISTED_EVIDENCE_DIR: dir, ASSISTED_CHECKOUT_HEAD: expectedHead },
    });
    const output = result.status === 0 ? JSON.parse(readFileSync(join(dir, "ui-verdict.json"), "utf8")) : null;
    return { status: result.status, stderr: result.stderr, output };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const firstSpec = report => report.suites[0].suites[0].specs[0];

test("실제 workflow 판정은 파일별 46개와 두 화면 23개씩을 확인한다", () => {
  const result = runVerdict(passingReport());
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.output.expected, 46);
  assert.equal(result.output.passed, 46);
  assert.equal(result.output.testedHead, expectedHead);
  assert.equal(result.output.fullTypeProof, false);
  assert.deepEqual(result.output.files, Object.fromEntries(expected));
  assert.deepEqual(result.output.totalsByViewport, { "1440": 23, "375": 23 });
});

test("성공 통계만 맞춘 누락·중복·다른 화면·재시도·실패·다른 프로젝트는 거부한다", () => {
  const mutations = [
    ["누락", report => { report.suites.pop(); }],
    ["다른 파일", report => { firstSpec(report).file = "unrelated.spec.ts"; }],
    ["중복 ID", report => { report.suites[0].suites[0].specs[1].id = firstSpec(report).id; }],
    ["두 화면 누락", report => { report.suites[0].suites[1].title = "1440px 실제 검증"; }],
    ["화면 미확인", report => { report.suites[0].suites[0].title = "390px 실제 검증"; }],
    ["재시도", report => { firstSpec(report).tests[0].results[0].retry = 1; }],
    ["실행 중복", report => { firstSpec(report).tests[0].results.push({ status: "passed", retry: 1, errors: [] }); }],
    ["실패", report => { firstSpec(report).tests[0].results[0].status = "failed"; }],
    ["skip", report => { report.stats.skipped = 1; }],
    ["flaky", report => { report.stats.flaky = 1; }],
    ["worker 오류", report => { report.errors.push({ message: "실제 worker 오류" }); }],
    ["사례 오류", report => { firstSpec(report).tests[0].results[0].errors.push({ message: "픽셀 불일치" }); }],
    ["다른 프로젝트", report => { firstSpec(report).tests[0].projectName = "firefox"; }],
    ["project 중복", report => { firstSpec(report).tests.push(structuredClone(firstSpec(report).tests[0])); }],
    ["성공 통계 누락", report => { report.stats.expected = 16; }],
  ];
  for (const [name, mutate] of mutations) {
    const report = passingReport();
    mutate(report);
    const result = runVerdict(report);
    assert.notEqual(result.status, 0, name + "을 성공으로 판정했습니다.");
  }
});
