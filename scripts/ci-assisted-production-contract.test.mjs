import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { readAssistedShardDispatch, resolveRequiredCoreLane } from "./ci-assisted-production-contract.mjs";
import { assertCoreResults, REQUIRED_CORE_GATES } from "./ci-core-gate.mjs";
import { executionTargetsByShard, REQUIRED_VITEST_TARGETS, SHARD_NAMES, targetIsCovered } from "./ci-core-regression-shards-impl.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");
const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const ci = read(".github/workflows/ci.yml");
const called = read(".github/workflows/studio-assisted-production.yml");
const expected = new Map([["studio-ai-drawing-layer.spec.ts",8],["studio-auto-color-workflow.spec.ts",2],["studio-shading-region.spec.ts",2],["studio-perspective-hand-reference.spec.ts",4],["studio-depth-normal-refinement.spec.ts",2],["studio-ai-relighting.spec.ts",4],["studio-production-workflow.spec.ts",6],["studio-reference-loupe.spec.ts",2],["studio-color-layer-pair-output.spec.ts",2],["studio-image-layer-output.spec.ts",2],["studio-eyedropper-sampling.spec.ts",2],["production-cover-planning.spec.ts",2],["studio-openpose-reference.spec.ts",2],["studio-clean-pen-image.spec.ts",2],["studio-mapped-humanoid-import.spec.ts",2],["studio-normal-cel-shading.spec.ts",2],["studio-generated-model-to-stage.spec.ts",6]]);
const expectedHead = "a".repeat(40);
const testRunId = "999000111";
const testRunAttempt = "1";
const originalGates = ["lint", "typecheck", "typecheck-coverage", "static", "serial", "a11y", "build", "database", "vello"];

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
const browserStep = step(called, "실제 데스크톱·터치 제작 UI 52사례");
const verdictStep = step(called, "정확한 52사례·재시도·누락·실패 검사");
const verdictBody = verdictStep.match(/node --input-type=module <<'NODE'\n([\s\S]*?)\n {10}NODE/u)?.[1]?.replace(/^ {10}/gmu, "");
assert.ok(verdictBody, "실제 workflow의 JSON 판정 본문을 읽어야 합니다.");

test("증거 경로는 job 구문 분석 후 실행기의 임시 폴더에서 초기화한다", () => {
  for (const jobName of ["shard", "verify"]) {
    const jobSetup = job(called, jobName).split("\n    steps:\n")[0];
    assert.doesNotMatch(jobSetup, /\$\{\{[^}]*\b(?:runner|env|steps|job)\b/u, `${jobName}: job env에서는 runner context를 사용할 수 없습니다.`);
  }
  const shardBlock = job(called, "shard");
  const setup = step(shardBlock, "검사 증거 임시 경로 준비");
  assert.ok(shardBlock.indexOf(setup) < shardBlock.indexOf("      - uses: actions/checkout@"));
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
    const expectedDir = join(runnerTemp, "studio-assisted-production");
    assert.equal(statSync(expectedDir).isDirectory(), true);
    const saved = readFileSync(githubEnv, "utf8");
    assert.equal(saved, "EXISTING_VALUE=preserved\nASSISTED_EVIDENCE_DIR=" + expectedDir + "\n");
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

test("새 reusable 경계의 직렬 의존 금지·8-샤드 분산·집계 계약 누락을 거부한다", () => {
  const source = job(ci, "assisted-ui");
  for (const wrong of [
    source.replace("    uses: ", "    needs: typecheck\n    uses: "),
    source.replace("    uses: ", "    needs: lint\n    uses: "),
    source.replace("studio-assisted-production.yml", "unknown.yml"),
    source.replace("    uses: ", "    continue-on-error: true\n    uses: "),
  ]) assert.throws(() => resolveRequiredCoreLane("assisted-ui", wrong));
  const originalLines = called.split("\n");
  for (const wrong of [
    called.replace("  workflow_call:\n", ""),
    called.replace("contents: read", "contents: write"),
    called.replace("      NODE_OPTIONS: --max-old-space-size=4096", "      NODE_OPTIONS: --max-old-space-size=4096\n      ASSISTED_EVIDENCE_DIR: ${{ runner.temp }}/studio-assisted-production"),
    called.replace("      NODE_OPTIONS: --max-old-space-size=4096\n", ""),
    called.replace("timeout-minutes: 45", "timeout-minutes: 70"),
    called.replace("timeout-minutes: 35", "timeout-minutes: 55"),
    called.replace("shard: [1, 2, 3, 4, 5, 6, 7, 8]", "shard: [1, 2, 3, 4, 5, 6]"),
    called.replace("shard: [1, 2, 3, 4, 5, 6, 7, 8]", "shard: [1, 2, 3]"),
    called.replace("shard <= 8", "shard <= 4"),
    called.replace("--workers=1 --retries=0", "--workers=3 --retries=0"),
    called.replace("--workers=1 --retries=0", "--workers=1 --retries=1"),
    called.replace(' "${SHARD_FILTER[@]}"', ""),
    called.replace("          esac\n", "          esac\n          SHARD_FILTER=()\n"),
    called.replace("            *)\n", "            10)\n              exit 0\n              ;;\n            *)\n"),
    called.replace("375px AI 선화·그림자 실제 원고 입력 lineart", "375px AI 선화·그림자 실제 원고 입력"),
    called.replace("(shadow|미적용)", "(lineart|미적용)"),
    called.replace(/ {14}SHARD_FILTER=\(--grep '1440px[^']+'\)\n/u, ""),
    called.replace("                e2e/studio-production-workflow.spec.ts\n", "                e2e/studio-eyedropper-sampling.spec.ts\n")
      .replace("                e2e/studio-eyedropper-sampling.spec.ts\n                e2e/production-cover-planning.spec.ts",
        "                e2e/studio-production-workflow.spec.ts\n                e2e/production-cover-planning.spec.ts"),
    called.replace("                e2e/studio-generated-model-to-stage.spec.ts\n", ""),
    called.replace("            'e2e/studio-generated-model-to-stage.spec.ts',\n", ""),
    called.replace("            /apps/web/public/assets/3d/characters/thumbnails/performance/hero-academy-female-blazer-hair-front.webp\n", ""),
    called.replace("            'apps/web/public/assets/3d/characters/thumbnails/performance/hero-academy-female-blazer-hair-front.webp',\n", ""),
    called.replace("            /apps/web/public/assets/3d/characters/thumbnails/performance/hero-academy-female-blazer-hair-back.webp\n", ""),
    called.replace("            'apps/web/public/assets/3d/characters/thumbnails/performance/hero-academy-female-blazer-hair-back.webp',\n", ""),
    called.replace("            /apps/web/public/assets/3d/characters/thumbnails/performance/hero-academy-female-blazer-hair-profile.webp\n", ""),
    called.replace("            'apps/web/public/assets/3d/characters/thumbnails/performance/hero-academy-female-blazer-hair-profile.webp',\n", ""),
    called.replace("            /apps/web/public/assets/3d/webtoon-scenes/mint-mobile.glb\n", ""),
    called.replace("            'apps/web/public/assets/3d/webtoon-scenes/mint-mobile.glb',\n", ""),
    called.replace("            /apps/web/public/assets/3d/webtoon-scenes/eunha-mobile.glb\n", ""),
    called.replace("            'apps/web/public/assets/3d/webtoon-scenes/eunha-mobile.glb',\n", ""),
    called.replace("                e2e/studio-ai-drawing-layer.spec.ts\n",
      "                e2e/studio-ai-drawing-layer.spec.ts\n                e2e/studio-ai-drawing-layer.spec.ts\n"),
    called.replace("e2e/studio-normal-cel-shading.spec.ts\n", "e2e/studio-normal-cel-shading.spec.ts\n                e2e/studio-ai-drawing-layer.spec.ts\n"),
    called.replace("e2e/studio-clean-pen-image.spec.ts\n", ""),
    called.replace("e2e/studio-clean-pen-image.spec.ts\n", "e2e/studio-ai-drawing-layer.spec.ts\n"),
    called.replace("ref: ${{ github.sha }}", "ref: ${{ github.event.pull_request.head.sha }}"),
    called.replace("pnpm install --frozen-lockfile --prefer-offline", "echo no-install"),
    called.replace("pnpm exec playwright install --with-deps chromium", "echo no-browser"),
    called.replace("pnpm exec playwright install-deps chromium", "echo no-deps"),
    called.replace("needs: [shard]", ""),
    called.replace("for (const shard of [1, 2, 3, 4, 5, 6, 7, 8])", "for (const shard of [1, 2, 3, 4])"),
    called.replace("assert.equal(ids.size, 52);", "assert.equal(ids.size, 16);"),
    called.replace("assert.equal(expectedTotal, 52);", "assert.equal(expectedTotal, 16);"),
    called.replace("assert.deepEqual(totalsByViewport, { '1440': 26, '375': 26 });", "assert.deepEqual(totalsByViewport, { '1440': 23, '375': 29 });"),
    called.replace("shards: 8,", "shards: 6,"),
    called.replace("assert.equal(stable, true,", "assert.equal(stable, false,"),
    called.replace("      - name: 잠금 파일대로 의존성 준비", "      - run: pnpm harness:verify --pre-push\n      - name: 잠금 파일대로 의존성 준비"),
  ]) {
    assert.notEqual(wrong, called, "부정 사례가 실제 워크플로를 변경해야 합니다.");
    const wrongLines = wrong.split("\n");
    const originalLine = originalLines.find((line, index) => line !== wrongLines[index]);
    assert.throws(() => resolveRequiredCoreLane("assisted-ui", source, () => wrong), originalLine);
  }
});

test("17개 실제 spec을 8-샤드 LPT 분산·러너당 단일 worker·4GB 힙·무재시도로 실행한다", () => {
  assert.equal(expected.size, 17);
  assert.equal([...expected.values()].reduce((sum, value) => sum + value, 0), 52);
  const dispatch = readAssistedShardDispatch(browserStep);
  const splitSpec = "studio-ai-drawing-layer.spec.ts";
  const plannedCases = dispatch.map(({ specs, splitCount }) =>
    specs.reduce((sum, file) => sum + (file === splitSpec ? splitCount : expected.get(file)), 0));
  assert.deepEqual(plannedCases, [4, 8, 6, 8, 6, 6, 6, 8]);
  assert.equal(plannedCases.reduce((sum, count) => sum + count, 0), 52);
  assert.equal(dispatch.reduce((sum, { splitCount }) => sum + splitCount, 0), expected.get(splitSpec));
  assert.deepEqual([...new Set(dispatch.flatMap(({ specs }) => specs))].sort(), [...expected.keys()].sort());
  for (const name of expected.keys()) assert.ok(read("e2e/" + name).length > 0, "실제 spec이 없습니다: " + name);
  assert.match(browserStep, /--config=playwright\.config\.ts --project=chromium/u);
  assert.match(browserStep, /"\$\{SHARD_SPECS\[@\]\}" "\$\{SHARD_FILTER\[@\]\}" \\\n {12}--workers=1 --retries=0 --reporter=list,json --trace=retain-on-failure/u);
  assert.doesNotMatch(browserStep, /--shard=/u);
  assert.match(browserStep, /^ {8}timeout-minutes: 35$/mu);
  assert.match(browserStep, /^ {10}PLAYWRIGHT_CHANNEL: ""$/mu);
  assert.doesNotMatch(browserStep, /--max-failures|pass-with-no-tests|continue-on-error/u);
  assert.ok(called.indexOf("pnpm exec playwright install-deps chromium") < called.indexOf("pnpm exec playwright test"));
  assert.ok(called.indexOf("pnpm exec playwright install --with-deps chromium") < called.indexOf("pnpm exec playwright test"));
  assert.match(verdictStep, /ASSISTED_SHARD_RESULT: \$\{\{ needs\.shard\.result \}\}/u);
});

test("모델 배치 spec의 세 사례를 데스크톱과 터치에서 정확히 한 번 실행한다", () => {
  const name = "studio-generated-model-to-stage.spec.ts";
  const spec = read("e2e/" + name);
  assert.match(spec, /for \(const \[width, height\] of \[\[1440, 900\], \[375, 812\]\]/u);
  assert.equal([...spec.matchAll(/^ {4}test\("/gmu)].length, 3);
  assert.deepEqual(readAssistedShardDispatch(browserStep).filter(item => item.specs.includes(name)).map(item => item.shard), [8]);
  assert.equal(expected.get(name), 6);
});

test("수동 실행은 browser-only 증거이며 sourceStable·샤드 증거 업로드·읽기 권한을 보존한다", () => {
  const events = called.split("\non:\n")[1]?.split("\npermissions:\n")[0];
  assert.equal(events, "  workflow_call:\n  workflow_dispatch:\n");
  const shardBlock = job(called, "shard");
  assert.match(shardBlock, /^ {10}ref: \$\{\{ github\.sha \}\}$/mu);
  assert.match(shardBlock, /^ {10}ASSISTED_EXPECTED_HEAD: \$\{\{ github\.sha \}\}$/mu);
  const source = step(shardBlock, "호출한 CI의 정확한 HEAD와 UI 입력 고정");
  assert.match(source, /^ {10}ASSISTED_EVIDENCE_DIR: \$\{\{ runner\.temp \}\}\/studio-assisted-production$/mu);
  assert.ok(source.includes("ASSISTED_EVIDENCE_DIR=${process.env.ASSISTED_EVIDENCE_DIR}"));
  assert.doesNotMatch(called, /harness:verify|typecheck-shards|PRE_PUSH_BASE|typecheck-verdict|ASSISTED_HARNESS_OUTCOME/u);
  const final = step(shardBlock, "성공·실패 보고서와 최종 소스 상태 보존");
  assert.match(final, /if: \$\{\{ always\(\) \}\}/u);
  assert.match(final, /^ {10}ASSISTED_EVIDENCE_DIR: \$\{\{ runner\.temp \}\}\/studio-assisted-production$/mu);
  assert.match(final, /head === process\.env\.ASSISTED_CHECKOUT_HEAD && status === ''/u);
  assert.match(final, /scope: 'browser-only', fullTypeProof: false/u);
  const shardArtifact = step(shardBlock, "샤드 검사 증거 업로드");
  assert.match(shardArtifact, /if: \$\{\{ always\(\) \}\}/u);
  assert.match(shardArtifact, /path: \$\{\{ runner\.temp \}\}\/studio-assisted-production\//u);
  assert.match(browserStep, /--output="\$ASSISTED_EVIDENCE_DIR\/test-results"/u);
  const verifyBlock = job(called, "verify");
  const verdictArtifact = step(verifyBlock, "검사 증거 업로드");
  assert.match(verdictArtifact, /if: \$\{\{ always\(\) \}\}/u);
  assert.match(verdictArtifact, /ui-verdict\.json/u);
});

function passingShards() {
  const flatSpecs = [];
  for (const [file, count] of expected) {
    for (const width of ["1440", "375"]) {
      for (let index = 0; index < count / 2; index += 1) {
        flatSpecs.push({
          file,
          width,
          spec: {
            id: `${file}:${width}:${index}`,
            file,
            title: `실제 사례 ${index}`,
            ok: true,
            tests: [{
              projectName: "chromium",
              expectedStatus: "passed",
              status: "expected",
              results: [{ status: "passed", retry: 0, errors: [] }],
            }],
          },
        });
      }
    }
  }
  const buckets = [1, 2, 3, 4, 5, 6, 7, 8].map((shard) => ({ shard, items: [] }));
  flatSpecs.forEach((item, index) => buckets[index % 8].items.push(item));
  return buckets.map(({ shard, items }) => {
    const byFileViewport = new Map();
    for (const item of items) {
      const key = `${item.file}::${item.width}`;
      if (!byFileViewport.has(key)) byFileViewport.set(key, []);
      byFileViewport.get(key).push(item.spec);
    }
    const suites = [...byFileViewport.entries()].map(([key, specs]) => {
      const [file, width] = key.split("::");
      return { title: `${width}px 실제 검증`, file, specs };
    });
    return {
      shard,
      checkout: {
        head: expectedHead,
        expectedHead,
        shard,
        scope: "browser-only",
        fullTypeProof: false,
        runId: testRunId,
        runAttempt: testRunAttempt,
        sha256: { "playwright.config.ts": "deadbeef" },
      },
      finalState: {
        head: expectedHead,
        expectedHead,
        shard,
        scope: "browser-only",
        fullTypeProof: false,
        sourceStable: true,
        trackedChanges: "",
        browser: "success",
      },
      report: {
        errors: [],
        stats: { expected: items.length, unexpected: 0, skipped: 0, flaky: 0 },
        suites: [{ title: `shard-${shard}`, suites }],
      },
    };
  });
}

function runVerdict(shards, shardResult = "success", runAttemptOverride = testRunAttempt) {
  const dir = mkdtempSync(join(tmpdir(), "toonstudio-assisted-verdict-"));
  const shardsDir = join(dir, "shards");
  mkdirSync(shardsDir, { recursive: true });
  try {
    for (const entry of shards) {
      const attempt = entry.checkout?.runAttempt ?? testRunAttempt;
      const shardDir = join(shardsDir, `studio-assisted-production-shard-${entry.shard}-${testRunId}-${attempt}`);
      mkdirSync(shardDir, { recursive: true });
      writeFileSync(join(shardDir, "checkout.json"), JSON.stringify(entry.checkout));
      writeFileSync(join(shardDir, "final-state.json"), JSON.stringify(entry.finalState));
      writeFileSync(join(shardDir, "playwright.json"), JSON.stringify(entry.report));
    }
    const result = spawnSync(process.execPath, ["--input-type=module", "-"], {
      input: verdictBody, encoding: "utf8", timeout: 10_000,
      env: {
        ...process.env,
        ASSISTED_EVIDENCE_DIR: dir,
        ASSISTED_CHECKOUT_HEAD: expectedHead,
        ASSISTED_RUN_ID: testRunId,
        ASSISTED_RUN_ATTEMPT: runAttemptOverride,
        ASSISTED_SHARD_RESULT: shardResult,
      },
    });
    const output = result.status === 0 ? JSON.parse(readFileSync(join(dir, "ui-verdict.json"), "utf8")) : null;
    return { status: result.status, stderr: result.stderr, output };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const firstSpec = (shards) => shards[0].report.suites[0].suites[0].specs[0];

test("실제 workflow 판정은 8개 샤드 전체 52개·두 화면 26개씩을 집계 확인한다", () => {
  const result = runVerdict(passingShards());
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.output.shards, 8);
  assert.equal(result.output.expected, 52);
  assert.equal(result.output.passed, 52);
  assert.equal(result.output.testedHead, expectedHead);
  assert.equal(result.output.fullTypeProof, false);
  assert.deepEqual(result.output.files, Object.fromEntries(expected));
  assert.deepEqual(result.output.totalsByViewport, { "1440": 26, "375": 26 });
});

test("샤드 누락·브라우저 실패·소스 불일치·중복 ID·재시도·오류는 모두 거부한다", () => {
  const mutations = [
    ["샤드 누락", (shards) => { shards.pop(); }],
    ["다른 파일", (shards) => { firstSpec(shards).file = "unrelated.spec.ts"; }],
    ["샤드 간 중복 ID", (shards) => { shards[1].report.suites[0].suites[0].specs[0].id = firstSpec(shards).id; }],
    ["두 화면 누락", (shards) => { shards.flatMap((sh) => sh.report.suites[0].suites).find((s) => s.title.startsWith("375")).title = "1440px 실제 검증"; }],
    ["화면 미확인", (shards) => { shards[0].report.suites[0].suites[0].title = "390px 실제 검증"; }],
    ["재시도", (shards) => { firstSpec(shards).tests[0].results[0].retry = 1; }],
    ["실행 중복", (shards) => { firstSpec(shards).tests[0].results.push({ status: "passed", retry: 1, errors: [] }); }],
    ["실패", (shards) => { firstSpec(shards).tests[0].results[0].status = "failed"; }],
    ["skip", (shards) => { shards[0].report.stats.skipped = 1; }],
    ["flaky", (shards) => { shards[0].report.stats.flaky = 1; }],
    ["worker 오류", (shards) => { shards[0].report.errors.push({ message: "실제 worker 오류" }); }],
    ["사례 오류", (shards) => { firstSpec(shards).tests[0].results[0].errors.push({ message: "픽셀 불일치" }); }],
    ["다른 프로젝트", (shards) => { firstSpec(shards).tests[0].projectName = "firefox"; }],
    ["project 중복", (shards) => { firstSpec(shards).tests.push(structuredClone(firstSpec(shards).tests[0])); }],
    ["성공 통계 누락", (shards) => { shards[0].report.stats.expected -= 1; }],
    ["입력 sha256 불일치", (shards) => { shards[1].checkout.sha256["playwright.config.ts"] = "changed"; }],
    ["체크아웃 HEAD 불일치", (shards) => { shards[2].checkout.head = "b".repeat(40); }],
    ["소스 안정성 깨짐", (shards) => { shards[3].finalState.sourceStable = false; }],
    ["브라우저 단계 실패", (shards) => { shards[3].finalState.browser = "failure"; }],
    ["5번 샤드 소스 안정성 깨짐", (shards) => { shards[4].finalState.sourceStable = false; }],
    ["6번 샤드 브라우저 단계 실패", (shards) => { shards[5].finalState.browser = "failure"; }],
    ["7번 샤드 소스 안정성 깨짐", (shards) => { shards[6].finalState.sourceStable = false; }],
    ["8번 샤드 브라우저 단계 실패", (shards) => { shards[7].finalState.browser = "failure"; }],
  ];
  for (const [name, mutate] of mutations) {
    const shards = passingShards();
    mutate(shards);
    const result = runVerdict(shards);
    assert.notEqual(result.status, 0, name + "을 성공으로 판정했습니다.");
  }
  const aborted = runVerdict(passingShards(), "failure");
  assert.notEqual(aborted.status, 0, "needs.shard.result=failure를 성공으로 판정했습니다.");
});

test("재실행(--failed) 시 이전 시도에 통과한 샤드 아티팩트와 최신 재실행 샤드를 함께 집계한다", () => {
  const mixedAttemptShards = passingShards();
  const staleFailedShard = structuredClone(mixedAttemptShards[3]);
  staleFailedShard.checkout.runAttempt = "1";
  staleFailedShard.finalState.browser = "failure";
  mixedAttemptShards[3].checkout.runAttempt = "2";
  const result = runVerdict([staleFailedShard, ...mixedAttemptShards], "success", "2");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.output.shards, 8);
  assert.equal(result.output.passed, 52);
});

test("현재 실행 시도보다 큰 attempt 번호의 아티팩트는 허용하지 않는다", () => {
  const futureAttemptShards = passingShards();
  futureAttemptShards[0].checkout.runAttempt = "3";
  const result = runVerdict(futureAttemptShards, "success", "2");
  assert.notEqual(result.status, 0, "미래 attempt 번호를 허용했습니다.");
});
