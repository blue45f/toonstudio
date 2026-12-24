import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { assertCoreResults, REQUIRED_CORE_GATES } from "./ci-core-gate.mjs";
import { REQUIRED_VITEST_TARGETS, SHARD_NAMES, buildShardVitestArgs, executionTargetsByShard, expandGlobTargets } from "./ci-core-regression-shards.mjs";
import { resolveRequiredTargets } from "./run-core-vitest.mjs";
import { SERIAL_TEST_FILES } from "../vitest.serial-test-files.mjs";
import { assertTrackedDocumentInputs, fixtureGitEnvironment, sparsePatterns } from "./ci-checkout-test-helpers.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");
const success = () => Object.fromEntries(
  REQUIRED_CORE_GATES.map((name) => [name, { result: "success" }]),
);

test("교실 대화·그룹 첨부는 전용 PostgreSQL에서 필수 실행하고 인증 검사는 product에 유지한다", () => {
  const args = buildShardVitestArgs(executionTargetsByShard().product);
  const excluded = args.flatMap((value, i) => value === "--exclude" ? [args[i + 1]] : []);
  const workflow = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
  const database = workflow.match(/^ {2}database:\n([\s\S]*?)(?=^ {2}[\w-]+:\n)/mu)?.[1];
  assert.ok(database && REQUIRED_CORE_GATES.includes("database"));
  const step = database.split(/^ {6}- name: /mu).find((block) => block.includes("studio_story_integration"));
  assert.ok(step);
  assert.doesNotMatch(step, /^\s+(?:if|continue-on-error):|\|\|\s*true/mu);
  assert.match(step, /set -euo pipefail/u);
  assert.match(step, /TEST_RUNTIME_DATABASE_ROLE: studio_story_ci_runtime/u);
  assert.match(step, /createdb --host=127\.0\.0\.1 .* studio_story_integration\n/u);
  assert.match(step, /TEST_DATABASE_URL="[^"\n]+@127\.0\.0\.1:5432\/studio_story_integration"\n\s*export TEST_DATABASE_URL/u);
  assert.match(step, /MIGRATION_DATABASE_URL="\$TEST_DATABASE_URL" node scripts\/bootstrap-empty-production-database\.mjs --execute --allow-loopback[\s\S]+--runtime-database-role "\$TEST_RUNTIME_DATABASE_ROLE"/u);
  const suites = [
    "apps/api/src/modules/community/community-attachment.integration.test.ts",
    "apps/api/src/modules/education/education-conversation.integration.test.ts",
  ];
  const command = step.replace(/\\\n\s*/gu, "").trim().split("\n").at(-1).trim();
  assert.equal(command, "pnpm exec vitest run --no-file-parallelism " + suites.join(" "));
  const runner = readFileSync(new URL("./run-postgres-integration-tests.mjs", import.meta.url), "utf8");
  const manifest = runner.match(/export const POSTGRES_INTEGRATION_SUITES = Object\.freeze\(\[([\s\S]*?)\]\);/u)?.[1];
  assert.ok(manifest);
  for (const suite of suites) {
    assert.ok(REQUIRED_VITEST_TARGETS.includes(suite));
    assert.equal(excluded.filter((item) => item === suite).length, 1);
    assert.equal(manifest.split('"' + suite + '"').length - 1, 1);
  }
  for (const target of [
    "apps/api/src/modules/community/community-attachment-http.test.ts",
    "apps/api/src/modules/creator/studio-asset-upload.guard.test.ts",
    "apps/api/src/modules/education/education-conversation.service.test.ts",
  ]) assert.ok(args.includes(target) && !excluded.includes(target), target);
});

test("accepts actual success from every declared gate", () => {
  assert.doesNotThrow(() => assertCoreResults(success()));
});

test("rejects every non-success or missing gate without registering hundreds of cases", () => {
  const statuses = ["failure", "cancelled", "skipped", "pending", "neutral", undefined];
  for (const name of REQUIRED_CORE_GATES) {
    for (const status of statuses) {
      assert.throws(
        () => assertCoreResults({ ...success(), [name]: { result: status } }),
        /actual success/,
        `${name}:${String(status)}`,
      );
    }

    const results = success();
    delete results[name];
    assert.throws(() => assertCoreResults(results), /actual success/, `missing:${name}`);
  }
});

test("rejects empty, malformed, inherited and unknown dependencies", () => {
  for (const results of [null, undefined, [], {}, "success", false, Object.create(success())]) {
    assert.throws(() => assertCoreResults(results));
  }
  assert.throws(
    () => assertCoreResults({ ...success(), ignored: { result: "failure" } }),
    /unrecognized/,
  );
});

test("CLI exits nonzero for malformed JSON and failed gates, then succeeds once", () => {
  const script = fileURLToPath(new URL("./ci-core-gate.mjs", import.meta.url));
  const invalidInputs = [
    "not-json",
    "",
    "null",
    "{}",
    JSON.stringify({ ...success(), serial: { result: "skipped" } }),
  ];

  for (const raw of invalidInputs) {
    const result = spawnSync(process.execPath, [script], {
      env: { ...process.env, CORE_RESULTS: raw },
      encoding: "utf8",
    });
    assert.equal(result.status, 1, result.stderr);
  }

  const result = spawnSync(process.execPath, [script], {
    env: { ...process.env, CORE_RESULTS: JSON.stringify(success()) },
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /all required checks succeeded/);
});

test("Core 타입·coverage는 표준 runner에서 실패를 숨기지 않고 병렬 샤드·독립 coverage·30분 병합 한도로 실행한다", () => {
  const ci = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
  const webShardStart = ci.indexOf("\n  typecheck-web-shard:");
  const coverageStart = ci.indexOf("\n  typecheck-coverage:");
  const start = ci.indexOf("\n  typecheck:"), end = ci.indexOf("\n  static:", start);
  assert(webShardStart >= 0 && coverageStart > webShardStart && start > coverageStart && end > start,
    "실제 typecheck-web-shard, typecheck-coverage, typecheck job 범위를 순서대로 읽어야 합니다.");
  const webShard = ci.slice(webShardStart, coverageStart);
  const coverage = ci.slice(coverageStart, start);
  const typecheck = ci.slice(start, end);
  const packageJson = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

  assert.match(webShard, /^ {4}runs-on: ubuntu-24\.04$/mu);
  // 워커를 232개마다 재활용하며 전체 프로그램을 다시 읽어 느린 실행기에서는 35분을 넘기기도 한다.
  assert.match(webShard, /^ {4}timeout-minutes: 50$/mu);
  assert.doesNotMatch(webShard, /^ {4}needs:/mu);
  assert.match(webShard, /^ {6}fail-fast: false$/mu);
  assert.match(webShard, /^ {8}shard: \[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12\]$/mu);
  assert.match(webShard, /^ {10}TOONSTUDIO_TYPECHECK_MAX_SOURCE_BYTES: '3145728'$/mu);
  assert.match(webShard, /^ {10}TOONSTUDIO_TYPECHECK_MAX_ACTIVE_FILES: '180'$/mu);
  assert.match(webShard, /^ {10}TOONSTUDIO_TYPECHECK_HIGH_MEMORY_HEAP_MB: '12800'$/mu);
  assert.match(webShard, /^ {10}TOONSTUDIO_TYPECHECK_HIGH_MEMORY_MAX_SOURCE_BYTES: '12582912'$/mu);
  assert.match(webShard, /--runner-shard "\$\{\{ matrix\.shard \}\}\/12" --report "\$RUNNER_TEMP\/typecheck-shard-\$\{\{ matrix\.shard \}\}\.json"/u);
  assert.match(webShard, /name: core-typecheck-shard-\$\{\{ matrix\.shard \}\}-\$\{\{ github\.run_id \}\}-\$\{\{ github\.run_attempt \}\}/u);
  assert.doesNotMatch(webShard, /continue-on-error|\|\|\s*true|set\s+\+e|--passWithNoTests/u);

  assert.match(coverage, /^ {4}runs-on: ubuntu-24\.04$/mu);
  assert.match(coverage, /^ {4}timeout-minutes: 25$/mu);
  assert.doesNotMatch(coverage, /^ {4}needs:/mu);
  assert.match(coverage, /^ {6}NODE_OPTIONS: --max-old-space-size=12288$/mu);
  assert.match(coverage, /pnpm run typecheck:admin\n {10}pnpm exec vitest run apps\/admin-web\/src\n/u);
  assert.match(coverage, /- name: Enforce type-coverage ratchet \(typed identifier floor\)\n {8}run: pnpm run check:type-coverage$/mu);
  assert.doesNotMatch(coverage, /continue-on-error|\|\|\s*true|set\s+\+e|--passWithNoTests/u);

  assert.match(typecheck, /^ {4}runs-on: ubuntu-24\.04$/mu);
  assert.match(typecheck, /^ {4}needs: \[typecheck-web-shard, typecheck-coverage\]$/mu);
  assert.match(typecheck, /^ {4}timeout-minutes: 30$/mu);
  const resumePolicy = typecheck.match(/^ {10}RESUME_TYPECHECK: >-\n((?: {12}[^\n]+\n)+)/mu)?.[1];
  assert.equal(resumePolicy?.trim().replace(/\s+/gu, " "), [
    "${{ (github.event_name == 'push' && github.ref == 'refs/heads/main')",
    "|| (github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name == github.repository) }}",
  ].join(" "));
  assert.match(typecheck, /id: download-typecheck-shards\n {8}if: steps\.typecheck-shards-cache\.outputs\.cache-hit != 'true'/u);
  assert.match(typecheck, /pattern: "core-typecheck-shard-\*-\$\{\{ github\.run_id \}\}-\*"/u);
  assert.match(typecheck, /merge-multiple: false/u);
  assert.match(typecheck, /node scripts\/typecheck-shards\.mjs --merge-runner-shards "\$RUNNER_TEMP\/typecheck-shards" --shard-count 12 --report node_modules\/\.cache\/typecheck-shards\/report\.json/u);
  assert(typecheck.indexOf("--merge-runner-shards") < typecheck.indexOf("pnpm run typecheck\n"));
  assert.match(typecheck, /if \[\[ "\$RESUME_TYPECHECK" == true \]\]; then/u);
  assert.match(typecheck, /timeout --kill-after=15s 80m pnpm run typecheck \|\| \{/u);
  assert.match(typecheck, /exit "\$result"\n {12}\}\n {10}else\n {12}pnpm run typecheck\n {10}fi\n {10}pnpm run typecheck:cloudflare-realtime\n/u);
  assert.match(typecheck, /if: failure\(\) && steps\.application-typecheck\.outputs\.resume_available == 'true'/u);
  assert.equal(packageJson.scripts["check:type-coverage"], "type-coverage --at-least 95");
  assert.equal(packageJson.scripts["typecheck:web"], "node scripts/typecheck-shards.mjs --heap-mb 8192 --max-source-bytes 12582912");
  assert.doesNotMatch(typecheck, /continue-on-error|\|\|\s*true|set\s+\+e|--passWithNoTests/u);
  assert.match(typecheck, /^ {10}TOONSTUDIO_TYPECHECK_MAX_SOURCE_BYTES: '3145728'$/mu);
  assert.match(typecheck, /^ {10}TOONSTUDIO_TYPECHECK_MAX_ACTIVE_FILES: '180'$/mu);
  assert.match(typecheck, /^ {10}TOONSTUDIO_TYPECHECK_HIGH_MEMORY_HEAP_MB: '12800'$/mu);
  assert.match(typecheck, /^ {10}TOONSTUDIO_TYPECHECK_HIGH_MEMORY_MAX_SOURCE_BYTES: '12582912'$/mu);
  const i18nStep = typecheck.match(/^ {6}- name: i18n generated assets match the namespace sources \(no build, dependency-free\)\n((?: {8}[^\n]*\n| {10}[^\n]*\n)+)/mu);
  assert(i18nStep, "설치 전 i18n 정본 대조 단계가 있어야 합니다.");
  const i18nCommands = [...i18nStep[1].matchAll(/^ {10}((?:node scripts\/(?:sync-i18n-legacy-assets|generate-i18n-builtins)\.mjs --check)|(?:pnpm run i18n:assets:materialize))$/gmu)].map((match) => match[1]);
  assert.deepEqual(i18nCommands, [
    "node scripts/sync-i18n-legacy-assets.mjs --check",
    "node scripts/generate-i18n-builtins.mjs --check",
    "pnpm run i18n:assets:materialize",
    "node scripts/sync-i18n-legacy-assets.mjs --check",
    "node scripts/generate-i18n-builtins.mjs --check",
  ]);
  assert(i18nStep[1].indexOf("sync-i18n-legacy-assets.mjs --check") < i18nStep[1].indexOf("pnpm run i18n:assets:materialize"),
    "커밋된 평면 팩이 네임스페이스와 다르면 생성 전에 실패해야 합니다.");
});

test("KAN-34 판정·종료 회귀를 설치 전 필수 Core 작업에 연결한다", () => {
  const ci = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
  const start = ci.indexOf("\n  typecheck:"), end = ci.indexOf("\n  static:", start);
  assert(start >= 0 && end > start, "실제 typecheck job 범위를 읽어야 합니다.");
  const typecheck = ci.slice(start, end);
  const step = typecheck.match(/^ {6}- name: Verify QA classification and failure exit codes before installing dependencies\n((?: {8}[^\n]*\n)+)/mu);
  assert(step, "설치 전 필수 Node 검증 단계가 있어야 합니다.");
  const command = step[1].match(/^ {8}run: (node --test [^\n]+)$/mu)?.[1];
  assert(command, "실제 node --test 명령에서 QA 회귀를 실행해야 합니다.");
  assert.doesNotMatch(step[1], /^ {8}(?:if|continue-on-error):/mu, "QA 필수 회귀를 조건부 실행이나 실패 허용으로 바꿀 수 없습니다.");
  assert.doesNotMatch(command, /[|;&#]/u, "필수 Node 테스트의 종료 코드를 shell 명령으로 덮을 수 없습니다.");
  const args = command.split(/\s+/u);
  for (const target of [
    "scripts/qa-studio-cross-browser-soak.test.mjs",
    "scripts/lib/qa-page-state.test.mjs",
  ]) {
    assert.equal(args.filter((arg) => arg === target).length, 1, `설치 전 필수 QA 회귀 누락·중복: ${target}`);
  }
  const install = typecheck.indexOf("run: pnpm install --frozen-lockfile");
  assert(install > step.index, "QA 판정·종료 회귀는 의존성 설치 전에 실행해야 합니다.");
  const coreStart = ci.indexOf("\n  core:"), verifyStart = ci.indexOf("\n  verify:", coreStart);
  assert(coreStart >= 0 && verifyStart > coreStart, "실제 필수 집계 job이 있어야 합니다.");
  assert.match(ci.slice(coreStart, verifyStart), /^ {4}needs: \[[^\]\n]*\btypecheck\b[^\]\n]*\]$/mu);
  assert.match(ci.slice(verifyStart), /^ {4}needs: core$/mu);
});


test("브러시 디스크·화면 ROI·실제 갈필 경계 회귀를 필수 Core 소유자에서 한 번 실행한다", () => {
  const execution = executionTargetsByShard();
  const files = Object.fromEntries(SHARD_NAMES.map((name) => [name, resolveRequiredTargets(expandGlobTargets(execution[name]))]));
  for (const [target, owner] of [
    ["scripts/toonstudio-integration-disk-policy.test.mjs", "studio-foundation"],
    ["scripts/lib/studio-smart-shape-visible-grid.test.ts", "studio-foundation"],
    ["scripts/lib/studio-filter-dialog-surface.test.ts", "studio-foundation"],
    ["apps/web/src/app/spatial-campus/campus-route-coverage.test.ts", "studio-foundation"],
    ["apps/web/src/shared/language/error-copy.guard.test.ts", "studio-foundation"],
    ["apps/web/src/shared/language/tone-copy.guard.test.ts", "studio-foundation"],
    ["apps/web/src/shared/components/LanguagePicker.test.tsx", "studio-foundation"],
    ["apps/web/src/shared/components/route-purpose-scene.contract.test.ts", "studio-foundation"],
    ["apps/web/src/domains/collaboration/hiring/HiringDiscovery.test.tsx", "studio-foundation"],
    ["apps/web/src/domains/creator/mesh-surface/studio-mesh-surface-plan.test.ts", "studio-foundation"],
    ["apps/web/src/domains/creator/ai/StudioAiSuperSuiteModal.test.tsx", "studio-foundation"],
    ["scripts/secretlint-files.test.mjs", "studio-foundation"],
    ["scripts/studio-review-local-storage-certificates.test.mjs", "studio-foundation"],
    ["scripts/seed/persona-accounts-seed.test.mjs", "studio-foundation"],
    ["apps/web/tools/browser-harnesses/plasticine-materials/browser-png-illustration.test.mjs", "studio-foundation"],
    ["tests/integration/api-web/api/modules/creator/studio-crdt-root-schema-boundary.test.ts", "studio-foundation"],
    ["apps/web/src/domains/creator/workspace/companion-browser-harness-boundary.test.ts", "studio-foundation"],
    ["apps/web/src/domains/creator/live/studio-crdt-archive-bridge.test.ts", "studio-foundation"],
    ["apps/web/src/domains/creator/ai/studio-auto-actions.test.ts", "studio-foundation"],
    ["apps/web/src/domains/creator/brush/studio-brush-blend-stroke.test.tsx", "studio-editing"],
    ["apps/web/src/domains/creator/filter/adjustment-layer-blend.test.ts", "studio-foundation"],
    ["apps/web/src/domains/creator/render/studio-skia-document-export-blend.pixel.test.ts", "studio-foundation"],
    ["apps/web/src/domains/creator/render/studio-raster-picture-store.test.ts", "studio-foundation"],
    ["apps/web/src/domains/creator/render/useStudioDecodedRasterImage.test.tsx", "studio-foundation"],
    ["packages/contracts/src/studio-blend-mode.test.ts", "product"],
    ["tests/integration/api-web/api/modules/creator/studio-live-gesture-preview.test.ts", "studio-foundation"],
    ["apps/web/src/domains/creator/project/archive/studio-project-archive-inline-budget.test.ts", "studio-foundation"],
    ["apps/web/src/domains/creator/brush/stroke-sandbox/pigment/latent-pigment-float32-atlas.test.ts", "studio-editing"],
    ["tests/integration/web-api/domains/creator/virtual-space/studio-virtual-space-design-closure.test.ts", "product"],
    ["apps/api/src/modules/creator/studio-crdt-bg3d-shape.test.ts", "product"],
    ["apps/web/src/domains/creator/brush/studio-wet-wash-live-pipeline.test.ts", "studio-editing"],
    ["apps/web/src/domains/creator/brush/wet-paper/studio-wet-paper-host.test.ts", "studio-editing"],
    ["apps/web/src/domains/creator/canvas/studio-document-tree.test.tsx", "studio-editing"],
    ["apps/web/src/domains/creator/brush/studio-draw-pointer-release-plan-boundary.test.ts", "studio-editing"],
    ["apps/web/src/domains/creator/brush/studio-draw-pointer-release-plan.test.ts", "studio-editing"],
    ["apps/web/src/domains/creator/studio-cuttoon-editor/studio-cuttoon-stage-pointers-lift-tail.test.tsx", "studio-foundation"],
    ["apps/web/src/domains/creator/brush/wet-paper/StudioDrawNode.wet-live.test.tsx", "studio-editing"],
  ]) {
    assert.equal(REQUIRED_VITEST_TARGETS.filter((item) => item === target).length, 1, `필수 회귀 선택자 누락·중복: ${target}`);
    assert.deepEqual(SHARD_NAMES.filter((name) => files[name].includes(target)), [owner], target);
    assert.equal(SERIAL_TEST_FILES.includes(target), false, `일반 shard에서 제외된 성능 시험: ${target}`);
  }
  const performance = "apps/web/src/domains/creator/brush/studio-long-stroke-per-move-cost.test.ts";
  assert.equal(SERIAL_TEST_FILES.filter((target) => target === performance).length, 1);
  assert.deepEqual(SHARD_NAMES.filter((name) => files[name].includes(performance)), []);
  const ci = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
  const start = ci.indexOf("\n  static:"), end = ci.indexOf("\n  serial:", start);
  assert(start >= 0 && end > start);
  const checkout = ci.slice(start, end);
  assert(sparsePatterns(checkout, { shard: "product" }).includes("/docs/"), "closure의 필수 문서는 소유 product shard에 있어야 합니다.");
  assert(!sparsePatterns(checkout, { shard: "studio-foundation" }).includes("/docs/"));
});

test("foundation의 라이선스·기술 해설 검증에 필요한 원문만 sparse checkout에 복원한다", () => {
  const ci = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
  const start = ci.indexOf("\n  static:"), end = ci.indexOf("\n  serial:", start);
  const patterns = sparsePatterns(ci.slice(start, end), { shard: "studio-foundation" });
  const guideRoot = "../apps/web/src/domains/legal/technology/";
  const guideIndex = readFileSync(new URL(`${guideRoot}engineering-library-guide-areas-a.ts`, import.meta.url), "utf8");
  const guideFiles = [...guideIndex.matchAll(/from "\.\/(engineering-library-guide-areas-a-[^"]+)"/gu)]
    .map((match) => `${match[1]}.ts`);
  const guide = [...guideFiles, "engineering-library-guide-overview.ts"]
    .map((file) => readFileSync(new URL(`${guideRoot}${file}`, import.meta.url), "utf8")).join("\n");
  const numbers = new Set();
  for (const match of guide.matchAll(/ADR-(\d{4})((?:·\d{4})*)/gu)) {
    numbers.add(match[1]);
    for (const number of match[2].split("·").filter(Boolean)) numbers.add(number);
  }
  assert(numbers.size > 8);
  const adrFiles = execFileSync("git", ["ls-files", "-z", "--", ":(glob)docs/adr/*.md"], {
    cwd: fileURLToPath(new URL("../", import.meta.url)), encoding: "utf8",
  }).split("\0").filter(Boolean);
  const coversDocument = (document) => patterns.includes(`/${document}`);
  for (const number of numbers) {
    const documents = adrFiles.filter((file) => file.startsWith(`docs/adr/${number}-`) && file.endsWith(".md"));
    assert(documents.length > 0, `ADR-${number} 저장소 원문 누락`);
    for (const document of documents) assert(coversDocument(document), `ADR-${number} 원문 누락`);
  }
  const guideTest = readFileSync(new URL(`${guideRoot}engineering-library-guide-areas-a.test.ts`, import.meta.url), "utf8");
  for (const [, document] of guideTest.matchAll(/read\("(docs\/[^"\n]+)"\)/gu)) {
    assertTrackedDocumentInputs([`/${document}`]);
    assert(coversDocument(document), `${document} 원문 누락`);
  }
  const licenseDocument = "docs/third-party/opencascade-lgpl.md";
  assert(readFileSync(new URL("./generate-third-party-notices.mjs", import.meta.url), "utf8").includes(licenseDocument));
  assert(patterns.includes(`/${licenseDocument}`), "OpenCascade 라이선스 경계 원문 누락");
  for (const pattern of patterns.filter((entry) => entry.startsWith("/docs/"))) {
    assert(pattern.endsWith(".md") && !pattern.includes("*"), `문서는 정확한 개별 파일만 복원해야 합니다: ${pattern}`);
  }
});

test("기반 회귀는 실제 페이지 시각 프로필의 이미지와 공통 영상을 체크아웃한다", () => {
  const ci = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
  const checkout = ci.slice(ci.indexOf("\n  static:"), ci.indexOf("\n  serial:"));
  const visual = readFileSync(new URL("../apps/web/src/shared/lib/site-route-visual.ts", import.meta.url), "utf8");
  // 14대 경로 배경은 ba385cf04부터 영상 포스터와 같은 /brand/route-ambient 세로 그림을 쓴다.
  // /brand는 assets 제외 규칙 밖이라 영상처럼 모든 shard에 체크아웃된다.
  const images = [...visual.matchAll(/image:\s*"(\/brand\/[^"\n]+)"/gu)].map((match) => `apps/web/public${match[1]}`);
  const videos = [...visual.matchAll(/(?:src|portraitSrc): "(\/brand\/[^"\n]+)"/gu)].map((match) => `apps/web/public${match[1]}`);
  assert(images.length > 0 && new Set(images).size === images.length, "실제 이미지 프로필이 중복 없이 필요합니다.");
  // 공간 캠퍼스가 쓰는 생성 배경은 여전히 studio-foundation만 정확한 파일로 고정한다.
  const pinned = sparsePatterns(checkout, { shard: "studio-foundation" })
    .filter((pattern) => pattern.startsWith("/apps/web/public/assets/studio/generated-backgrounds/"))
    .map((pattern) => pattern.slice(1));
  assert(pinned.length > 0 && new Set(pinned).size === pinned.length, "studio-foundation의 생성 배경 고정 목록이 중복 없이 필요합니다.");
  // Core preflight의 sparse-checkout은 /apps/web/public/assets/를 제외하므로 디스크 대신 git 추적을 검사한다.
  const trackedBackgrounds = new Set(
    execFileSync("git", ["ls-files", "-z", "--", "apps/web/public/assets/studio/generated-backgrounds/"], {
      cwd: fileURLToPath(new URL("..", import.meta.url)),
      encoding: "utf8",
    }).split("\0").filter(Boolean),
  );
  for (const file of pinned) assert(trackedBackgrounds.has(file), `고정한 생성 배경이 저장소에 있어야 합니다: ${file}`);
  assert(videos.length > 0 && /video: FILM\(/u.test(visual), "실제 선택되는 브랜드 영상이 필요합니다.");
  const unrelated = "apps/web/public/assets/studio/generated-backgrounds/gpt25-v1/unused/background.png";
  const directory = mkdtempSync(join(tmpdir(), "foundation-route-visual-checkout-"));
  const git = (...args) => execFileSync("git", args, {
    cwd: directory, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: fixtureGitEnvironment(directory),
  }).trim();
  try {
    git("init", "--quiet");
    for (const file of [...images, ...pinned, ...videos, unrelated]) {
      mkdirSync(dirname(join(directory, file)), { recursive: true });
      writeFileSync(join(directory, file), "fixture\n");
    }
    git("add", "--all");
    const tree = git("write-tree");
    git("config", "core.sparseCheckout", "true");
    git("config", "core.sparseCheckoutCone", "false");
    for (const shard of SHARD_NAMES) {
      const patterns = sparsePatterns(checkout, { shard });
      const selectedImages = patterns.filter((pattern) => pattern.startsWith("/apps/web/public/assets/studio/generated-backgrounds/"));
      assert.deepEqual(selectedImages.sort(), shard === "studio-foundation" ? pinned.map((file) => `/${file}`).sort() : [], `${shard}: 이미지 입력은 소유 shard의 정확한 파일만 선택해야 합니다.`);
      writeFileSync(join(directory, ".git/info/sparse-checkout"), `${patterns.join("\n")}\n`);
      git("read-tree", "-mu", tree);
      for (const file of pinned) assert.equal(existsSync(join(directory, file)), shard === "studio-foundation", `${shard}: ${file}`);
      for (const file of images) assert(existsSync(join(directory, file)), `${shard}: 경로 배경 ${file}`);
      for (const file of videos) assert(existsSync(join(directory, file)), `${shard}: 공통 영상 ${file}`);
      assert(!existsSync(join(directory, unrelated)), `${shard}: 관련 없는 이미지까지 포함하면 안 됩니다.`);
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
