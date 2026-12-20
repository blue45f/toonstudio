import { suiteSources } from "./lib/ci-suite-source.mjs";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

const WORKFLOW_DIR = fileURLToPath(new URL("../.github/workflows/", import.meta.url));
const workflows = Object.fromEntries(
  readdirSync(WORKFLOW_DIR)
    .filter((name) => /\.ya?ml$/u.test(name))
    .sort()
    .map((name) => [name, readFileSync(`${WORKFLOW_DIR}/${name}`, "utf8")]),
);

Object.assign(workflows, suiteSources());
const DECOUPLED_PUSH_WORKFLOWS = Object.freeze([
  ["acon-asset-intake.yml", true],
  ["brand-icon-quality.yml", true],
  ["bundle-visualizer.yml", true],
  ["cleanup-merged-branches.yml", false],
  ["codeql.yml", true],
  ["creator-handoff.yml", true],
  ["creator-home-quality.yml", true],
  ["creator-runtime-quality.yml", true],
  ["dontdraw-intake.yml", true],
  ["legal-policy-recovery.yml", true],
  ["lighthouse-ci.yml", true],
  ["market-cart-browser.yml", true],
  ["market-cc0-delivery.yml", true],
  ["market-cc0-handoff.yml", true],
  ["multi-cloud-local-dynamic-deploy.yml", false],
  ["reference-rebuild.yml", true],
  ["story-authoring.yml", true],
  ["studio-asset-browser.yml", true],
  ["studio-asset-library-regression.yml", true],
  ["studio-asset-upload-integrity.yml", true],
  ["studio-brush-filter-stability.yml", true],
  ["studio-brush-quality-portfolio.yml", true],
  ["studio-brush-semantic-quality.yml", true],
  ["studio-discovery-ux.yml", true],
  ["studio-editor-client-runtime.yml", true],
  ["studio-environment-pack-validation.yml", true],
  ["studio-interaction-integrity.yml", true],
  ["studio-local-document-regressions.yml", true],
  ["studio-menu-viewport.yml", true],
  ["studio-premium-assets-quality.yml", true],
  ["studio-raster-snapshot-stability.yml", true],
  ["studio-retouch-gesture-stability.yml", true],
  ["webgpu-dab-tile-binning-compute.yml", true],
  ["webtoon-assistant-regression.yml", true],
  ["webtoon-ci-failure-summary.yml", true],
]);

const TYPECHECK_CACHE_CONSUMER_WORKFLOWS = Object.freeze([
  "studio-asset-browser.yml",
  "studio-brush-quality-portfolio.yml",
  "studio-brush-semantic-quality.yml",
  "studio-editor-client-runtime.yml",
]);

function topLevelBlock(text, name) {
  const lines = text.split("\n");
  const start = lines.findIndex((line) => line === `${name}:`);
  assert.ok(start >= 0, `최상위 블록 누락: ${name}`);
  const rest = lines.slice(start + 1);
  const next = rest.findIndex(
    (line) => line.trim() && !line.trimStart().startsWith("#") && !/^\s/u.test(line),
  );
  return lines.slice(start, next < 0 ? undefined : start + 1 + next).join("\n");
}

function jobBlock(ciSource, name) {
  const jobsSection = ciSource.slice(ciSource.indexOf("\njobs:\n") + 7);
  const blocks = jobsSection.split(/(?=^ {2}[a-z][a-z0-9-]*:\n)/mu);
  const match = blocks.find((entry) => entry.startsWith(`  ${name}:\n`));
  assert.ok(match, `CI 작업 누락: ${name}`);
  return match;
}

function assertDecoupledPushTriggers(workflowMap) {
  const seenCrons = new Map();
  for (const [filename, expectPullRequest] of DECOUPLED_PUSH_WORKFLOWS) {
    const text = workflowMap[filename];
    assert.ok(text, `워크플로 누락: ${filename}`);
    const events = topLevelBlock(text, "on");
    assert.doesNotMatch(events, /^ {2}push:/mu, `${filename}: 비필수 보조 워크플로에 push 트리거가 남아 있으면 안 됩니다`);
    assert.match(events, /^ {2}workflow_dispatch:/mu, `${filename}: 수동 실행(workflow_dispatch)은 유지해야 합니다`);
    assert.match(events, /^ {2}schedule:\n {4}- cron:\s*['"][^'"]+['"]/mu, `${filename}: 야간·주간 분산 schedule이 필요합니다`);
    if (expectPullRequest) {
      assert.match(events, /^ {2}pull_request:/mu, `${filename}: 기존 PR 게이트(pull_request)는 유지해야 합니다`);
    }
    const cron = events.match(/^ {4}- cron:\s*['"]([^'"]+)['"]/mu)?.[1];
    assert.ok(cron, `${filename}: cron 식을 읽지 못했습니다`);
    const parts = cron.trim().split(/\s+/u);
    assert.equal(parts.length, 5, `${filename}: 5필드 cron 식이어야 합니다 (${cron})`);
    const [minute, hour] = parts;
    assert.notEqual(minute, "0", `${filename}: 정시(:00) 집중 실행을 피해야 합니다 (${cron})`);
    if (filename === "cleanup-merged-branches.yml") {
      assert.equal(cron, "7 0-16,20-23 * * *", `${filename}: 시간별 분기 정리 주기를 유지해야 합니다 (${cron})`);
    } else if (filename !== "webtoon-ci-failure-summary.yml") {
      const hourNum = Number(hour);
      assert.ok(
        Number.isFinite(hourNum) && (hourNum < 17 || hourNum >= 20),
        `${filename}: 일간 야간 QA/소크 구간(17~19 UTC)과 겹치지 않게 분산해야 합니다 (${cron})`,
      );
    }
    assert.ok(!seenCrons.has(cron), `중복 cron 슬롯(${cron}): ${seenCrons.get(cron)}, ${filename}`);
    seenCrons.set(cron, filename);
  }
}

test("분리된 비필수 워크플로는 push:main 없이 분산 schedule·workflow_dispatch·기존 PR 게이트를 유지한다", () => {
  assert.equal(DECOUPLED_PUSH_WORKFLOWS.length, 35);
  assertDecoupledPushTriggers(workflows);
});

test("분리 정책은 push 재유입·정시 크론·중복 슬롯·수동 실행 누락을 거부한다", () => {
  const sample = "lighthouse-ci.yml";
  assert.throws(() => assertDecoupledPushTriggers({
    ...workflows,
    [sample]: workflows[sample].replace("  workflow_dispatch:", "  push:\n    branches: [main]\n  workflow_dispatch:"),
  }));
  assert.throws(() => assertDecoupledPushTriggers({
    ...workflows,
    [sample]: workflows[sample].replace(/cron:\s*"[^"]+"/u, 'cron: "0 15 * * 1"'),
  }));
  assert.throws(() => assertDecoupledPushTriggers({
    ...workflows,
    [sample]: workflows[sample].replace(/cron:\s*"[^"]+"/u, 'cron: "17 18 * * 1"'),
  }));
  assert.throws(() => assertDecoupledPushTriggers({
    ...workflows,
    [sample]: workflows[sample].replace("  workflow_dispatch:\n", ""),
  }));
});

test("CI typecheck 잡은 fail-closed typecheck-shards 체크포인트 캐시를 복원하고 main push에서만 저장한다", () => {
  const ci = workflows["ci.yml"];
  const typecheck = jobBlock(ci, "typecheck");
  assert.match(typecheck, /scripts\/ci-queue-and-typecheck-cache\.test\.mjs/u);
  const preflightIndex = typecheck.indexOf("scripts/ci-queue-and-typecheck-cache.test.mjs");
  const installIndex = typecheck.indexOf("pnpm install --frozen-lockfile --prefer-offline");
  assert.ok(preflightIndex >= 0 && preflightIndex < installIndex, "캐시·대기열 정책 테스트는 의존성 설치 전에 실행해야 합니다");

  const keyIndex = typecheck.indexOf("node scripts/typecheck-shards.mjs --print-cache-key");
  const restoreIndex = typecheck.indexOf("id: typecheck-shards-cache\n        uses: actions/cache/restore@");
  const downloadIndex = typecheck.indexOf("id: download-typecheck-shards\n        if: steps.typecheck-shards-cache.outputs.cache-hit != 'true'");
  const mergeIndex = typecheck.indexOf("node scripts/typecheck-shards.mjs --merge-runner-shards");
  const runIndex = typecheck.indexOf("pnpm run typecheck\n");
  const saveIndex = typecheck.indexOf("name: Save typecheck-shards checkpoint cache on main");
  assert.ok(keyIndex > installIndex, "캐시 키 계산은 의존성 설치 뒤에 위치해야 합니다");
  assert.ok(restoreIndex > keyIndex && restoreIndex < runIndex, "체크포인트 복원은 타입 검사 실행 전에 수행해야 합니다");
  assert.ok(downloadIndex > restoreIndex && mergeIndex > downloadIndex && mergeIndex < runIndex,
    "캐시 미적중 시 샤드 보고서 다운로드·병합은 체크포인트 복원 뒤 타입 검사 전에 수행해야 합니다");
  assert.ok(saveIndex > runIndex, "체크포인트 저장은 타입 검사 성공 뒤에 수행해야 합니다");
  assert.match(typecheck, /path: node_modules\/\.cache\/typecheck-shards\/report\.json/u);
  assert.match(
    typecheck,
    /if: github\.event_name == 'push' && github\.ref == 'refs\/heads\/main' && steps\.typecheck-shards-cache\.outputs\.cache-hit != 'true'\n {8}uses: actions\/cache\/save@[0-9a-f]{40}(?: # v6)?/u,
  );
  assert.doesNotMatch(typecheck, /uses: actions\/cache@/u);
  assert.match(typecheck, /pattern: "core-typecheck-shard-\*-\$\{\{ github\.run_id \}\}-\*"/u);
  assert.match(typecheck, /merge-multiple: false/u);
  assert.match(typecheck, /^ {10}TOONSTUDIO_TYPECHECK_MAX_SOURCE_BYTES: '3145728'$/mu);
  assert.match(typecheck, /^ {10}TOONSTUDIO_TYPECHECK_MAX_ACTIVE_FILES: '180'$/mu);
});

test("main과 같은 저장소 PR의 타입 검사 시간 초과는 검증된 일부 샤드만 남기고 필수 검사를 실패시킨다", () => {
  const typecheck = jobBlock(workflows["ci.yml"], "typecheck");
  assert.match(typecheck, /RESUME_TYPECHECK: >-\n\s*\$\{\{ \(github\.event_name == 'push' && github\.ref == 'refs\/heads\/main'\)\n\s*\|\| \(github\.event_name == 'pull_request' && github\.event\.pull_request\.head\.repo\.full_name == github\.repository\) \}\}/u);
  assert.match(typecheck, /if \[\[ "\$RESUME_TYPECHECK" == true \]\]; then/u);
  assert.match(typecheck, /timeout --kill-after=15s 80m pnpm run typecheck/u);
  assert.match(typecheck, /"\$result" == 124/u);
  assert.ok(typecheck.includes('report.scope === "full"'));
  assert.ok(typecheck.includes("!report.failure"));
  assert.match(typecheck, /report\.complete === false/u);
  assert.match(typecheck, /Number\.isInteger\(count\) && count > 0/u);
  assert.match(typecheck, /echo "resume_available=true"[^\n]*\n[^\n]*\n\s*exit "\$result"/u);
  assert.match(typecheck, /if: failure\(\) && steps\.application-typecheck\.outputs\.resume_available == 'true'\n {8}uses: actions\/cache\/save@[0-9a-f]{40}/u);
  assert.match(typecheck, /restore-keys: \|\n\s*\$\{\{ steps\.typecheck-shards-key\.outputs\.key \}\}-partial-/u);
  assert.match(typecheck, /key: \$\{\{ steps\.typecheck-shards-key\.outputs\.key \}\}-partial-\$\{\{ github\.run_id \}\}-\$\{\{ github\.run_attempt \}\}/u);
  assert.doesNotMatch(typecheck, /continue-on-error:/u);
});

test("Core production build는 사용하지 않는 웹 타입 체크포인트를 복원하지 않는다", () => {
  const build = jobBlock(workflows["ci.yml"], "build");
  assert.doesNotMatch(build, /typecheck-shards(?:-key|-cache|\.mjs|\/report\.json)/u);
  assert.doesNotMatch(build, /uses: actions\/cache\/save@|uses: actions\/cache@/u);
  assert.match(build, /pnpm --filter @webtoon-nest\/api build && test -s apps\/api\/dist\/apps\/api\/src\/main\.js && node --check apps\/api\/dist\/apps\/api\/src\/main\.js && pnpm run build:bundle && pnpm run check:studio-bundle && pnpm run check:product-tour-remotion-chunks && test -s dist\/\.vite\/manifest\.json/u);
});

test("웹 타입 검사 샤드·수동 하네스·보조 빌드의 체크포인트는 읽기 전용으로 복원한다", () => {
  const ci = workflows["ci.yml"];
  const webShard = jobBlock(ci, "typecheck-web-shard");
  const webShardKeyIndex = webShard.indexOf("node scripts/typecheck-shards.mjs --print-cache-key");
  const webShardRestoreIndex = webShard.indexOf("id: typecheck-shards-cache\n        uses: actions/cache/restore@");
  const webShardRunIndex = webShard.indexOf("name: Run web typecheck shard");
  assert.ok(webShardKeyIndex >= 0 && webShardRestoreIndex > webShardKeyIndex && webShardRestoreIndex < webShardRunIndex);
  assert.doesNotMatch(webShard, /uses: actions\/cache\/save@|uses: actions\/cache@/u);

  const staticJob = jobBlock(ci, "static");
  const harnessKeyIndex = staticJob.indexOf("node scripts/typecheck-shards.mjs --print-cache-key");
  const harnessRestoreIndex = staticJob.indexOf("id: typecheck-shards-cache\n        uses: actions/cache/restore@");
  const harnessRunIndex = staticJob.indexOf("name: 수동 후보의 전체 하네스 검증");
  assert.ok(harnessKeyIndex >= 0 && harnessRestoreIndex > harnessKeyIndex && harnessRestoreIndex < harnessRunIndex);
  assert.doesNotMatch(staticJob, /uses: actions\/cache\/save@|uses: actions\/cache@/u);

  for (const filename of TYPECHECK_CACHE_CONSUMER_WORKFLOWS) {
    const text = workflows[filename];
    assert.ok(text.includes("node scripts/typecheck-shards.mjs --print-cache-key"), `${filename}: 캐시 키 계산 누락`);
    assert.match(text, /uses: actions\/cache\/restore@[0-9a-f]{40}/u, `${filename}: 체크포인트 복원 누락`);
    assert.ok(text.includes("path: node_modules/.cache/typecheck-shards/report.json"), `${filename}: 체크포인트 경로 누락`);
  }
});

test("CI a11y 잡은 공유 Playwright Chromium 캐시를 복원하고 main push 단일 레인에서만 저장하며 기존 설치 명령을 유지한다", () => {
  const ci = workflows["ci.yml"];
  const a11y = jobBlock(ci, "a11y");
  const restoreIndex = a11y.indexOf("id: playwright-cache\n        uses: actions/cache/restore@");
  const installDepsIndex = a11y.indexOf("pnpm exec playwright install-deps chromium");
  const installIndex = a11y.indexOf("pnpm exec playwright install --with-deps chromium");
  const saveIndex = a11y.indexOf("name: Save Playwright Chromium cache on main");
  assert.ok(restoreIndex >= 0 && installDepsIndex > restoreIndex && installIndex > installDepsIndex,
    "Playwright 캐시 복원 뒤 캐시 적중 시 install-deps, 미적중 시 전체 Chromium 설치를 실행해야 합니다");
  assert.match(a11y, /steps\.playwright-cache\.outputs\.cache-hit/u);
  assert.ok(saveIndex > installIndex, "Playwright 캐시 저장은 Chromium 설치 뒤에 실행해야 합니다");
  assert.match(a11y, /lane: \[a11y-core, product-ui\]/u);
  assert.match(a11y, /path: ~\/\.cache\/ms-playwright/u);
  assert.match(a11y, /key: \$\{\{ runner\.os \}\}-\$\{\{ runner\.arch \}\}-playwright-\$\{\{ hashFiles\('pnpm-lock\.yaml'\) \}\}/u);
  assert.match(
    a11y,
    /if: github\.event_name == 'push' && github\.ref == 'refs\/heads\/main' && matrix\.lane == 'a11y-core' && steps\.playwright-cache\.outputs\.cache-hit != 'true'\n {8}uses: actions\/cache\/save@[0-9a-f]{40}(?: # v6)?/u,
  );
  assert.doesNotMatch(a11y, /uses: actions\/cache@/u);
});
