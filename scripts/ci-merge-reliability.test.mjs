import { suiteSource } from "./lib/ci-suite-source.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { REQUIRED_CORE_GATES } from "./ci-core-gate.mjs";
import { SHARD_NAMES } from "./ci-core-regression-shards.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");
const root = fileURLToPath(new URL("../", import.meta.url));
const policy = join(root, "scripts/verify-pr-workflow-fanout.py");
const workflow = readFileSync(join(root, ".github/workflows/ci.yml"), "utf8");
const jobs = workflow.slice(workflow.indexOf("\njobs:\n") + 7).split(/(?=^ {2}[a-z][a-z0-9-]*:\n)/m);

function job(name) {
  const block = jobs.find((entry) => entry.startsWith(`  ${name}:\n`));
  assert.ok(block, `missing job: ${name}`);
  return block;
}

function runFanoutGuard(directory) {
  return spawnSync("python3", [policy, "--root", directory], {
    encoding: "utf8",
    timeout: 10_000,
  });
}

test("production workflow fanout policy passes before dependencies are installed", () => {
  const result = runFanoutGuard(root);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /22 product workflows/);
});

test("fanout guard rejects representative unsafe trigger changes", () => {
  // 통합 후 스위트별 필터는 `.github/ci/<domain>.suites.json`에, 동시성·이벤트 목록은 도메인 워크플로에 있다.
  const suitesFile = ".github/ci/character-merge-validation.suites.json";
  const domainFile = ".github/workflows/character-merge-validation.yml";
  const editSuite = (mutate) => (text) => {
    const suites = JSON.parse(text);
    mutate(suites["character-merge-validation"]);
    return `${JSON.stringify(suites, null, 2)}\n`;
  };
  const mutations = [
    ["missing synchronize (suite)", suitesFile, editSuite((suite) => {
      suite.pull_request.types = suite.pull_request.types.filter((type) => type !== "synchronize");
    })],
    ["missing synchronize (workflow)", domainFile, (text) => text.replace("opened, reopened, synchronize", "opened, reopened")],
    ["wildcard push", suitesFile, editSuite((suite) => { suite.push.branches = ["**"]; })],
    ["mismatched push paths", suitesFile, editSuite((suite) => { suite.push.paths = suite.push.paths.slice(1); })],
    ["missing self validation", suitesFile, editSuite((suite) => {
      suite.pull_request.paths = suite.pull_request.paths.filter((path) => path !== ".github/workflows/character-merge-validation.yml");
    })],
    ["shared cancellation", domainFile, (text) => text.replace(/ {2}group: .*/, "  group: all-ci")],
    ["disabled cancellation", domainFile, (text) => text.replace("cancel-in-progress: ${{ github.event_name == 'pull_request' }}", "cancel-in-progress: false")],
    ["main cancellation", domainFile, (text) => text.replace("cancel-in-progress: ${{ github.event_name == 'pull_request' }}", "cancel-in-progress: true")],
  ];

  for (const [label, file, mutate] of mutations) {
    const fixture = mkdtempSync(join(tmpdir(), "toon-ci-policy-"));
    try {
      cpSync(join(root, ".github"), join(fixture, ".github"), { recursive: true });
      const target = join(fixture, file);
      const original = readFileSync(target, "utf8");
      const modified = mutate(original);
      assert.notEqual(modified, original, `${label}: mutation must modify workflow`);
      writeFileSync(target, modified);
      const result = runFanoutGuard(fixture);
      assert.equal(result.status, 1, `${label}: ${result.stdout}${result.stderr}`);
      assert.match(result.stderr, /character-merge-validation\.yml/, label);
    } finally {
      rmSync(fixture, { recursive: true, force: true });
    }
  }

  const fixture = mkdtempSync(join(tmpdir(), "toon-ci-decoupled-"));
  try {
    cpSync(join(root, ".github"), join(fixture, ".github"), { recursive: true });
    const target = join(fixture, ".github/ci/studio-rendering.suites.json");
    const suites = JSON.parse(readFileSync(target, "utf8"));
    suites["studio-brush-filter-stability"].push = { branches: ["main"] };
    writeFileSync(target, `${JSON.stringify(suites, null, 2)}\n`);
    const result = runFanoutGuard(fixture);
    assert.equal(result.status, 1, `${result.stdout}${result.stderr}`);
    assert.match(result.stderr, /studio-brush-filter-stability\.yml/);
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
});

test("main core coalesces pending pushes while assisted UI and other event groups stay isolated", () => {
  const assisted = readFileSync(join(root, ".github/workflows/studio-assisted-production.yml"), "utf8");
  const coreDiscriminator = "${{ github.event_name == 'push' && (github.ref == 'refs/heads/main' && github.ref || format('{0}-{1}', github.ref, github.sha)) || github.event.pull_request.number || github.ref }}";
  const assistedDiscriminator = "${{ github.event_name == 'push' && format('{0}-{1}', github.ref, github.sha) || github.event.pull_request.number || github.ref }}";
  for (const [name, contents, prefix, discriminator] of [
    ["필수 CI", workflow, "core-v3-${{ github.event_name }}-", coreDiscriminator],
    ["재사용 UI 검증", assisted, "studio-assisted-production-${{ github.workflow }}-${{ github.event_name }}-", assistedDiscriminator],
  ]) {
    const concurrency = contents.split("\nconcurrency:\n")[1]?.split(/\n(?:env|jobs):\n/u)[0] ?? "";
    assert.equal(
      concurrency.match(/^ {2}group: (.+)$/mu)?.[1],
      `${prefix}${discriminator}`,
      `${name}: preserve exact event-specific groups and separate assisted push SHA`,
    );
    assert.equal(
      concurrency.match(/^ {2}cancel-in-progress: (.+)$/mu)?.[1],
      "${{ github.event_name == 'pull_request' }}",
      `${name}: 진행 중인 main·merge-group 검증을 취소하면 안 됩니다.`,
    );
  }
});

test("lint, typecheck and semantic regression shards are independent installed lanes", () => {
  const independentExpectations = [
    ["lint", "pnpm run lint:strict"],
    ["typecheck-coverage", "pnpm run typecheck:admin"],
    ["static", "node scripts/ci-core-regression-shards.mjs"],
  ];
  for (const [name, command] of independentExpectations) {
    const block = job(name);
    assert.ok(block.indexOf("pnpm install --frozen-lockfile") >= 0, `${name} must install`);
    assert.ok(block.indexOf(command) > block.indexOf("pnpm install --frozen-lockfile"));
    assert.doesNotMatch(block, /^ {4}needs:/m, `${name} must start independently`);
  }
  assert.match(job("typecheck"), /TOONSTUDIO_TSGO_PINNED_STABLE: '1'/u);
  const typecheckBlock = job("typecheck");
  assert.ok(typecheckBlock.indexOf("pnpm install --frozen-lockfile") >= 0, "typecheck must install");
  assert.ok(typecheckBlock.indexOf("pnpm run typecheck") > typecheckBlock.indexOf("pnpm install --frozen-lockfile"));
  assert.doesNotMatch(
    typecheckBlock,
    /^ {4}needs:/m,
    "typecheck must run independently in parallel with coverage",
  );
  assert.match(job("static"), /fail-fast: false/);
  for (const shard of SHARD_NAMES) assert.match(job("static"), new RegExp(`- ${shard}\\n`));
  assert.doesNotMatch(job("static"), /pnpm run lint:strict|pnpm run typecheck(?:\s|$)/);
});

test("build trusts typecheck and creates deployable artifacts only once", () => {
  const build = job("build");
  assert.match(build, /pnpm --filter @webtoon-nest\/api build/);
  assert.match(build, /pnpm run build:bundle/);
  assert.doesNotMatch(build, /pnpm run build(?!:)/);
  assert.match(build, /pnpm run check:studio-bundle/);
  assert.match(build, /test -s dist\/\.vite\/manifest\.json/);
});

test("required core runs on main PRs, pushes and merge groups without path skipping", () => {
  const events = workflow.split("\non:\n")[1].split("\npermissions:\n")[0];
  assert.match(events, / {2}pull_request:\n {4}branches: \[main\]/);
  assert.match(events, / {2}push:\n {4}branches: \[main\]/);
  assert.match(events, / {2}merge_group:/);
  assert.doesNotMatch(events, /paths(?:-ignore)?:|types:/);
  assert.doesNotMatch(workflow, /continue-on-error|CI_CORE_BYPASS/);
  assert.match(workflow, new RegExp(`needs: \\[${REQUIRED_CORE_GATES.join(", ")}\\]`));
});

test("preflight contracts run dependency-free and aggregate performs no setup", () => {
  const typecheck = job("typecheck");
  const contracts = typecheck.indexOf("node --test");
  const fanout = typecheck.indexOf("python3 scripts/verify-pr-workflow-fanout.py");
  const install = typecheck.indexOf("pnpm install --frozen-lockfile");
  assert.ok(contracts >= 0 && fanout > contracts && install > fanout);
  assert.match(typecheck, /scripts\/ci-core-regression-shards\.test\.mjs/);
  assert.match(typecheck, /filter: blob:none/);

  const core = job("core");
  assert.match(core, /if: \$\{\{ always\(\) && !cancelled\(\) \}\}/);
  assert.match(core, /CORE_RESULTS: \$\{\{ toJSON\(needs\) \}\}/);
  assert.doesNotMatch(core, /actions\/checkout|actions\/setup-node|pnpm/);

  const verify = job("verify");
  assert.match(verify, /if: \$\{\{ always\(\) && !cancelled\(\) \}\}/);
});

test("market delivery replaces stale runs without weakening its regressions", () => {
  const market = suiteSource("market-cc0-delivery");
  // 통합 도메인 워크플로: 같은 PR의 이전 head만 취소하고 main·수동 실행은 run_id별 그룹으로 보존한다.
  assert.match(market, /^ {2}group: \$\{\{ github\.workflow \}\}-\$\{\{ github\.event_name \}\}-\$\{\{ github\.event\.pull_request\.number \|\| github\.run_id \}\}$/mu);
  assert.match(market, /^ {2}cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}$/mu);
  assert.match(market, /run: node --import tsx scripts\/generate-market-cc0-catalog.mts --check/);
  assert.match(market, /pnpm exec vitest run/);
});
