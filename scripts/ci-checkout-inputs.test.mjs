import { suiteSource } from "./lib/ci-suite-source.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { parse } from "yaml";
import { assertTrackedDocumentInputs, fixtureGitEnvironment, sparsePatterns } from "./ci-checkout-test-helpers.mjs";
import { executionTargetsByShard, shardForTarget } from "./ci-core-regression-shards-impl.mjs";
import { readBuildJobTargets } from "./ci-regression-registration.mjs";
import { resolveRequiredTargets } from "./run-core-vitest.mjs";
import { assertCompleteCoverage, parseArguments, partitionFiles } from "./typecheck-shards.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");
const root = fileURLToPath(new URL("../", import.meta.url));

test("에셋 서재 회귀 검사만 원본 모델 대신 메타데이터와 번역을 내려받는다", async () => {
  const workflow = await fs.readFile(path.join(root, ".github/workflows/_reusable-node-check.yml"), "utf8");
  const job = parse(workflow).jobs.check;
  const checkout = job.steps.find((step) => step.uses?.startsWith("actions/checkout@"));
  assert.equal(checkout.with["sparse-checkout-cone-mode"], false);
  assert.equal(checkout.with["sparse-checkout"],
    "${{ inputs.suite == 'studio-asset-library-regression' && env.STUDIO_ASSET_LIBRARY_INPUTS || '' }}");
  const retained = [
    ".github/actions/studio-asset-library-regression/action.yml",
    "apps/web/src/domains/creator/StudioUnifiedAssetWorkspace.test.tsx",
    "apps/web/public/i18n/studio/ko.json",
    "apps/web/public/i18n/app/en.json",
    "apps/web/public/assets/3d/environments/hero-v1/manifest.json",
    "apps/web/public/assets/3d/environments/hero-v1/material-restored/manifest.json",
    "apps/web/public/assets/3d/environments/refined-v6/render-passes-report.json",
    "apps/web/public/assets/3d/toonstudio-props/reviewed-v1/manifest.json",
    "apps/web/public/assets/studio/bundle-scenes-v1/manifest.json",
    "apps/web/public/vrm/toonstudio-hero-v1/manifest.json",
  ];
  const omitted = [
    "apps/web/public/assets/3d/environments/hero-v1/hanok_market_courtyard.glb",
    "apps/web/public/assets/studio/bundle-scenes-v1/cover.png",
    "apps/web/public/vrm/toonstudio-hero-v1/model.vrm",
  ];
  await assertSparseInputs(job.env.STUDIO_ASSET_LIBRARY_INPUTS, retained, omitted);
});

test("실패 분석기는 보고서 모듈이 바뀌어도 실행되며 최초 checkout만으로 분류기를 검사한다", async () => {
  const suite = suiteSource("webtoon-ci-failure-summary");
  const paths = sparsePatterns(suite);
  const triggers = parse(suite).on.pull_request.paths;
  const fixture = await fs.mkdtemp(path.join(os.tmpdir(), "ci-failure-checkout-"));
  try {
    for (const input of paths) {
      assert.match(input, /^\/scripts\/(?:lib\/)?[\w-]+(?:\.test)?\.mjs$/u);
      const file = input.slice(1);
      assert.ok(triggers.includes(file), `변경 감지에서 빠진 입력 ${file}`);
      const target = path.join(fixture, file);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.copyFile(path.join(root, file), target);
    }
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    delete env.VITEST;
    execFileSync(process.execPath, ["--test", "scripts/ci-failure-analytics.test.mjs"], { cwd: fixture, env });
  } finally {
    await fs.rm(fixture, { recursive: true, force: true });
  }
});

test("자동 도메인 전체 타입 검사와 영수증 fallback도 작은 묶음을 실제 명령에 전달한다", async () => {
  const pkg = JSON.parse(await fs.readFile(path.join(root, "package.json"), "utf8"));
  const args = pkg.scripts["typecheck:web"].split(/\s+/u).slice(2);
  const ordinary = parseArguments(args, {});
  for (const [file, jobId, command] of [
    ["studio-mesh-sync-repair", "application-typecheck", "pnpm run typecheck"],
    ["studio-scene3d-next", "scene3d-contracts", "pnpm run typecheck"],
    ["studio-finishing-quality", "quality-static", "node scripts/ci-shared-typecheck.mjs reuse-or-run"],
    ["feedback-community-validation", "feedback-community", "node scripts/ci-shared-typecheck.mjs reuse-or-run"],
  ]) {
    const workflow = parse(suiteSource(file));
    const job = workflow.jobs[jobId];
    const steps = job.steps.filter((step) => step.run?.includes(command));
    assert.equal(steps.length, 1, `${file}: 실제 전체 검사 또는 fallback은 한 번이어야 합니다.`);
    const types = steps[0];
    assert.equal(types.if, undefined, `${file}: 자동 경로에서 전체 검사를 생략하지 않습니다.`);
    const inherited = parseArguments(args, { ...workflow.env, ...job.env, ...types.env });
    assert.equal(inherited.maxBytes, 3145728, file);
    assert.equal(inherited.heapMb, ordinary.heapMb, file);
    assert.equal(inherited.project, ordinary.project, file);
  }
});

test("CC0 인계는 작은 타입 묶음을 실제 하위 명령에 전달하고 전체 검증을 실패 시 중단한다", async () => {
  const workflow = parse(suiteSource("market-cc0-handoff"));
  const job = workflow.jobs.handoff;
  const verify = job.steps.find((step) => step.name === "Verify source identities, legacy behavior and real browser persistence");
  assert(verify, "실제 CC0 전체 검증 단계가 있어야 합니다.");
  assert.equal(job["timeout-minutes"], 110);
  assert.deepEqual(job.permissions, { contents: "read", actions: "read" });
  assert.equal(job["continue-on-error"], undefined);
  assert.equal(verify["continue-on-error"], undefined);
  assert.equal(verify.env?.TOONSTUDIO_TYPECHECK_MAX_SOURCE_BYTES, "3145728");
  assert.equal(verify.env?.TOONSTUDIO_TYPECHECK_ENGINE, "tsgo");
  assert.equal(verify.env?.TOONSTUDIO_TSGO_PINNED_STABLE, "1");
  assert.match(verify.run, /^set -euo pipefail\n/u);
  assert.match(verify.run, /node scripts\/verify-market-cc0\.mjs 2>&1 \| tee artifacts\/market-cc0\/verification\.log/u);
  assert.doesNotMatch(verify.run, /\|\|\s*true|set\s+\+e|--skip/u);
  const pkg = JSON.parse(await fs.readFile(path.join(root, "package.json"), "utf8"));
  const args = pkg.scripts["typecheck:web"].split(/\s+/u).slice(2);
  const original = parseArguments(args, {}), inherited = parseArguments(args, verify.env);
  assert.equal(original.maxBytes, 12582912);
  assert.equal(inherited.maxBytes, 3145728);
  assert.equal(inherited.heapMb, original.heapMb);
  assert.equal(inherited.project, original.project);

  const source = (await fs.readFile(path.join(root, "scripts/verify-market-cc0.mjs"), "utf8"))
    .replace(/^import \{ spawnSync \} from "node:child_process";\r?\n/u, "");
  const run = (failAt = -1) => {
    const calls = [], stopped = new Error("하위 검증 실패");
    const execute = () => runInNewContext(source, {
      console: { log: () => undefined },
      process: { execPath: "/node", env: { ...verify.env, GITHUB_TOKEN: "receipt-only" }, exit: (code) => { assert.equal(code, 17); throw stopped; } },
      spawnSync: (command, childArgs, options) => {
        calls.push({ command, args: Array.from(childArgs), env: options.env });
        return { status: calls.length - 1 === failAt ? 17 : 0 };
      },
    });
    if (failAt === -1) execute(); else assert.throws(execute, (error) => error === stopped);
    return calls;
  };
  const calls = run();
  assert.equal(calls.length, 4);
  assert.deepEqual(calls[0].args.slice(0, 3), ["exec", "vitest", "run"]);
  assert.equal(calls[0].args.length - 3, 11, "기존 11개 동작 회귀를 모두 유지해야 합니다.");
  assert.deepEqual(calls.slice(1).map((call) => call.args), [
    ["scripts/ci-shared-typecheck.mjs", "reuse-or-run"],
    ["exec", "tsx", "scripts/verify-market-cc0-bytes.mts"],
    ["exec", "tsx", "scripts/verify-market-cc0-browser.mts"],
  ]);
  for (const [index, call] of calls.entries()) {
    assert.equal(call.command, index === 1 ? "/node" : "pnpm");
    assert.equal(call.env.GITHUB_TOKEN, index === 1 ? "receipt-only" : undefined);
    assert.equal(call.env.TOONSTUDIO_TYPECHECK_MAX_SOURCE_BYTES, "3145728");
    assert.equal(call.env.TOONSTUDIO_TYPECHECK_ENGINE, "tsgo");
    assert.equal(call.env.TOONSTUDIO_TSGO_PINNED_STABLE, "1");
  }
  for (let failed = 0; failed < 4; failed += 1) assert.equal(run(failed).length, failed + 1);
});

test("수동 후보 편집 하네스도 전체 타입 검사를 3MiB 묶음과 120분 예산으로 끝까지 수행한다", async () => {
  const workflow = parse(suiteSource("ci"));
  const job = workflow.jobs.static;
  const manual = job.steps.find((step) => step.name === "수동 후보의 전체 하네스 검증");
  const core = workflow.jobs.typecheck;
  const required = core.steps.find((step) => step.name === "Typecheck application, API and realtime worker");
  assert(manual && required, "실제 수동 하네스와 필수 타입 검사 단계가 모두 있어야 합니다.");
  assert.equal(manual.env?.TOONSTUDIO_TYPECHECK_MAX_SOURCE_BYTES, "3145728");
  const coreEnv = { ...workflow.env, ...core.env, ...required.env };
  assert.equal(coreEnv.TOONSTUDIO_TYPECHECK_ENGINE, "tsgo");
  assert.equal(coreEnv.TOONSTUDIO_TSGO_PINNED_STABLE, "1");
  assert.equal(coreEnv.TOONSTUDIO_TYPECHECK_MAX_SOURCE_BYTES, undefined,
    "정본 전체 native 검사는 수동 하네스용 JS 샤드 예산에 의존하지 않습니다.");
  assert.equal(core.needs, undefined);
  assert.ok(workflow.jobs.core.needs.includes("typecheck-coverage"));
  assert.equal(core["timeout-minutes"], 45);
  assert.equal(required["timeout-minutes"], 30);
  const rust = core.steps.find((step) => step.name === "Core API Rust integration inventory and tests");
  assert.equal(rust?.["timeout-minutes"], 15);
  assert.equal(rust?.["continue-on-error"], undefined);
  assert.equal(core["continue-on-error"], undefined);
  assert.equal(required["continue-on-error"], undefined);
  assert.equal(required.if, undefined);
  assert.equal(required.run, "set -euo pipefail\npnpm run typecheck\npnpm run typecheck:cloudflare-realtime\n");
  assert.equal(job["timeout-minutes"], "${{ github.event_name == 'workflow_dispatch' && github.ref != 'refs/heads/main' && matrix.shard == 'studio-editing' && 120 || 25 }}");
  assert.equal(manual.if, "github.event_name == 'workflow_dispatch' && matrix.shard == 'studio-editing'");
  assert.equal(job["continue-on-error"], undefined);
  assert.equal(manual["continue-on-error"], undefined);
  assert.match(manual.run, /^set -euo pipefail\n/u);
  assert.match(manual.run, /^git merge-base --is-ancestor "\$HARNESS_BASE" HEAD$/mu);
  assert.match(manual.run, /\npnpm harness:verify --base="\$HARNESS_BASE"\n$/u);
  assert.doesNotMatch(manual.run, /\|\|\s*true|set\s+\+e|--skip/u);
  assert(workflow.jobs.core.needs.includes("typecheck") && workflow.jobs.core.needs.includes("static"));
  assert.equal(workflow.jobs.verify.needs, "core");

  const pkg = JSON.parse(await fs.readFile(path.join(root, "package.json"), "utf8"));
  const args = pkg.scripts["typecheck:web"].split(/\s+/u).slice(2);
  const ordinary = parseArguments(args, {}), inherited = parseArguments(args, manual.env);
  const canonical = parseArguments(args, coreEnv);
  assert.equal(canonical.engine, "tsgo");
  assert.equal(canonical.project, ordinary.project);
  assert.equal(canonical.changedOnly, false);
  assert.equal(canonical.runnerShard, null);
  assert.equal(canonical.mergeRunnerShards, null);
  assert.equal(ordinary.maxBytes, 12582912);
  assert.equal(inherited.maxBytes, 3145728, "step env가 기존 12MiB CLI 값보다 우선해야 합니다.");
  assert.equal(inherited.heapMb, ordinary.heapMb);
  assert.equal(inherited.project, ordinary.project);
  const identity = { options: { skipLibCheck: true }, files: [
    { path: "first.ts", bytes: 4 * 1024 * 1024 },
    { path: "second.ts", bytes: 4 * 1024 * 1024 },
    { path: "third.ts", bytes: 4 * 1024 * 1024 },
    { path: "ambient.d.ts", bytes: 4 * 1024 * 1024, declaration: true },
  ] };
  const expected = identity.files.map((file) => file.path);
  const ordinaryGroups = partitionFiles(identity, ordinary.maxBytes);
  const smallerGroups = partitionFiles(identity, inherited.maxBytes);
  assert(smallerGroups.length > ordinaryGroups.length);
  assert.deepEqual(smallerGroups.flat(), expected, "작은 묶음도 선언을 포함한 전체 SourceFile을 보존해야 합니다.");
  assert.doesNotThrow(() => assertCompleteCoverage(expected, smallerGroups));
});

test("접근성 체크아웃은 화면·글꼴·브랜드 영상과 검증 소스를 보존한다", async () => {
  const workflow = parse(suiteSource("ci"));
  const job = workflow.jobs.a11y;
  const checkout = job.steps.find((step) => step.uses?.startsWith("actions/checkout@"));
  assert.equal(checkout.with.filter, "blob:none");
  assert.equal(checkout.with["sparse-checkout-cone-mode"], false);
  assert.equal(job["timeout-minutes"], 35);
  assert.equal(job["runs-on"], "ubuntu-24.04");
  for (const command of ["pnpm run test:a11y", "pnpm exec playwright test --config config/playwright/playwright.production-workflows.config.ts"]) {
    assert(job.steps.some((step) => step.run === command), command);
  }
  const retained = [
    "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", "patches/minimatch/index.js",
    "playwright.config.ts", "config/playwright/playwright.production-workflows.config.ts",
    "e2e/a11y-smoke.spec.ts", "e2e/production-workflows.spec.ts",
    "apps/web/src/editor.tsx", "apps/web/src/fixture.glb", "apps/api/package.json",
    "apps/web/public/fonts/text.woff2", "apps/web/public/brand/toonstudio-intro.mp4",
    "apps/web/public/brand/tool-clips/tool-production.mp4",
    "apps/web/public/brand/poster.webp", "apps/web/public/images/background.png",
    "apps/web/public/assets/texture.jpg", "apps/web/public/assets/studio/manifest.json",
    "apps/web/public/assets/3d/decoder.wasm", "apps/web/public/assets/studio/decoder.js",
    "apps/web/public/assets/3d/environments/refined-v6/thumbnails/classroom_art_studio.png",
    "apps/web/public/assets/studio/cc0-20260906/assets/polyhaven-background-wooden-lounge/background.webp",
    "apps/web/public/assets/studio/generated-backgrounds/gpt25-v1/daily/gpt25-bg-daily-bedroom-night-vertical-depth/background.png",
    "apps/web/public/assets/studio/generated-backgrounds/gpt25-v1/drama/gpt25-bg-drama-boardroom-vertical-depth/background.png",
    "apps/web/public/assets/studio/generated-backgrounds/gpt25-v1/sf/gpt25-bg-sf-research-lab-vertical-depth/background.png",
  ];
  const omitted = [
    "apps/web/public/model.vrm", "apps/web/public/assets/model.glb",
    "apps/web/public/assets/3d/textures/material.jpg",
    "apps/web/public/assets/studio/library/texture.png",
    "apps/web/public/assets/virtual-studio/world/texture.webp",
    "apps/web/public/assets/3d/environment.hdr",
  ];
  await assertSparseInputs(checkout.with["sparse-checkout"], retained, omitted);
});

async function assertSparseInputs(patterns, retained, omitted) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "studio-inputs-"));
  const git = (...args) => execFileSync("git", args, {
    cwd: directory, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: fixtureGitEnvironment(directory),
  }).trim();
  try {
    git("init", "--quiet");
    for (const file of [...retained, ...omitted]) {
      await fs.mkdir(path.dirname(path.join(directory, file)), { recursive: true });
      await fs.writeFile(path.join(directory, file), "fixture\n");
    }
    git("add", "--all");
    const tree = git("write-tree");
    git("config", "core.sparseCheckout", "true");
    git("config", "core.sparseCheckoutCone", "false");
    await fs.writeFile(path.join(directory, ".git/info/sparse-checkout"), patterns);
    git("read-tree", "-mu", tree);
    for (const file of retained) assert((await fs.stat(path.join(directory, file))).isFile(), file);
    for (const file of omitted) await assert.rejects(fs.access(path.join(directory, file)), { code: "ENOENT" });
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
}

test("원고 백업 동작만 변경해도 PR과 main 양쪽에서 Creative 선화 복원을 검사한다", async () => {
  const workflow = parse(suiteSource("creative-workspace"));
  for (const event of ["push", "pull_request"]) {
    assert.ok(workflow.on[event].paths.includes("e2e/helpers/studio-project-backup.ts"), event);
  }
});

test("Creative 화면은 실제 공간 배경 PNG만 최초 체크아웃하고 다른 대형 자산 제외를 유지한다", async () => {
  const workflow = parse(suiteSource("creative-workspace"));
  const checkout = workflow.jobs["creative-workspace"].steps.find((step) => step.uses?.startsWith("actions/checkout@"));
  assert.equal(checkout.with.filter, "blob:none");
  assert.equal(checkout.with["sparse-checkout-cone-mode"], false);
  const css = await fs.readFile(path.join(root, "apps/web/src/shared/components/workspace/workspace-appearance.css"), "utf8");
  const background = css.match(/:root\[data-campus-district="academy"\]\{[^\n]*--workspace-scene-art:url\('([^']+)'\)/u)?.[1];
  assert(background, "Creative 공간이 실제로 렌더링하는 배경 URL이 필요합니다.");
  const retained = ["scripts/creative-workspace-browser.mjs", `apps/web/public${background}`];
  const omitted = [
    `apps/web/public${background.replace("background.png", "other.png")}`,
    "apps/web/public/assets/studio/other/background.png",
    "apps/web/public/assets/studio/other/texture.webp",
    "apps/web/public/assets/3d/texture.png", "apps/web/public/scene.glb", "apps/web/public/avatar.vrm",
  ];
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "creative-checkout-"));
  const git = (...args) => execFileSync("git", args, {
    cwd: directory, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: fixtureGitEnvironment(directory),
  }).trim();
  try {
    git("init", "--quiet");
    for (const file of [...retained, ...omitted]) {
      await fs.mkdir(path.dirname(path.join(directory, file)), { recursive: true });
      await fs.writeFile(path.join(directory, file), "fixture\n");
    }
    git("add", "--all");
    const tree = git("write-tree");
    git("config", "core.sparseCheckout", "true");
    git("config", "core.sparseCheckoutCone", "false");
    await fs.writeFile(path.join(directory, ".git/info/sparse-checkout"), checkout.with["sparse-checkout"]);
    git("read-tree", "-mu", tree);
    for (const file of retained) assert((await fs.stat(path.join(directory, file))).isFile(), file);
    for (const file of omitted) await assert.rejects(fs.access(path.join(directory, file)), { code: "ENOENT" });
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("3D·캐릭터·기반 작업의 목록에는 중복과 동적 경로를 허용하지 않고 다른 작업에 전달하지 않는다", () => {
  for (const [name, shard, file] of [
    ["STUDIO_STAGE_PATHS", "studio-3d", "/apps/web/public/assets/3d/webtoon-scenes/mint-mobile.glb"],
    ["STUDIO_CHARACTER_PATHS", "studio-character", "/apps/web/public/vrm/Teddy.vrm"],
    ["STUDIO_FOUNDATION_PATHS", "studio-foundation", "/apps/web/public/assets/studio/samples/rain-letter-colour.webp"],
  ]) {
    const sample = [
      "    env:", `      ${name}: |-`, "        " + file,
      "    steps:", "      - name: 입력 확인", "        with:",
      "          sparse-checkout: |", "            /*", "            !/apps/web/public/assets/",
      `            \${{ matrix.shard == '${shard}' && env.${name} || '' }}`, "",
    ].join("\n");
    assert.deepEqual(sparsePatterns(sample, { shard }), ["/*", "!/apps/web/public/assets/", file]);
    assert.deepEqual(sparsePatterns(sample, { shard: "product" }), ["/*", "!/apps/web/public/assets/"]);
    for (const change of [
      sample.replace(file, file + "\n        " + file),
      sample.replace(file, "${{ inputs.extra }}"),
      sample.replace(shard, "product"),
      sample.replace(`env.${name}`, "env.OTHER_PATHS"),
    ]) assert.throws(() => sparsePatterns(change), { code: "ERR_ASSERTION" }, name);
  }
});

test("3D 인물 매니페스트는 공통 입력이고 실제 장면 모델과 미리보기는 3D 회귀와 세션 PR에서 복원한다", async () => {
  const manifest = "apps/web/public/vrm/toonstudio-hero-v1/manifest.json";
  // 파일 목록을 다시 쓰지 않고 각 회귀가 순회하는 원본·파생판·기기별 모델을 읽는다.
  const urls = JSON.parse(execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "--eval", `
    import { createRequire } from "node:module";
    const require = createRequire(import.meta.url);
    const base = "./apps/web/src/domains/creator/bg3d/";
    const { STUDIO_STAGE_ALL_ACTOR_ENTRIES } = require(base + "studio-stage-actor-catalog.ts");
    const { WORKSHOP_CAST, WORKSHOP_SCENE } = require(base + "studio-stage-workshop.ts");
    const { ATTRIBUTED_STAGE_MODELS } = require(base + "../contracts/studio-bg3d-attributed-props.ts");
    const { getStudioBg3dEnvironmentAsset } = require(base + "studio-bg3d-environment-catalog.ts");
    const {
      selectableStageLocations, STUDIO_STAGE_MESHY_PROP_PACK, STUDIO_STAGE_TRIPO_SET_PACK, STUDIO_STAGE_SELECTABLE_GENRE_STARTER_BUNDLES,
    } = require(base + "studio-stage-mcp-asset-packs.ts");
    const {
      WEBTOON_STAGE_CAST, WEBTOON_STAGE_PROPS, WEBTOON_STAGE_SCENES, webtoonStageModel,
    } = require(base + "studio-stage-webtoon-scenes.ts");
    const { WEBTOON_STAGE_FOLDER } = require(base + "studio-stage-illustrated-models.ts");
    const packs = [...STUDIO_STAGE_MESHY_PROP_PACK, ...STUDIO_STAGE_TRIPO_SET_PACK];
    const models = [...WEBTOON_STAGE_CAST, ...WEBTOON_STAGE_PROPS].flatMap((id) =>
      ["desktop", "mobile"].map((profile) => webtoonStageModel(id, profile)));
    const folder = WEBTOON_STAGE_FOLDER + "/";
    process.stdout.write(JSON.stringify([...new Set([
      ...[...STUDIO_STAGE_ALL_ACTOR_ENTRIES, ...packs, ...models].flatMap(({ assetUrl, thumbnailUrl }) =>
        [assetUrl, thumbnailUrl].filter(Boolean)),
      ...["ts-bg3d-hanok_market_courtyard-v6", "ts-bg3d-botanical_glasshouse-v1", "ts-bg3d-coastal_signal_station-v1"]
        .map(id => getStudioBg3dEnvironmentAsset(id).url),
      WORKSHOP_SCENE.thumbnailUrl,
      ...WORKSHOP_CAST.map(({ id }) => folder + "poses/" + id + ".webp"),
      ...ATTRIBUTED_STAGE_MODELS.map(({ id }) => getStudioBg3dEnvironmentAsset(id).url),
      ...STUDIO_STAGE_ALL_ACTOR_ENTRIES.filter(({ assetUrl }) => assetUrl.includes("/toonstudio-props/workshop/"))
        .map(({ assetUrl }) => assetUrl.replace(/\\.glb$/u, ".json")),
      folder + "webtoon-scene-manifest.json",
      ...WEBTOON_STAGE_CAST.flatMap((actor) => ["poses", "expressions"].map((kind) => folder + kind + "/" + actor + ".webp")),
      ...WEBTOON_STAGE_SCENES.flatMap(({ id }) => ["", "-set"].flatMap((suffix) => [
        folder + id + suffix + ".webp", folder + "previews/" + id + suffix + ".webp",
      ])),
      ...packs.map(({ id }) => folder + "catalog/" + id + ".webp"),
      ...selectableStageLocations("desktop").flatMap(({ id }) => [
        folder + "catalog/" + id + ".webp", folder + "previews/location-" + id + ".webp",
      ]),
      ...STUDIO_STAGE_SELECTABLE_GENRE_STARTER_BUNDLES.flatMap(({ id }) => [
        folder + "catalog/" + id + ".webp", folder + "previews/bundle-" + id + ".webp",
      ]),
    ])]));
  `], { cwd: root, encoding: "utf8", env: fixtureGitEnvironment(root) }));
  assert(urls.includes("/vrm/toonstudio-hero-v1/academy-female-blazer.vrm"));
  assert(urls.includes("/assets/3d/toonstudio-props/pottery-wheel.glb"));
  assert(urls.includes("/assets/3d/toonstudio-props/workshop/workshop-greeting.png"));
  assert(urls.includes("/assets/3d/toonstudio-props/workshop/pottery-mentor.json"));
  assert(urls.includes("/assets/3d/environments/refined-v6/hanok_market_courtyard.glb"));
  assert(urls.includes("/assets/3d/webtoon-scenes/mint-mobile.glb"));
  assert(urls.includes("/assets/3d/webtoon-scenes/riverside-promenade-desktop.glb"));
  assert(urls.includes("/assets/3d/webtoon-scenes/dahye-mobile.glb"));
  assert(urls.includes("/assets/3d/webtoon-scenes/poses/seoyun.webp"));
  assert(urls.includes("/assets/3d/webtoon-scenes/poses/pottery-mentor.webp"));
  assert(urls.includes("/assets/3d/webtoon-scenes/expressions/seoyun.webp"));
  assert(urls.includes("/assets/3d/webtoon-scenes/previews/window-call-set.webp"));
  assert(urls.includes("/assets/3d/webtoon-scenes/previews/bundle-noir-detective-nightshift.webp"));
  assert(urls.includes("/assets/3d/webtoon-scenes/previews/location-tripo-stage-detective-office.webp"));
  const files = urls.map((url) => `apps/web/public${url}`);
  assertTrackedDocumentInputs([manifest, ...files].map((file) => `/${file}`), { cwd: root });
  const unrelated = [
    "apps/web/public/vrm/toonstudio-hero-v1/unrelated.vrm",
    "apps/web/public/assets/3d/toonstudio-props/workshop/unrelated.zip",
    "apps/web/public/assets/3d/webtoon-scenes/unrelated-desktop.glb",
    "apps/web/public/assets/3d/webtoon-scenes/catalog/unrelated.glb",
    "apps/web/public/assets/3d/webtoon-scenes/previews/unrelated.glb",
    "apps/web/public/assets/3d/webtoon-scenes/poses/unrelated.glb",
  ];
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "studio-stage-checkout-"));
  const git = (...args) => execFileSync("git", args, {
    cwd: directory, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: fixtureGitEnvironment(directory),
  }).trim();
  try {
    git("init", "--quiet");
    for (const file of [manifest, ...files, ...unrelated]) {
      await fs.mkdir(path.dirname(path.join(directory, file)), { recursive: true });
      await fs.writeFile(path.join(directory, file), "fixture\n");
    }
    git("add", "--all");
    const tree = git("write-tree");
    git("config", "core.sparseCheckout", "true");
    git("config", "core.sparseCheckoutCone", "false");
    for (const [workflow, job, options] of [
      ["ci", "lint"], ["ci", "typecheck"], ["ci", "static", { shard: "studio-3d" }],
      ["studio-mesh-sync-repair", "application-typecheck"],
      ["studio-exhaustive-regressions", "studio-exhaustive-regressions-focused"], ["studio-exhaustive-regressions", "followup"],
      ["toonstudio-session-goals", "focused-validation", { eventName: "pull_request" }],
      ["toonstudio-session-goals", "focused-validation", { eventName: "workflow_dispatch" }],
    ]) {
      const source = suiteSource(workflow);
      const start = source.indexOf(`\n  ${job}:\n`);
      assert(start >= 0, `${workflow}: ${job} 작업이 필요합니다.`);
      const [block] = source.slice(start + 1).split(/\n {2}[\w-]+:\n/u, 1);
      const patterns = sparsePatterns(block, options);
      if (options) {
        const config = parse(source).jobs[job];
        const checkout = config.steps.find((step) => step.uses?.startsWith("actions/checkout@"));
        assert.ok(checkout.with["sparse-checkout"].length < 21_000, `${job}: 최초 체크아웃 조건식이 너무 깁니다.`);
        for (const file of config.env.STUDIO_STAGE_PATHS.split("\n")) {
          assert.equal(patterns.includes(file), options.eventName !== "workflow_dispatch", `${job}: 3D 조건부 입력 ${file}`);
        }
      }
      await fs.writeFile(path.join(directory, ".git/info/sparse-checkout"), `${patterns.join("\n")}\n`);
      git("read-tree", "-mu", tree);
      const restored = (file) => existsSync(path.join(directory, file));
      const lane = `${workflow}/${job} ${options?.eventName ?? ""}`;
      assert(restored(manifest), `${lane}: 정적 import 누락`);
      assert.deepEqual(unrelated.filter(restored), [], `${lane}: 무관한 모델을 받았습니다.`);
      if (options?.shard === "studio-3d" || options?.eventName === "pull_request") {
        assert.deepEqual(files.filter((file) => !restored(file)), [], `${lane}: 카탈로그 원본·미리보기 누락`);
      } else {
        // 수동 세션의 기존 VRM 검사에는 자체 원본과 썸네일이 필요하다.
        const excluded = options?.eventName === "workflow_dispatch"
          ? files.filter((file) =>
            file.startsWith("apps/web/public/assets/3d/webtoon-scenes/")
            || file.startsWith("apps/web/public/assets/3d/toonstudio-props/workshop/"))
          : files.filter((file) => /^apps\/web\/public\/(?:assets|vrm)\//u.test(file));
        assert.deepEqual(excluded.filter(restored), [], `${lane}: 불필요한 장면 입력입니다.`);
      }
    }
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("기반 회귀는 가상 작업실 VRM·검수 가구와 컷 불러오기 입력만 최초 체크아웃한다", async () => {
  const workflow = suiteSource("ci");
  const block = workflow.slice(workflow.indexOf("\n  static:\n"), workflow.indexOf("\n  serial:\n"));
  const patterns = sparsePatterns(block, { shard: "studio-character" });
  const foundationPatterns = sparsePatterns(block, { shard: "studio-foundation" });
  const scene = await fs.readFile(path.join(root, "apps/web/src/domains/creator/virtual-space/three/studio-virtual-space-three-scene.ts"), "utf8");
  const legacyCatalog = scene.match(/const LEGACY_STUDIO_THREE_VRM_URLS = \[([^\]]+)\] as const/u)?.[1];
  assert(legacyCatalog, "실제 씬의 기존 VRM 카탈로그가 필요합니다.");
  assert.match(scene, /\[\.\.\.STUDIO_THREE_HERO_VRM_URLS, \.\.\.LEGACY_STUDIO_THREE_VRM_URLS\]/u);
  const legacy = [...legacyCatalog.matchAll(/"(\/vrm\/[^"\n]+\.vrm)"/gu)].map((match) => match[1]);
  assert.equal(legacy.length, 9);
  const heroCatalog = await fs.readFile(path.join(root, "apps/web/src/domains/creator/vrm/studio-vrm-hero-catalog-entries.ts"), "utf8");
  assert.match(scene, /STUDIO_VRM_HERO_V1_SAMPLES\.map\(\(sample\) => sample\.url\)/u);
  assert.match(heroCatalog, /url: `\/vrm\/toonstudio-hero-v1\/\$\{spec\.archetypeId\}\.vrm`/u);
  const hero = [...heroCatalog.matchAll(/archetypeId: "([a-z-]+)",/gu)].map((match) => `/vrm/toonstudio-hero-v1/${match[1]}.vrm`);
  assert.equal(hero.length, 8);
  const furnitureSource = await fs.readFile(path.join(root,
    "apps/web/src/domains/creator/virtual-space/three/studio-virtual-space-three-generated-assets.ts"), "utf8");
  const furniture = [...furnitureSource.matchAll(/url: "(\/assets\/3d\/[^"\n]+\.glb)"/gu)].map(match => match[1]);
  assert.equal(new Set(furniture).size, 2);
  assert.equal(new Set([...hero, ...legacy]).size, 17);
  const models = [...hero, ...legacy, ...furniture].map((url) => `apps/web/public${url}`);
  const motionImages = ["apps/web/public/assets/studio/samples/rain-harbour-colour.webp",
    "apps/web/public/assets/studio/samples/rain-letter-colour.webp"];
  assertTrackedDocumentInputs([...models, ...motionImages].map((file) => `/${file}`), { cwd: root });
  for (const file of motionImages) assert(!sparsePatterns(block, { shard: "product" }).includes(`/${file}`), file);
  const omitted = ["apps/web/public/vrm/unrelated.vrm", "apps/web/public/vrm/toonstudio-hero-v1/unrelated.vrm",
    "apps/web/public/assets/3d/toonstudio-props/reviewed-v1/unrelated.glb",
    "apps/web/public/assets/studio/samples/unrelated.webp"];
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "foundation-vrm-checkout-"));
  const git = (...args) => execFileSync("git", args, {
    cwd: directory, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
    env: fixtureGitEnvironment(directory),
  }).trim();
  try {
    git("init", "--quiet");
    for (const file of [...models, ...motionImages, "apps/web/public/vrm/LICENSES.md", ...omitted]) {
      await fs.mkdir(path.dirname(path.join(directory, file)), { recursive: true });
      await fs.writeFile(path.join(directory, file), "fixture\n");
    }
    git("add", "--all");
    const tree = git("write-tree");
    git("config", "core.sparseCheckout", "true");
    git("config", "core.sparseCheckoutCone", "false");
    await fs.writeFile(path.join(directory, ".git/info/sparse-checkout"), `${patterns.join("\n")}\n`);
    git("read-tree", "-mu", tree);
    for (const file of [...models, "apps/web/public/vrm/LICENSES.md"]) assert((await fs.stat(path.join(directory, file))).isFile(), file);
    for (const file of [...motionImages, ...omitted]) await assert.rejects(fs.access(path.join(directory, file)), { code: "ENOENT" });
    await fs.writeFile(path.join(directory, ".git/info/sparse-checkout"), `${foundationPatterns.join("\n")}\n`);
    git("read-tree", "-mu", tree);
    for (const file of motionImages) assert((await fs.stat(path.join(directory, file))).isFile(), file);
    for (const file of omitted) await assert.rejects(fs.access(path.join(directory, file)), { code: "ENOENT" });
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("손등 구도 회귀가 직접 불러오는 VRM은 3D 최초 체크아웃에 포함된다", async () => {
  const workflow = suiteSource("ci");
  const block = workflow.slice(workflow.indexOf("\n  static:\n"), workflow.indexOf("\n  serial:\n"));
  const inputs = sparsePatterns(block, { shard: "studio-3d" });
  const source = await fs.readFile(path.join(root, "apps/web/src/domains/creator/bg3d/studio-stage-hand-view.test.ts"), "utf8");
  const cases = source.match(/it\.each\(\[([\s\S]*?)\]\)/u)?.[1] ?? "";
  const models = [...cases.matchAll(/\["([\w/-]+\.vrm)",\s*"[^"]+"\]/gu)].map((match) => `/apps/web/public/vrm/${match[1]}`);
  assert.equal(models.length, 3);
  assertTrackedDocumentInputs(models, { cwd: root });
  for (const model of models) assert(inputs.includes(model), `3D 실제 손등 구도 입력 누락: ${model}`);
});

test("회귀 묶음은 시험이 불러오는 캐릭터를 모두 내려받는다", async () => {
  // 저장소를 다 받은 곳에서는 통과하고 CI에서만 파일이 없어 실패하는 시험을 미리 찾는다.
  const workflow = suiteSource("ci");
  const block = workflow.slice(workflow.indexOf("\n  static:\n"), workflow.indexOf("\n  serial:\n"));
  const vrm = "apps/web/public/vrm/";
  const tracked = new Set(execFileSync("git", ["ls-files", "--", vrm], { cwd: root, encoding: "utf8" }).split("\n"));
  const loader = "/studio-vrm-bundled-character.test-fixture.ts";
  // 시험과 그 시험이 가져오는 도우미. 도우미가 정한 캐릭터도 시험이 읽는 입력이다.
  const sources = async (file, seen = new Map()) => {
    if (seen.has(file)) return seen;
    seen.set(file, await fs.readFile(path.join(root, file), "utf8"));
    for (const [, name] of seen.get(file).matchAll(/from "(\.[^"]+\.test-fixture)"/gu)) {
      const next = [".ts", ".tsx"].map((extension) => path.join(path.dirname(file), name + extension))
        .find((candidate) => existsSync(path.join(root, candidate)));
      if (next) await sources(next, seen);
    }
    return seen;
  };
  const missing = new Set();
  let readers = 0;
  for (const [shard, targets] of Object.entries(executionTargetsByShard())) {
    const received = new Set(sparsePatterns(block, { shard }));
    for (const test of resolveRequiredTargets(targets, { cwd: root })) {
      const read = await sources(test);
      if (![...read.keys()].some((file) => file.endsWith(loader))) continue;
      readers += 1;
      for (const [file, source] of read) {
        assert.doesNotMatch(source, /`[^`\n]*\$\{[^`\n]*\.vrm`/u, `${file}: 불러올 캐릭터의 파일 이름을 그대로 적어야 합니다.`);
        for (const [, name] of source.matchAll(/"([\w/-]+\.vrm)"/gu)) {
          if (tracked.has(vrm + name) && !received.has(`/${vrm}${name}`)) missing.add(`${shard}: ${name} (${file})`);
        }
      }
    }
  }
  assert(readers > 10, "공용 도우미로 캐릭터를 불러오는 시험을 찾지 못했습니다.");
  assert.deepEqual([...missing], [], "ci.yml의 최초 체크아웃 목록에 캐릭터를 더해야 합니다.");
});

test("실제 방 배치와 배경 회귀의 원본·썸네일·원장은 3D 최초 체크아웃에 포함된다", async () => {
  const workflow = suiteSource("ci");
  const block = workflow.slice(workflow.indexOf("\n  static:\n"), workflow.indexOf("\n  serial:\n"));
  const inputs = new Set(sparsePatterns(block, { shard: "studio-3d" }));
  const catalog = await fs.readFile(path.join(root, "apps/web/src/domains/creator/workspace/multi-object-layout.ts"), "utf8");
  const localModels = [...catalog.matchAll(/"(\/assets\/3d\/[^"\n]+\.glb)"/gu)]
    .map((match) => "/apps/web/public" + match[1])
    // 검수 보류 소품은 배치 카탈로그 시험이 읽지 않는다.
    .filter((file) => !/\/(?:potted_monstera|ramen_bowl)\.glb$/u.test(file));
  const hero = [
    "kr_modern_apartment_living", "kr_atelier_cafe_interior", "kr_highschool_classroom_corridor",
    "kr_school_rooftop_hero", "kr_seoul_alley_street_hero", "rofan_imperial_palace_hall_balcony",
  ].flatMap((slug) => [
    `/apps/web/public/assets/3d/environments/hero-v1/material-restored/${slug}.glb`,
    `/apps/web/public/assets/3d/environments/hero-v1/${slug}-mobile.glb`,
    `/apps/web/public/assets/3d/environments/hero-v1/thumbnails/${slug}.png`,
  ]);
  const fixtures = [...new Set([
    ...localModels, ...hero,
    "/apps/web/public/assets/3d/toonstudio-props/reviewed-v1/study-desk-desktop.glb",
    "/apps/web/public/assets/3d/toonstudio-props/reviewed-v1/study-desk-mobile.glb",
    "/apps/web/public/assets/3d/everyday_backpack.glb",
    "/apps/web/public/assets/3d/environments/expansion-v1/police_interview_room.glb",
    "/apps/web/public/assets/3d/environments/expansion-v2/fashion_boutique.glb",
    "/apps/web/public/assets/3d/environments/webtoon-v7/webtoon_rooftop_utility_platform.glb",
    "/apps/web/public/assets/3d/environments/webtoon-v7/webtoon_street_prop_pack.glb",
    "/apps/web/public/assets/3d/environments/refined-v6/seoul_subway_platform.glb",
    "/apps/web/public/assets/3d/environments/refined-v6/classroom_art_studio.glb",
    "/apps/web/public/assets/studio/cc0-20260906/manifest.json",
    "/apps/web/public/assets/3d/wearable-v5-manifest.json",
    "/apps/web/public/assets/3d/LICENSES.md",
    "/apps/web/public/assets/3d/refined-v8/LICENSES.md",
  ])];
  assert(localModels.length > 60, "실제 배치 카탈로그 원본을 발견하지 못했습니다.");
  assertTrackedDocumentInputs(fixtures, { cwd: root });
  assert.deepEqual(fixtures.filter(file => !inputs.has(file)), [], "3D 회귀의 실제 입력 누락");
});

test("방 배치 전체 카탈로그는 필수 전체 체크아웃 build에서 한 번만 검사한다", async () => {
  const workflow = suiteSource("ci");
  const block = workflow.slice(workflow.indexOf("\n  static:\n"), workflow.indexOf("\n  serial:\n"));
  const source = await fs.readFile(path.join(root, "apps/web/src/domains/creator/workspace/multi-object-layout.ts"), "utf8");
  const paths = [...new Set([...source.matchAll(/(?:modelUrl|thumbnailUrl):\s*"(\/assets\/[^"\n]+\.(?:glb|png|webp|svg))"/gu)]
    .map(match => "/apps/web/public" + match[1]))];
  const stage = new Set(sparsePatterns(block, { shard: "studio-3d" }));
  const foundation = new Set(sparsePatterns(block, { shard: "studio-foundation" }));
  assert(paths.length > 400, "실제 원본·썸네일 카탈로그를 발견하지 못했습니다.");
  assertTrackedDocumentInputs(paths, { cwd: root });
  const build = workflow.match(/^ {2}build:\n([\s\S]*?)(?=^ {2}[a-z][a-z-]*:\n|$(?![\s\S]))/mu)?.[1];
  assert.ok(build);
  assert.match(build, /uses: actions\/checkout@/u);
  assert.doesNotMatch(build, /sparse-checkout:/u);
  assert(!stage.has("/apps/web/public/assets/studio/cc0-20260906/assets/polyhaven-coffee-table-round-01/coffee_table_round_01.glb"));
  assert(!workflow.includes("STUDIO_STAGE_LAYOUT_PATHS"), "전체 카탈로그를 sparse 레인에서 다시 받지 않습니다.");
  assert(!foundation.has("/apps/web/public/assets/studio/cc0-20260906/assets/polyhaven-coffee-table-round-01/coffee_table_round_01.glb"));
  const target = "apps/web/src/domains/creator/workspace/multi-object-layout.test.ts";
  const execution = executionTargetsByShard();
  assert.equal(shardForTarget(target), "studio-3d");
  assert(readBuildJobTargets(workflow).includes(target));
  assert(Object.values(execution).every(targets => !targets.includes(target)), "필수 build 회귀의 static 중복 실행");
});

test("린트·타입·회귀 체크아웃은 정적 환경 JSON을 보존하고 퇴역한 mcp-free-v1 의존이 없음을 확인한다", async () => {
  const workflow = suiteSource("ci");
  const sessionWorkflow = suiteSource("toonstudio-session-goals");
  const imported = [
    "apps/web/public/assets/3d/environments/authored-v1/manifest.json",
    "apps/web/public/assets/3d/environments/hero-v1/material-restored/manifest.json",
    "apps/web/public/assets/3d/toonstudio-props/reviewed-v1/manifest.json",
    "apps/web/public/assets/3d/wearable-v5-manifest.json",
  ];
  const omitted = "apps/web/public/assets/3d/environments/authored-v1/models/fixture.glb";
  const catalogSource = await fs.readFile(path.join(root,
    "apps/web/src/domains/creator/bg3d/studio-bg3d-environment-catalog.ts"), "utf8");
  assert(catalogSource.includes("authored-v1/manifest.json"));
  const repairSource = await fs.readFile(path.join(root,
    "apps/web/src/domains/creator/bg3d/studio-bg3d-hero-material-repairs.ts"), "utf8");
  assert(repairSource.includes("hero-v1/material-restored/manifest.json"));
  const reviewedPropSource = await fs.readFile(path.join(root,
    "apps/web/src/domains/creator/bg3d/studio-bg3d-reviewed-prop-catalog.ts"), "utf8");
  assert(reviewedPropSource.includes("toonstudio-props/reviewed-v1/manifest.json"));
  const retiredTestSource = await fs.readFile(path.join(root,
    "apps/web/src/domains/creator/bg3d/studio-bg3d-environment-mcp-free.test.ts"), "utf8");
  assert(!retiredTestSource.includes('import mcpManifest from "../../../../public/assets/3d/environments/mcp-free-v1/manifest.json"'));
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "editing-harness-checkout-"));
  const git = (...args) => execFileSync("git", args, {
    cwd: directory, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
    env: fixtureGitEnvironment(directory),
  }).trim();
  try {
    git("init", "--quiet");
    for (const file of [...imported, omitted]) {
      await fs.mkdir(path.dirname(path.join(directory, file)), { recursive: true });
      await fs.writeFile(path.join(directory, file), "fixture\n");
    }
    git("add", "--all");
    const tree = git("write-tree");
    git("config", "core.sparseCheckout", "true");
    git("config", "core.sparseCheckoutCone", "false");
    for (const [job, options, source = workflow] of [
      ["lint"], ["typecheck"],
      ["static", { shard: "studio-editing" }], ["static", { shard: "studio-foundation" }],
      ["focused-validation", { eventName: "pull_request" }, sessionWorkflow],
      ["focused-validation", { eventName: "workflow_dispatch" }, sessionWorkflow],
    ]) {
      const start = source.indexOf(`\n  ${job}:\n`);
      assert(start >= 0, `${job}: 실제 검증 작업이 있어야 합니다.`);
      const [block] = source.slice(start + 1).split(/\n {2}[\w-]+:\n/u, 1);
      const patterns = sparsePatterns(block, options);
      await fs.writeFile(path.join(directory, ".git/info/sparse-checkout"), `${patterns.join("\n")}\n`);
      git("read-tree", "-mu", tree);
      for (const file of imported) assert((await fs.stat(path.join(directory, file))).isFile(), `${job}: ${file}`);
      await assert.rejects(fs.access(path.join(directory, omitted)), { code: "ENOENT" });
    }
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("ToonStudio 통합 검사는 Vitest 설정과 Vello 브라우저 모듈을 체크아웃한다", async () => {
  const workflow = parse(suiteSource("toonstudio-integration"));
  const checkout = workflow.jobs.validate.steps.find((step) => step.name === "Checkout focused source tree");
  assert(checkout, "통합 검증 체크아웃 단계가 있어야 합니다.");
  const directories = checkout.with["sparse-checkout"].trim().split("\n");
  for (const directory of ["apps/web/config", "crates/studio-engine-vello/pkg", "crates/studio-engine-vello/pkg-gpu"]) {
    assert(directories.includes(directory), directory);
  }
});

test("세션 목표 PR의 모션 컷 회귀는 실제 그림 입력만 최초 체크아웃한다", async () => {
  const workflow = suiteSource("toonstudio-session-goals");
  const source = await fs.readFile(path.join(root,
    "apps/web/src/domains/creator/motion-webtoon/MotionEpisodeHeader.test.tsx"), "utf8");
  const inputs = [...new Set([...source.matchAll(/\bsampleFile\("([^"\n]+\.webp)"\)/gu)]
    .map((match) => `apps/web/public/${match[1]}`))].sort();
  assert.deepEqual(inputs, [
    "apps/web/public/assets/studio/samples/rain-harbour-colour.webp",
    "apps/web/public/assets/studio/samples/rain-letter-colour.webp",
    "apps/web/public/brand/ink-tide/cuts/whale-sunset.webp",
    "apps/web/public/brand/ink-tide/scenes/devices-small.webp",
  ]);
  assertTrackedDocumentInputs(inputs.map((file) => `/${file}`), { cwd: root });
  const supplemental = inputs.filter((file) => file.startsWith("apps/web/public/assets/"));
  const alwaysIncluded = inputs.filter((file) => !supplemental.includes(file));
  const unrelated = [
    "apps/web/public/assets/studio/samples/rain-harbour-ink.webp",
    "apps/web/public/assets/studio/samples/reply-colour.webp",
  ];
  for (const eventName of ["pull_request", "workflow_dispatch"]) {
    const isPr = eventName === "pull_request";
    const patterns = sparsePatterns(workflow, { eventName });
    for (const file of supplemental) {
      assert.equal(patterns.includes(`/${file}`), isPr, `${eventName}: ${file}`);
    }
    await assertSparseInputs(`${patterns.join("\n")}\n`,
      isPr ? inputs : alwaysIncluded, isPr ? unrelated : [...unrelated, ...supplemental]);
  }
});

test("세션 목표 PR은 related 검사가 읽는 VRM·배경·가상 스튜디오 캐릭터 원본과 미리보기를 최초 체크아웃한다", async () => {
  const workflow = suiteSource("toonstudio-session-goals");
  const job = parse(workflow).jobs["focused-validation"];
  const checkout = job.steps.find((step) => step.uses?.startsWith("actions/checkout@"));
  assert.equal(checkout.with["persist-credentials"], false);
  assert.equal(checkout.with.filter, "blob:none");
  assert.equal(checkout.with["sparse-checkout-cone-mode"], false);
  assert(!workflow.includes("git sparse-checkout add"), "인증이 끝난 뒤 자산을 추가로 받으면 안 됩니다.");
  assert(job.steps.some((step) => step.run?.includes("pnpm exec vitest related")));

  // 별도 경로 목록을 복제하지 않고 digest 검사가 순회하는 실제 등록 모델을 사용한다.
  const catalog = JSON.parse(execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "--eval", `
    import { createRequire } from "node:module";
    const require = createRequire(import.meta.url);
    const { SAMPLE_VRMS, selectableSampleVrmUrl } = require("./apps/web/src/domains/creator/vrm/vrm-library.ts");
    const { STUDIO_VRM_HERO_V1_SAMPLES } = require("./apps/web/src/domains/creator/vrm/studio-vrm-hero-catalog-entries.ts");
    const { STUDIO_BG3D_HERO_V1_ENTRIES } = require("./apps/web/src/domains/creator/bg3d/studio-bg3d-hero-catalog-entries.ts");
    const { STUDIO_BG3D_HERO_V2_ENTRIES } = require("./apps/web/src/domains/creator/bg3d/studio-bg3d-hero-catalog-entries-bg3d.ts");
    const { potteryWheel } = require("./apps/web/src/domains/creator/bg3d/studio-bg3d-pottery-wheel.ts");
    const { listStudioObjectInsertItems } = require("./apps/web/src/domains/creator/workspace/object-insert-catalog.ts");
    process.stdout.write(JSON.stringify({
      models: SAMPLE_VRMS.map(({ id }) => selectableSampleVrmUrl(id)).filter(Boolean),
      hero: STUDIO_VRM_HERO_V1_SAMPLES.map(({ url }) => url),
      thumbnails: STUDIO_VRM_HERO_V1_SAMPLES.map(({ thumbnailUrl }) => thumbnailUrl),
      heroScenes: [
        ...STUDIO_BG3D_HERO_V1_ENTRIES.flatMap(({ desktopAsset, mobileAsset }) => [
          desktopAsset.url, mobileAsset.url, desktopAsset.thumbnailUrl,
        ]),
        ...STUDIO_BG3D_HERO_V2_ENTRIES.flatMap(({ desktopAsset, mobileAsset, freestyleSvg }) => [
          desktopAsset.url, mobileAsset.url, desktopAsset.thumbnailUrl, freestyleSvg.url,
        ]),
      ],
      attributedProp: [potteryWheel.url, potteryWheel.thumbnailUrl, potteryWheel.url.replace(/\\.glb$/u, ".json")],
      insertAssets: listStudioObjectInsertItems().flatMap(({ assetUrl, thumbnailUrl }) => [assetUrl, thumbnailUrl].filter(Boolean)),
    }));
  `], { cwd: root, encoding: "utf8", env: fixtureGitEnvironment(root) }));
  assert.equal(catalog.models.length, 117);
  assert.equal(new Set(catalog.models).size, 117);
  assert.equal(catalog.hero.length, 8);
  assert.equal(catalog.thumbnails.length, 8);

  // 식물·해안 검사는 PNG 다음 GLB도 읽고, 한강 쉼터 검사는 세 판의 GLB를 비교한다.
  const environments = await fs.readFile(path.join(root,
    "apps/web/src/domains/creator/bg3d/studio-bg3d-environment-catalog.ts"), "utf8");
  const backgrounds = [...environments.matchAll(/"(\/assets\/3d\/environments\/(?:glasshouse-v1|coast-v1|specimen-v1|boatyard-v1)\/[^"\n]+\.(?:glb|png))"/gu)]
    .map((match) => match[1]);
  assert.equal(backgrounds.length, 8);
  const pavilion = environments.match(/"(\/assets\/3d\/environments\/riverside-v2\/[^"\n]+\.glb)"/u)?.[1];
  assert(pavilion, "새 한강 쉼터의 실제 GLB 경로가 필요합니다.");
  backgrounds.push(pavilion);
  const insertPreviews = catalog.insertAssets.filter((url) =>
    url.startsWith("/assets/3d/environments/hero-v2/") || url.startsWith("/assets/studio/scene-template-previews/"));
  const props = execFileSync("git", ["ls-files", "--", ":(top,glob)apps/web/public/assets/3d/*.glb"],
    { cwd: root, encoding: "utf8", env: fixtureGitEnvironment(root) }).trim().split("\n")
    .map((file) => file.slice("apps/web/public".length));
  const clips = ["petal_hair_clip", "lunar_hair_clip", "ribbon_hair_clip"];
  assert.equal(props.length, 80 + clips.length);
  for (const clip of clips) assert(props.includes(`/assets/3d/${clip}.glb`));
  assert.equal(props.filter((url) => url.startsWith("/assets/3d/tripo_")).length, 12);
  // 물레의 원본과 검수 기록은 해시로 대조하고, 장면 서랍에는 같은 모델의 미리보기를 쓴다.
  assert.equal(new Set(catalog.attributedProp).size, 3);
  const propInputs = [...props, ...catalog.attributedProp, "/assets/3d/tripo-prop-manifest.json",
    "/assets/3d/hair-accessory-manifest.json", ...clips.map((clip) => `/assets/3d/${clip}.webp`)];
  const prOnly = [...catalog.hero, ...backgrounds, ...catalog.heroScenes, ...insertPreviews, ...propInputs];
  const officeBase = "apps/web/public/assets/virtual-studio";
  const officeFiles = execFileSync("git", ["ls-files", "--", `${officeBase}/office-cast-v2/`, `${officeBase}/toon-office-v1/characters/`],
    { cwd: root, encoding: "utf8", env: fixtureGitEnvironment(root) }).trim().split("\n");
  for (const file of ["office-cast-v2/artist-walk.png", "office-cast-v2/editor-work.webp",
    "toon-office-v1/characters/artist.webp", "toon-office-v1/characters/work/junseo.webp", "toon-office-v1/characters/preview/nia.webp"]) {
    assert(officeFiles.includes(`${officeBase}/${file}`), `캐릭터 자산 검증 입력 누락: ${file}`);
  }
  const retained = [
    ...[...new Set([...catalog.models, ...catalog.thumbnails, ...backgrounds, ...catalog.heroScenes, ...catalog.insertAssets, ...propInputs])]
      .map((url) => `apps/web/public${url}`),
    ...officeFiles,
  ];
  assertTrackedDocumentInputs(retained.map((file) => `/${file}`), { cwd: root });
  const omitted = [
    "apps/web/public/vrm/unrelated.vrm",
    "apps/web/public/vrm/toonstudio-hero-v1/unrelated.vrm",
    "apps/web/public/assets/3d/toonstudio-props/unrelated.glb",
    "apps/web/public/assets/3d/environments/glasshouse-v1/unrelated.glb",
    "apps/web/public/assets/3d/environments/glasshouse-v1/unrelated.png",
    "apps/web/public/assets/3d/environments/hero-v1/lineart/kr_atelier_cafe_interior-lineart.svg",
    "apps/web/public/assets/3d/environments/hero-v2/kr_modern_office_suite/manifest.json",
    "apps/web/public/assets/3d/environments/hero-v2/kr_modern_office_suite/contact_sheet.png",
    "apps/web/public/assets/unrelated/large.glb",
    `${officeBase}/toon-office-v1/objects/desk-artist.webp`,
    "artifacts/large.bin",
  ];
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "session-goals-checkout-"));
  const git = (...args) => execFileSync("git", args, {
    cwd: directory, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
    env: fixtureGitEnvironment(directory),
  }).trim();
  try {
    git("init", "--quiet");
    for (const file of [...retained, ...omitted]) {
      await fs.mkdir(path.dirname(path.join(directory, file)), { recursive: true });
      await fs.writeFile(path.join(directory, file), "fixture\n");
    }
    git("add", "--all");
    const tree = git("write-tree");
    git("config", "core.sparseCheckout", "true");
    git("config", "core.sparseCheckoutCone", "false");
    for (const eventName of ["pull_request", "workflow_dispatch"]) {
      const patterns = sparsePatterns(workflow, { eventName });
      await fs.writeFile(path.join(directory, ".git/info/sparse-checkout"), `${patterns.join("\n")}\n`);
      git("read-tree", "-mu", tree);
      if (eventName === "pull_request") {
        const missing = [];
        for (const file of retained) {
          try { await fs.access(path.join(directory, file)); } catch { missing.push(file); }
        }
        assert.deepEqual(missing, [], "PR related 검사가 읽는 정본을 최초 checkout에 포함해야 합니다.");
      } else {
        for (const file of officeFiles) await assert.rejects(fs.access(path.join(directory, file)), { code: "ENOENT" });
        for (const url of prOnly) {
          await assert.rejects(fs.access(path.join(directory, `apps/web/public${url}`)), { code: "ENOENT" });
        }
      }
      for (const file of omitted) await assert.rejects(fs.access(path.join(directory, file)), { code: "ENOENT" });
    }
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});
