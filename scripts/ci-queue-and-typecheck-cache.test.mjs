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

  const runIndex = typecheck.indexOf("pnpm run typecheck\n");
  const receiptIndex = typecheck.indexOf("node scripts/ci-shared-typecheck.mjs publish");
  assert.ok(runIndex > installIndex && receiptIndex > runIndex);
  assert.match(typecheck, /^ {6}TOONSTUDIO_TSGO_PINNED_STABLE: '1'$/mu);
  assert.doesNotMatch(typecheck, /typecheck-shards-cache|--merge-runner-shards|RESUME_TYPECHECK|resume_available|uses: actions\/cache@/u);
});

test("정본 전체 native 타입 검사는 실패·시간 초과시 영수증을 발행하지 않는다", () => {
  const typecheck = jobBlock(workflows["ci.yml"], "typecheck");
  assert.match(typecheck, /set -euo pipefail\n {10}pnpm run typecheck\n {10}pnpm run typecheck:cloudflare-realtime/u);
  assert.doesNotMatch(typecheck, /continue-on-error:|if: failure\(\)|if: always\(\)|\|\|\s*true/u);
});

test("Core production build는 사용하지 않는 웹 타입 체크포인트를 복원하지 않고 main 정적 카탈로그 캐시만 저장한다", () => {
  const build = jobBlock(workflows["ci.yml"], "build");
  assert.doesNotMatch(build, /typecheck-shards(?:-key|-cache|\.mjs|\/report\.json)/u);
  assert.doesNotMatch(build, /uses: actions\/cache@/u);
  const saveMatches = [...build.matchAll(/uses: actions\/cache\/save@[0-9a-f]{40}(?: # v6)?/gu)];
  assert.equal(saveMatches.length, 1, "build 잡의 actions/cache/save는 main 정적 카탈로그 캐시 1건만 허용합니다");
  assert.match(
    build,
    /- name: Save static catalog generator cache on main\n {8}if: github\.event_name == 'push' && github\.ref == 'refs\/heads\/main' && steps\.static-catalog-key\.outputs\.key != '' && steps\.static-catalog-cache\.outputs\.cache-hit != 'true'\n {8}uses: actions\/cache\/save@[0-9a-f]{40}(?: # v6)?\n {8}with:\n {10}path: ~\/\.cache\/toonstudio-static-catalog\n {10}key: \$\{\{ steps\.static-catalog-key\.outputs\.key \}\}/u,
  );
  assert.match(build, /pnpm --filter @webtoon-nest\/api build && test -s apps\/api\/dist\/apps\/api\/src\/main\.js && node --check apps\/api\/dist\/apps\/api\/src\/main\.js && pnpm run build:bundle && pnpm run check:studio-bundle && pnpm run check:product-tour-remotion-chunks && test -s dist\/\.vite\/manifest\.json/u);
});

test("수동 하네스·보조 빌드는 저장소가 없는 죽은 typecheck-shards 체크포인트 캐시를 복원하지 않는다", () => {
  const ci = workflows["ci.yml"];
  const staticJob = jobBlock(ci, "static");
  assert.doesNotMatch(staticJob, /core-typecheck-shards-v1|typecheck-shards-cache|typecheck-shards-key|node_modules\/\.cache\/typecheck-shards\/report\.json/u);
  assert.doesNotMatch(staticJob, /uses: actions\/cache\/(?:save|restore)@|uses: actions\/cache@/u);

  for (const filename of TYPECHECK_CACHE_CONSUMER_WORKFLOWS) {
    const text = workflows[filename];
    assert.doesNotMatch(text, /core-typecheck-shards-v1|typecheck-shards-key|typecheck-shards\.mjs --print-cache-key|node_modules\/\.cache\/typecheck-shards\/report\.json/u, `${filename}: 미저장 typecheck-shards 캐시 복원 제거 누락`);
  }
});

test("CI a11y 잡은 공유 Playwright Chromium 캐시를 복원하고 main push 단일 레인에서만 저장하며 기존 설치 명령을 유지한다", () => {
  const ci = workflows["ci.yml"];
  const a11y = jobBlock(ci, "a11y");
  const restoreIndex = a11y.indexOf("id: playwright-cache\n        uses: actions/cache/restore@");
  const browserIndex = a11y.indexOf("pnpm exec playwright install chromium");
  const installDepsIndex = a11y.indexOf("pnpm exec playwright install-deps chromium");
  const installIndex = a11y.indexOf("pnpm exec playwright install --with-deps chromium");
  const saveIndex = a11y.indexOf("name: Save Playwright Chromium cache on main");
  assert.ok(restoreIndex >= 0 && browserIndex > restoreIndex && installDepsIndex > browserIndex && installIndex > installDepsIndex,
    "캐시 적중 시 Chromium과 시스템 의존성을 차례로 설치하고, 미적중 시 둘을 함께 설치해야 합니다");
  assert.match(a11y, /steps\.playwright-cache\.outputs\.cache-hit/u);
  assert.ok(saveIndex > installIndex, "Playwright 캐시 저장은 Chromium 설치 뒤에 실행해야 합니다");
  assert.match(a11y, /lane: \[a11y-core, product-ui\]/u);
  assert.match(a11y, /path: ~\/\.cache\/ms-playwright/u);
  const core = "node_modules/.pnpm/playwright-core@*/node_modules/playwright-core";
  const manifest = `${core}/browsers.json`;
  const expectedKey = "${{ runner.os }}-${{ runner.arch }}-playwright-v2-${{ "
    + `hashFiles('${manifest}') != '' && hashFiles('${manifest}', '${core}/package.json') || hashFiles('pnpm-lock.yaml') }}`;
  for (const index of [restoreIndex, saveIndex]) {
    const step = a11y.slice(index).split(/\n {6}- /u, 1)[0];
    assert.equal(step.match(/^ {10}key: (.+)$/mu)?.[1], expectedKey, "Chromium 복원과 저장에 같은 브라우저 버전 키를 써야 합니다");
  }
  assert.match(
    a11y,
    /if: github\.event_name == 'push' && github\.ref == 'refs\/heads\/main' && matrix\.lane == 'a11y-core' && steps\.playwright-cache\.outputs\.cache-hit != 'true'\n {8}uses: actions\/cache\/save@[0-9a-f]{40}(?: # v6)?/u,
  );
  assert.doesNotMatch(a11y, /uses: actions\/cache@/u);
});
