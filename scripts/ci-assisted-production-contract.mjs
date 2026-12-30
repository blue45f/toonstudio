import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const CALLEE_PATH = ".github/workflows/studio-assisted-production.yml";
const normalEvents = "github.event_name != 'workflow_dispatch' || inputs.pigment_diagnostics != true || github.ref == 'refs/heads/main'";

const EXPECTED_ASSISTED_SPECS = Object.freeze([
  "studio-ai-drawing-layer.spec.ts",
  "studio-production-workflow.spec.ts",
  "studio-perspective-hand-reference.spec.ts",
  "studio-auto-color-workflow.spec.ts",
  "studio-ai-relighting.spec.ts",
  "studio-shading-region.spec.ts",
  "studio-depth-normal-refinement.spec.ts",
  "studio-reference-loupe.spec.ts",
  "studio-color-layer-pair-output.spec.ts",
  "studio-image-layer-output.spec.ts",
  "studio-eyedropper-sampling.spec.ts",
  "production-cover-planning.spec.ts",
  "studio-openpose-reference.spec.ts",
  "studio-clean-pen-image.spec.ts",
  "studio-mapped-humanoid-import.spec.ts",
  "studio-normal-cel-shading.spec.ts",
  "studio-generated-model-to-stage.spec.ts",
]);

const GENERATED_MODEL_FIXTURES = Object.freeze([
  "apps/web/public/assets/3d/characters/thumbnails/performance/hero-academy-female-blazer-hair-front.webp",
  "apps/web/public/assets/3d/characters/thumbnails/performance/hero-academy-female-blazer-hair-back.webp",
  "apps/web/public/assets/3d/characters/thumbnails/performance/hero-academy-female-blazer-hair-profile.webp",
  "apps/web/public/assets/3d/webtoon-scenes/mint-mobile.glb",
  "apps/web/public/assets/3d/webtoon-scenes/eunha-mobile.glb",
]);

const SPLIT_ASSISTED_SPEC = "studio-ai-drawing-layer.spec.ts";
const SPLIT_ASSISTED_SELECTIONS = new Map([
  [1, { filter: "1440px AI 선화·그림자 실제 원고 입력", whole: [], splitCount: 4 }],
  [2, {
    filter: String.raw`studio-production-workflow\.spec\.ts|375px AI 선화·그림자 실제 원고 입력 lineart`,
    whole: ["studio-production-workflow.spec.ts"],
    splitCount: 2,
  }],
  [7, {
    filter: String.raw`studio-(openpose-reference|clean-pen-image)\.spec\.ts|375px AI 선화·그림자 실제 원고 입력 (shadow|미적용)`,
    whole: ["studio-openpose-reference.spec.ts", "studio-clean-pen-image.spec.ts"],
    splitCount: 2,
  }],
]);

/** 반복되는 파일은 데스크톱·모바일 선화·모바일 그림자/미적용의 고정 분할만 허용한다. */
export function readAssistedShardDispatch(shardJob) {
  const caseMatch = shardJob.match(/^ {10}SHARD_FILTER=\(\)\n {10}case "\$\{\{ matrix\.shard \}\}" in\n([\s\S]*?)\n {10}esac$/mu);
  assert.ok(caseMatch, "빈 필터와 LPT 8-샤드 case 분기가 필요합니다.");
  const caseBody = caseMatch[1];
  const shardLabels = [...caseBody.matchAll(/^ {12}([^\s][^\n]*)\)$/gmu)].map(match => match[1]);
  assert.deepEqual(shardLabels, ["1", "2", "3", "4", "5", "6", "7", "8", "*"], "정확히 8개 shard와 실패 분기만 허용합니다.");
  const seenSpecs = new Set();
  const entries = [];
  for (const shard of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const envelope = new RegExp(`^ {12}${shard}\\)\\n([\\s\\S]*?)^ {14};;$`, "gmu");
    const branches = [...caseBody.matchAll(envelope)];
    assert.equal(branches.length, 1, `샤드 ${shard}는 정확히 한 번 선언해야 합니다.`);
    const body = branches[0][1].match(/^ {14}SHARD_SPECS=\(\n((?: {16}e2e\/[a-z0-9-]+\.spec\.ts\n)+) {14}\)\n(?: {14}SHARD_FILTER=\(--grep '([^'\n]+)'\)\n)?$/u);
    assert.ok(body, `샤드 ${shard}: spec 또는 단일 필터 선언이 아닙니다.`);
    const specs = [...body[1].matchAll(/^ {16}e2e\/(.+)$/gmu)].map(match => match[1]);
    assert.equal(new Set(specs).size, specs.length, `샤드 ${shard} 내부에 중복 spec이 있습니다.`);
    const expectedSplit = SPLIT_ASSISTED_SELECTIONS.get(shard);
    const filter = body[2];
    assert.equal(filter, expectedSplit?.filter, `샤드 ${shard}에 검증하지 않은 grep 필터가 있습니다.`);
    const whole = specs.filter(spec => spec !== SPLIT_ASSISTED_SPEC);
    assert.equal(specs.includes(SPLIT_ASSISTED_SPEC), expectedSplit !== undefined, `샤드 ${shard} AI 원고 분할이 누락 또는 중복됐습니다.`);
    if (expectedSplit) assert.deepEqual(whole, expectedSplit.whole, `샤드 ${shard}에서 필터가 다른 필수 spec을 제외할 수 있습니다.`);
    for (const spec of whole) {
      assert.ok(!seenSpecs.has(spec), `샤드 간 중복 spec: ${spec}`);
      seenSpecs.add(spec);
    }
    entries.push({ shard, specs, filter, splitCount: expectedSplit?.splitCount ?? 0 });
  }
  assert.match(caseBody, /\*\)\n[\s\S]*?\bexit 1\b[\s\S]*?;;/u, "알 수 없는 shard 번호는 fail-closed로 중단해야 합니다.");
  assert.deepEqual([...seenSpecs, SPLIT_ASSISTED_SPEC].sort(), [...EXPECTED_ASSISTED_SPECS].sort(), "17개 필수 UI spec을 모두 LPT 8-샤드로 분배해야 합니다.");
  const otherSettings = shardJob.replace(caseMatch[0], "");
  assert.doesNotMatch(otherSettings, /--grep|--shard|--max-failures|--pass-with-no-tests|SHARD_(?:SPECS|FILTER)=/u, "다른 검사 선택 설정은 허용하지 않습니다.");
  return entries;
}

function extractWorkflowJob(jobsBlock, name) {
  const block = jobsBlock.split(new RegExp(`^ {2}${name}:\\n`, "mu"))[1]?.split(/\n {2}[a-z][a-z0-9-]*:\n/u)[0];
  assert.ok(block, `재사용 UI 검증 job이 없습니다: ${name}`);
  return `  ${name}:\n${block}`;
}

/** 기존 lane과 새 browser lane 모두 독립 병렬로 시작하고, core가 전체 타입·UI 성공을 함께 요구한다. */
export function resolveRequiredCoreLane(name, block, readWorkflow = () => readFileSync(new URL("../" + CALLEE_PATH, import.meta.url), "utf8")) {
  if (name === "typecheck") {
    assert.doesNotMatch(block, /^ {4}needs:/m, "typecheck must start independently in parallel with typecheck-coverage");
    return block;
  }
  if (name !== "assisted-ui") {
    assert.doesNotMatch(block, /^ {4}needs:/m, `${name} must start independently`);
    return block;
  }
  assert.doesNotMatch(block, /^ {4}needs:/mu, "새 UI lane은 typecheck를 직렬 대기하지 않고 병렬로 시작해야 합니다.");
  assert.match(block, /^ {4}uses: \.\/\.github\/workflows\/studio-assisted-production\.yml$/mu);
  assert.ok(block.includes("    if: " + normalEvents + "\n"), "일반 PR·main·merge_group의 필수 UI를 생략할 수 없습니다.");
  assert.doesNotMatch(block, /continue-on-error|secrets:|^ {4}(?:steps|strategy):/mu);
  const source = readWorkflow(CALLEE_PATH);
  const events = source.split("\non:\n")[1]?.split("\npermissions:\n")[0];
  assert.equal(events, "  workflow_call:\n  workflow_dispatch:\n", "필수 caller와 수동 UI 실행만 허용합니다.");
  const permissions = source.split("\npermissions:\n")[1]?.split("\nconcurrency:\n")[0];
  assert.equal(permissions, "  contents: read\n", "브라우저 검증에 쓰기 권한을 추가할 수 없습니다.");
  const jobs = source.split("\njobs:\n")[1];
  assert.ok(jobs, "재사용 workflow의 실제 job이 없습니다.");
  assert.deepEqual(
    [...jobs.matchAll(/^ {2}([a-z][a-z0-9-]*):/gmu)].map((match) => match[1]),
    ["shard", "verify"],
    "8-샤드 분산 job(shard)과 집계 검증 job(verify) 두 개만 실행합니다.",
  );

  const shardJob = extractWorkflowJob(jobs, "shard");
  assert.match(shardJob, /^ {4}runs-on: ubuntu-24\.04$/mu);
  assert.match(shardJob, /^ {4}timeout-minutes: 45$/mu);
  assert.match(shardJob, /^ {6}fail-fast: false$/mu);
  assert.match(shardJob, /^ {8}shard: \[1, 2, 3, 4, 5, 6, 7, 8\]$/mu);
  assert.match(shardJob, /^ {6}NODE_OPTIONS: --max-old-space-size=4096$/mu);
  const shardSettings = shardJob.split(/^ {4}steps:/mu)[0];
  assert.doesNotMatch(shardSettings, /\$\{\{[^}]*\b(?:runner|env|steps|job)\b/u, "runner 등 실행 문맥은 job 환경이 아닌 step에서 사용해야 합니다.");
  assert.match(shardJob, /^ {10}ref: \$\{\{ github\.sha \}\}$/mu, "caller와 같은 합성 SHA를 검사해야 합니다.");
  assert.doesNotMatch(shardJob, /github\.event\.pull_request\.head\.sha\s*\|\|/u);
  assert.match(shardJob, /assert\.ok\(Number\.isInteger\(shard\) && shard >= 1 && shard <= 8,/u);
  assert.match(shardJob, /pnpm install --frozen-lockfile --prefer-offline/u);
  assert.match(shardJob, /steps\.playwright-cache\.outputs\.cache-hit/u);
  assert.match(shardJob, /pnpm exec playwright install-deps chromium/u);
  assert.match(shardJob, /pnpm exec playwright install --with-deps chromium/u);
  assert.match(shardJob, /^ {8}timeout-minutes: 35$/mu);
  readAssistedShardDispatch(shardJob);
  const hashedSpecs = [...shardJob.matchAll(/^ {12}'e2e\/([^'\n]+)',?$/gmu)].map(match => match[1]);
  assert.deepEqual(hashedSpecs.sort(), [...EXPECTED_ASSISTED_SPECS].sort(), "모든 실제 spec은 정확한 입력 해시에 한 번 포함해야 합니다.");
  for (const fixture of GENERATED_MODEL_FIXTURES) {
    assert.ok(shardJob.includes(`            /${fixture}\n`), "희소 체크아웃에 모델 검증 자료가 없습니다: " + fixture);
    assert.ok(shardJob.includes(`            '${fixture}',\n`), "모델 검증 자료의 입력 해시 누락: " + fixture);
  }
  assert.match(shardJob, /pnpm exec playwright test --config=playwright\.config\.ts --project=chromium/u);
  assert.match(shardJob, /"\$\{SHARD_SPECS\[@\]\}" "\$\{SHARD_FILTER\[@\]\}" \\\n {12}--workers=1 --retries=0 --reporter=list,json --trace=retain-on-failure/u);
  assert.doesNotMatch(shardJob, /--shard=\$\{\{ matrix\.shard \}\}\/8/u);
  assert.match(shardJob, /assert\.equal\(stable, true,/u);

  const verifyJob = extractWorkflowJob(jobs, "verify");
  assert.match(verifyJob, /^ {4}needs: \[shard\]$/mu);
  assert.match(verifyJob, /^ {4}if: \$\{\{ !cancelled\(\) \}\}$/mu);
  assert.match(verifyJob, /^ {4}runs-on: ubuntu-24\.04$/mu);
  const verifySettings = verifyJob.split(/^ {4}steps:/mu)[0];
  assert.doesNotMatch(verifySettings, /\$\{\{[^}]*\b(?:runner|env|steps|job)\b/u, "runner 등 실행 문맥은 job 환경이 아닌 step에서 사용해야 합니다.");
  assert.match(verifyJob, /uses: actions\/download-artifact@/u);
  assert.match(verifyJob, /for \(const shard of \[1, 2, 3, 4, 5, 6, 7, 8\]\)/u);
  assert.match(verifyJob, /assert\.equal\(expectedTotal, 52\)/u);
  assert.match(verifyJob, /assert\.equal\(ids\.size, 52\)/u);
  assert.match(verifyJob, /assert\.deepEqual\(totalsByViewport, \{ '1440': 26, '375': 26 \}\)/u);
  assert.match(verifyJob, /shards: 8,/u);
  assert.match(verifyJob, /assert\.equal\(process\.env\.ASSISTED_SHARD_RESULT, 'success'/u);

  assert.doesNotMatch(jobs, /continue-on-error|\|\| true|harness:verify|pnpm (?:run )?typecheck|typecheck-shards|--pass-with-no-tests/u);
  assert.doesNotMatch(jobs, /^\s*(?:run:\s*)?(?:gh\s+(?:pr|api)|pnpm\s+(?:run\s+)?deploy\b|wrangler\s+(?:deploy|publish))/mu);
  return jobs;
}
