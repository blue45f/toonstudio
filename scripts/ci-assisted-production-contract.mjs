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
]);

const DRAWING_LAYER_SPEC = "studio-ai-drawing-layer.spec.ts";
const DRAWING_LAYER_SHARD_FILTERS = Object.freeze({
  1: "SHARD_FILTER=(--grep '1440px AI 선화·그림자 실제 원고 입력')",
  2: "SHARD_FILTER=(--grep 'studio-production-workflow\\.spec\\.ts|375px AI 선화·그림자 실제 원고 입력 lineart')",
  7: "SHARD_FILTER=(--grep 'studio-(openpose-reference|clean-pen-image)\\.spec\\.ts|375px AI 선화·그림자 실제 원고 입력 (shadow|미적용)')",
});

function assertLptShardSpecDispatch(shardJob) {
  const caseMatch = shardJob.match(/case "\$\{\{ matrix\.shard \}\}" in\n([\s\S]*?)\n {10}esac/u);
  assert.ok(caseMatch, "LPT 8-샤드 case 분기가 필요합니다.");
  const caseBody = caseMatch[1];
  const seenSpecs = [];
  const drawingShards = [];
  for (const shard of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const branch = caseBody.match(new RegExp(`^ {12}${shard}\\)\\n([\\s\\S]*?)^ {14};;`, "mu"));
    assert.ok(branch, `샤드 ${shard} LPT spec 목록이 누락되었습니다.`);
    const specs = [...branch[1].matchAll(/e2e\/([a-z0-9-]+\.spec\.ts)/gu)].map((match) => match[1]);
    assert.ok(specs.length >= 1, `샤드 ${shard}에는 최소 1개 spec이 있어야 합니다.`);
    if (specs.includes(DRAWING_LAYER_SPEC)) {
      drawingShards.push(shard);
      const filter = DRAWING_LAYER_SHARD_FILTERS[shard];
      assert.ok(filter, `샤드 ${shard}에는 AI 선화 spec을 둘 수 없습니다.`);
      assert.ok(branch[1].includes(filter), `샤드 ${shard}는 AI 선화 사례를 grep으로 나눠야 합니다.`);
    } else {
      assert.doesNotMatch(branch[1], /SHARD_FILTER=\(--grep/u, `샤드 ${shard}는 다른 spec을 grep으로 빼면 안 됩니다.`);
    }
    seenSpecs.push(...specs);
  }
  assert.match(caseBody, /\*\)\n[\s\S]*?\bexit 1\b[\s\S]*?;;/u, "알 수 없는 shard 번호는 fail-closed로 중단해야 합니다.");
  assert.deepEqual(drawingShards, [1, 2, 7], "AI 선화 8사례는 샤드 1·2·7로 나눠야 합니다.");
  const otherSpecs = seenSpecs.filter((name) => name !== DRAWING_LAYER_SPEC);
  assert.equal(new Set(otherSpecs).size, otherSpecs.length, "LPT 샤드 간 중복 spec이 있습니다.");
  assert.deepEqual([...new Set(seenSpecs)].sort(), [...EXPECTED_ASSISTED_SPECS].sort(), "16개 필수 UI spec을 모두 LPT 8-샤드로 분배해야 합니다.");
}

function extractWorkflowJob(jobsBlock, name) {
  const block = jobsBlock.split(new RegExp(`^ {2}${name}:\\n`, "mu"))[1]?.split(/\n {2}[a-z][a-z0-9-]*:\n/u)[0];
  assert.ok(block, `재사용 UI 검증 job이 없습니다: ${name}`);
  return `  ${name}:\n${block}`;
}

/** 기존 lane과 새 browser lane 모두 독립 병렬로 시작하고, core가 전체 타입·UI 성공을 함께 요구한다. */
export function resolveRequiredCoreLane(name, block, readWorkflow = () => readFileSync(new URL("../" + CALLEE_PATH, import.meta.url), "utf8")) {
  if (name === "typecheck") {
    const needsLines = [...block.matchAll(/^ {4}needs: (.+)$/gmu)].map((match) => match[1].trim());
    assert.deepEqual(
      needsLines,
      ["[typecheck-web-shard, typecheck-coverage]"],
      "typecheck must start independently via parallel typecheck-web-shard and typecheck-coverage",
    );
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
  assertLptShardSpecDispatch(shardJob);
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
  assert.match(verifyJob, /assert\.equal\(expectedTotal, 46\)/u);
  assert.match(verifyJob, /assert\.equal\(ids\.size, 46\)/u);
  assert.match(verifyJob, /assert\.deepEqual\(totalsByViewport, \{ '1440': 23, '375': 23 \}\)/u);
  assert.match(verifyJob, /shards: 8,/u);
  assert.match(verifyJob, /assert\.equal\(process\.env\.ASSISTED_SHARD_RESULT, 'success'/u);

  assert.doesNotMatch(jobs, /continue-on-error|\|\| true|harness:verify|pnpm (?:run )?typecheck|typecheck-shards|--pass-with-no-tests/u);
  assert.doesNotMatch(jobs, /^\s*(?:run:\s*)?(?:gh\s+(?:pr|api)|pnpm\s+(?:run\s+)?deploy\b|wrangler\s+(?:deploy|publish))/mu);
  return jobs;
}
