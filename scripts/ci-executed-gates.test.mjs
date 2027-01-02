import { suiteSource } from "./lib/ci-suite-source.mjs";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { resolveRequiredCoreLane } from "./ci-assisted-production-contract.mjs";
import { REQUIRED_CORE_GATES } from "./ci-core-gate.mjs";
import { CORE_DATABASE_VITEST_TARGETS, SHARD_NAMES } from "./ci-core-regression-shards.mjs";
import { fixtureGitEnvironment, sparsePatterns } from "./ci-checkout-test-helpers.mjs";
import { assertStaticCheckoutInputContract, assertTrackedDocumentCheckoutContract } from "./ci-static-checkout-input-contract.mjs";
import { validateAdminQaTarget } from "./seed/admin-qa-seed.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");
const source = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
const productionIntegritySource = suiteSource("studio-production-integrity");
const requiredTargets = readFileSync(
  new URL("./ci-required-vitest-targets.txt", import.meta.url),
  "utf8",
).trim().split(/\r?\n/).filter(Boolean);
const repoRoot = fileURLToPath(new URL("../", import.meta.url));
const jobs = source.slice(source.indexOf("\njobs:\n") + 7).split(/(?=^ {2}[a-z][a-z0-9-]*:\n)/m);

function job(name) {
  const block = jobs.find((entry) => entry.startsWith(`  ${name}:\n`));
  assert.ok(block, `missing job: ${name}`);
  return block;
}

test("CI 최적화는 전체 시크릿 검사와 독립 DB 실행·릴리스 workspace를 유지한다", () => {
  const lint = job("lint");
  const secret = lint.split(/(?=^ {6}- )/mu).filter(step => step.startsWith("      - name: Secret scan\n"));
  assert.equal(secret.length, 1);
  assert.match(secret[0], /^ {8}run: pnpm run quality:secrets$/mu);
  assert.doesNotMatch(secret[0], /^ {8}if:/mu, "PR에서도 전체 검사를 생략하지 않습니다.");

  const diagnostic = readFileSync(new URL("../.github/workflows/full-test-diagnostic.yml", import.meta.url), "utf8");
  const bootstrap = diagnostic.split(/(?=^ {6}- )/mu).find(step => step.startsWith("      - name: Bootstrap a fresh disposable database with the runtime role boundary\n"));
  assert.ok(bootstrap);
  assert.doesNotMatch(bootstrap, /^ {8}if:/mu, "서로 다른 PostgreSQL 서비스가 초기 권한·스키마 없이 실행되면 안 됩니다.");
  assert.match(bootstrap, /bootstrap-empty-production-database\.mjs --execute --allow-loopback/u);
  const release = readFileSync(new URL("../.github/workflows/api-container-release.yml", import.meta.url), "utf8");
  assert.match(release, /^ {12}!\/tests\/\*\n {12}\/tests\/integration\/$/mu, "frozen workspace install에 참여하는 integration package는 보존해야 합니다.");
});

function parseVitestShellArguments(command) {
  const usesContinuation = /\\\r?\n/u.test(command);
  const args = [];
  let current = "";
  let quote = null;
  for (let index = 0; index < command.length; index += 1) {
    const ch = command[index];
    if (quote === "'") { if (ch === "'") quote = null; else current += ch; continue; }
    if (quote === '"') {
      if (ch === "\\" && index + 1 < command.length) current += command[++index];
      else if (ch === '"') quote = null;
      else current += ch;
      continue;
    }
    if (ch === "'" || ch === '"') { quote = ch; continue; }
    if (ch === "\\" && index + 1 < command.length) {
      const next = command[index + 1];
      if (next === "\n" || (next === "\r" && command[index + 2] === "\n")) {
        if (current) { args.push(current); current = ""; }
        index += next === "\r" ? 2 : 1;
        continue;
      }
      current += command[++index];
      continue;
    }
    if (ch === "\n" && usesContinuation) { if (current) args.push(current); return args; }
    if (/\s/u.test(ch)) { if (current) { args.push(current); current = ""; } continue; }
    if (ch === "#" && current === "") break;
    if (ch === ";" || ch === "|" || ch === "&") { if (current) args.push(current); return args; }
    current += ch;
  }
  if (current) args.push(current);
  return args;
}

function stripEnvPrefix(argv) {
  let index = 0;
  while (index < argv.length && /^[A-Za-z_][A-Za-z0-9_]*=/u.test(argv[index])) index += 1;
  if (argv[index] !== "env") return argv.slice(index);
  index += 1;
  while (index < argv.length) {
    const token = argv[index];
    if (token === "-u" || token === "--unset") { index += 2; continue; }
    if (token.startsWith("-") || /^[A-Za-z_][A-Za-z0-9_]*=/u.test(token)) { index += 1; continue; }
    break;
  }
  return argv.slice(index);
}

function splitShellCommands(script) {
  const commands = [];
  let argv = [];
  let current = "";
  let quote = null;
  const flushToken = () => { if (current) { argv.push(current); current = ""; } };
  const flushCommand = () => {
    flushToken();
    const normalized = stripEnvPrefix(argv);
    if (normalized.length > 0) commands.push(normalized);
    argv = [];
  };
  for (let index = 0; index < script.length; index += 1) {
    const ch = script[index];
    if (quote === "'") { if (ch === "'") quote = null; else current += ch; continue; }
    if (quote === '"') {
      if (ch === "\\" && index + 1 < script.length) current += script[++index];
      else if (ch === '"') quote = null;
      else current += ch;
      continue;
    }
    if (ch === "'" || ch === '"') { quote = ch; continue; }
    if (ch === "\\" && index + 1 < script.length) {
      const next = script[index + 1];
      if (next === "\n" || (next === "\r" && script[index + 2] === "\n")) {
        flushToken();
        index += next === "\r" ? 2 : 1;
        continue;
      }
      current += script[++index];
      continue;
    }
    if (ch === "#" && current === "") {
      while (index + 1 < script.length && script[index + 1] !== "\n") index += 1;
      continue;
    }
    if (ch === "\n" || ch === ";" || ch === "|" || ch === "&") {
      if ((ch === "|" || ch === "&") && script[index + 1] === ch) index += 1;
      flushCommand();
      continue;
    }
    if (/\s/u.test(ch)) { flushToken(); continue; }
    current += ch;
  }
  flushCommand();
  return commands;
}

function extractExecutableRunCommands(jobBlock) {
  const commands = [];
  for (const step of jobBlock.split(/(?=^ {6}- )/mu).slice(1)) {
    const lines = step.split(/\r?\n/u);
    for (let index = 0; index < lines.length; index += 1) {
      const match = lines[index].match(/^(?: {8}| {6}- +)run:[ \t]*(.*)$/u);
      if (!match) continue;
      const head = match[1].trim();
      if (/^[|>][+-]?$/u.test(head)) {
        const body = [];
        while (index + 1 < lines.length && (/^ {10}/u.test(lines[index + 1]) || lines[index + 1] === "")) {
          body.push(lines[++index].replace(/^ {10}/u, ""));
        }
        const script = head.startsWith(">") ? body.map((line) => line.trim()).filter(Boolean).join(" ") : body.join("\n");
        commands.push(...splitShellCommands(script));
      } else {
        const parts = [head];
        while (index + 1 < lines.length && /^ {10}/u.test(lines[index + 1])) parts.push(lines[++index].trim());
        commands.push(...splitShellCommands(parts.join(" ")));
      }
      break;
    }
  }
  return commands;
}

const REQUIRED_TYPECHECK_PREFLIGHT_CONTRACTS = [
  "scripts/ci-core-regression-shards.test.mjs",
  "scripts/ci-executed-gates.test.mjs",
  "scripts/lint-changed-policy.test.mjs",
  "scripts/run-core-vitest.test.mjs",
];

function assertTypecheckPreflightContract(typecheckBlock) {
  const commands = extractExecutableRunCommands(typecheckBlock);
  const isNodeTest = (args) => args[0] === "node" && args.includes("--test");
  const contractTestIdx = commands.findIndex(
    (args) => isNodeTest(args) && args.includes("scripts/ci-core-gate.test.mjs"),
  );
  const fanoutPolicyIdx = commands.findIndex(
    (args) => args[0] === "python3" && args[1] === "scripts/verify-pr-workflow-fanout.py",
  );
  const installIdx = commands.findIndex(
    (args) => args[0] === "pnpm" && args[1] === "install" && args.includes("--frozen-lockfile"),
  );
  assert.ok(contractTestIdx >= 0, "typecheck lane must execute CI contract tests");
  assert.ok(fanoutPolicyIdx > contractTestIdx, "fanout policy should follow the contract suite");
  assert.ok(installIdx > fanoutPolicyIdx, "dependency installation must follow dependency-free checks");
  const executedContracts = new Set(
    commands.slice(0, fanoutPolicyIdx).filter(isNodeTest).flatMap((args) => args.slice(1)),
  );
  for (const contract of REQUIRED_TYPECHECK_PREFLIGHT_CONTRACTS) {
    assert.ok(executedContracts.has(contract), `preflight is missing ${contract}`);
  }
}

function environmentCatalogInputs() {
  const catalog = readFileSync(join(repoRoot, "apps/web/src/domains/creator/bg3d/studio-bg3d-environment-catalog.ts"), "utf8");
  const inputs = [...catalog.matchAll(/from\s+"(?:\.\.\/)+public\/assets\/(3d\/environments\/[^"\n]+\.json)"/gu)]
    .map((match) => `apps/web/public/assets/${match[1]}`);
  assert.ok(inputs.length > 0, "실제 환경 카탈로그의 JSON 입력을 확인해야 합니다.");
  assert.equal(new Set(inputs).size, inputs.length, "환경 카탈로그 입력은 중복 없이 검증해야 합니다.");
  return inputs;
}

const requiredEnvironmentManifests = ["boatyard-v1", "coast-v1", "specimen-v1", "glasshouse-v1"]
  .map((pack) => `/apps/web/public/assets/3d/environments/${pack}/manifest.json`);

function assertUniqueEnvironmentManifests(patterns, label) {
  for (const manifest of requiredEnvironmentManifests) {
    assert.equal(patterns.filter((pattern) => pattern === manifest).length, 1,
      `${label}: 환경 manifest 선언은 정확히 한 개여야 합니다. 누락을 복원하거나 중복 선언을 제거하세요: ${manifest}`);
  }
}

function targetExists(target) {
  const absoluteTarget = join(repoRoot, target);
  if (existsSync(absoluteTarget)) return true;

  const directory = dirname(absoluteTarget);
  if (!existsSync(directory)) return false;
  const name = basename(target);
  if (!name.includes("*")) {
    return readdirSync(directory).some(
      (entry) => entry.startsWith(name) && /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(entry),
    );
  }

  const expression = new RegExp(
    `^${name
      .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
      .replaceAll("*", ".*")}$`,
  );
  return readdirSync(directory).some((entry) => expression.test(entry));
}

test("checkout 조건식 파서는 알려진 literal 이외의 실행식과 조건을 거부한다", () => {
  const block = (expression) => `          sparse-checkout: |\n            /*\n            ${expression}\n`;
  assert.throws(() => sparsePatterns(block("${{ fromJSON(inputs.paths) }}")), /지원하지 않는 checkout 조건식/u);
  assert.throws(() => sparsePatterns(block("${{ matrix.shard != 'product' && '/docs/' || '' }}")), /지원하지 않는 checkout 조건식/u);
  assert.deepEqual(sparsePatterns(block("${{ matrix.shard == 'studio-3d' && '/models/' || '' }}"), { shard: "studio-3d" }), ["/*", "/models/"]);
});

test("동시 수정에서 합쳐진 환경 manifest 중복과 누락을 실제 checkout 선언에서 거부한다", () => {
  const block = job("typecheck");
  for (const manifest of requiredEnvironmentManifests) {
    const declaration = `            ${manifest}\n`;
    assert.equal(block.split(declaration).length, 2, `변경 전 fixture에는 환경 manifest가 한 개 필요합니다: ${manifest}`);
    for (const count of [0, 2]) {
      const fixture = block.replace(declaration, declaration.repeat(count));
      assert.notEqual(fixture, block, "중복·누락 fixture는 실제 checkout 선언을 바꿔야 합니다.");
      assert.throws(() => assertUniqueEnvironmentManifests(sparsePatterns(fixture), "변경 fixture"), {
        code: "ERR_ASSERTION", actual: count, expected: 1,
      });
    }
  }
});

test("production integrity follows the real menu verifier and its CI bootstrap", () => {
  for (const path of [
    "scripts/verify-studio-menus.mts",
    "scripts/verify-studio-menus-ci.mjs",
    "apps/web/src/domains/creator/StudioBetaNoticeGate.tsx",
    "apps/web/src/domains/creator/workspace/beta-notice-storage.ts",
  ]) {
    assert.equal(
      productionIntegritySource.split(`      - '${path}'`).length - 1,
      2,
      `production integrity must run for pull requests and main pushes that change ${path}`,
    );
  }
  assert.ok(productionIntegritySource.includes(
    "      - name: Inspect actual production browser\n"
      + "        run: pnpm exec tsx scripts/verify-studio-menus-ci.mjs\n",
  ));
  assert.doesNotMatch(productionIntegritySource, /run: pnpm run verify:studio-menus/u);
  const finishingQualitySource = suiteSource("studio-finishing-quality");
  for (const workflow of [productionIntegritySource, finishingQualitySource]) {
    // 메뉴 검증기의 대기 로직이 도우미 파일로 나뉘어 있으므로, 도우미만 바뀌어도 브라우저 메뉴 검증이 돌아야 한다.
    for (const helper of ["scripts/lib/studio-verify-render-settle*", "scripts/lib/studio-shell-interactions.ts"]) {
      assert.equal(
        workflow.split(`      - '${helper}'`).length - 1,
        2,
        `${helper}를 바꾸는 PR과 main 푸시에서도 브라우저 메뉴 검증이 실행돼야 한다`,
      );
    }
    const start = workflow.indexOf("      - name: Verify canonical resize and offline rejection contracts\n");
    assert.ok(start >= 0, "브라우저 메뉴 검증에는 정본 변경과 오프라인 거절 검증이 필수다");
    const authorityStep = workflow.slice(start, workflow.indexOf("      - name: Build", start));
    assert.match(authorityStep, /run: \|\n {10}pnpm exec vitest run/u);
    for (const target of [
      "apps/web/src/domains/creator/offline/branch-merge/studio-offline-branch-runtime.test.ts",
      "apps/web/src/domains/creator/offline/branch-merge/studio-offline-host-integration.test.ts",
      "apps/web/src/domains/creator/studio-cuttoon-editor/studio-deferred-stroke-commit.test.ts",
      "scripts/verify-studio-menus.test.ts",
    ]) assert.ok(authorityStep.includes(target), `missing paired authority contract: ${target}`);
    assert.doesNotMatch(authorityStep, /continue-on-error|if:|\|\| true/u);
  }
});

test("core retains every mandatory quality lane without a bypass", () => {
  assert.doesNotMatch(source, /CI_CORE_BYPASS|continue-on-error|if:\s*\$\{\{\s*false/);
  assert.match(source, /permissions:\n {2}contents: read\n {2}pull-requests: read/);

  for (const name of REQUIRED_CORE_GATES) {
    const block = name === "typecheck" ? job(name) : resolveRequiredCoreLane(name, job(name));
    if (name === "vello") {
      assert.match(block, /cargo \+1\.97\.0 test --locked/);
      assert.match(block, /node scripts\/build-vello-artifacts\.mjs --check/);
      assert.doesNotMatch(block, /pnpm install/);
    } else {
      assert.match(block, /pnpm install --frozen-lockfile/);
    }
  }
  for (const upstream of ["typecheck-coverage"]) {
    const block = resolveRequiredCoreLane(upstream, job(upstream));
    assert.match(block, /pnpm install --frozen-lockfile/);
  }
  assert.doesNotMatch(job("typecheck"), /^ {4}needs:/mu);
  assert.match(job("core"), /^ {4}needs: \[.*\btypecheck-coverage\b.*\]$/mu);
  assert.doesNotMatch(source, /^ {2}typecheck-web-shard:$/mu);
  assert.match(job("typecheck-coverage"), /pnpm run typecheck:admin/u);
  assert.match(job("typecheck-coverage"), /pnpm run check:type-coverage/u);
  assert.match(job("typecheck"), /TOONSTUDIO_TSGO_PINNED_STABLE: '1'/u);
  const lint = job("lint");
  assert.match(lint, /node scripts\/lint-changed\.mjs --files-from=/);
  assert.match(lint, /--full-on-config/);
  assert.match(lint, /pnpm run lint:strict/);

  assert.match(job("typecheck"), /pnpm run typecheck\n/);
  assert.match(job("typecheck"), /pnpm run typecheck:cloudflare-realtime/);
  assert.ok(
    job("static").includes('node scripts/ci-core-regression-shards.mjs "${{ matrix.shard }}"'),
    "static lanes must execute their semantic shard",
  );
  assert.doesNotMatch(
    job("static"),
    /mapfile -t targets|pnpm exec vitest run/,
    "the matrix job must not duplicate the full regression portfolio in every shard",
  );
  for (const command of [
    "pnpm --filter @webtoon-nest/api build",
    "pnpm run build:bundle",
    "pnpm run check:studio-bundle",
    "test -s dist/.vite/manifest.json",
  ]) {
    assert.ok(job("build").includes(command), `missing build gate: ${command}`);
  }
  assert.doesNotMatch(job("build"), /pnpm run build(?!:)/, "web typecheck must not repeat in build");
  assert.ok(job("serial").includes("pnpm run test:perf"));
});

test("호스팅 full 검사와 Market의 SDK 정리는 실제 shell과 가짜 실행기로 경계·실패·입력 보존을 검증한다", () => {
  const stepName = "체크아웃 전 미사용 SDK 정리와 디스크 여유 확인";
  const removal = "sudo rm -rf -- /usr/local/lib/android/sdk /usr/share/dotnet/sdk";
  const market = suiteSource("market-cc0-delivery");
  const marketJob = market.slice(market.indexOf("\n  verify:\n"));
  const bodies = [];
  const blocks = [...["build", "a11y"].map((name) => [name, job(name)]), ["market verify", marketJob]];
  for (const [name, block] of blocks) {
    const step = block.split(/(?=^ {6}- )/mu).find((entry) => entry.startsWith(`      - name: ${stepName}\n`));
    assert.ok(step, `${name}: 체크아웃 전 공간 확보 단계 누락`);
    assert.match(block, /runs-on: ubuntu-24\.04/u);
    assert.match(step, /shell: bash/u);
    assert.ok(step.includes("TOONSTUDIO_CI_RUNNER_ENVIRONMENT: ${{ runner.environment }}"));
    assert.ok(step.includes("TOONSTUDIO_CI_RUNNER_OS: ${{ runner.os }}"));
    assert.ok(block.indexOf(step) < block.indexOf("uses: actions/checkout@"));
    if (name === "market verify") {
      assert.match(block, /uses: \.\/\.github\/actions\/setup-toonstudio/u);
    } else {
      assert.match(block, /uses: actions\/setup-node@[0-9a-f]{40}(?: # v7)?\n {8}with:\n {10}node-version: 24\n {10}cache: pnpm/u);
      assert.ok(block.includes("run: pnpm install --frozen-lockfile --prefer-offline"));
    }
    assert.doesNotMatch(block.replace(step, ""), /android|dotnet|sdkmanager|gradlew/u, "이 검사에는 제거 대상 SDK 소비자가 없어야 합니다.");
    const body = step.match(/^ {8}run: \|\n((?: {10}[^\n]*\n)+)/mu)?.[1].replace(/^ {10}/gmu, "");
    assert.ok(body);
    assert.equal(body.split(removal).length - 1, 1);
    assert.doesNotMatch(body, /continue-on-error|\|\| true|\/[^\s]*sudo|\brm\b(?! -rf -- \/usr\/local\/lib\/android\/sdk \/usr\/share\/dotnet\/sdk)/u);
    assert.ok(body.includes('workspace=$(cd "$GITHUB_WORKSPACE" && pwd -P)'));
    assert.ok(body.includes('"$workspace" == "$target/"*'));
    assert.ok(body.includes('"$target" == "$workspace/"*'));
    assert.doesNotMatch(body, /\bdu\b/u, "SDK 트리를 재귀 순회하지 않고 파일시스템 가용 블록·inode로 진단합니다.");
    assert.match(body, /df -P -B1 "\$workspace"/u);
    assert.match(body, /df -Pi "\$workspace"/u);
    assert.match(body, /available_bytes < 21474836480/u);
    bodies.push(body);
  }
  assert.equal(bodies.length, 3);
  assert.ok(bodies.every((body) => body === bodies[0]), "세 검사는 같은 안전 경계를 사용해야 합니다.");
  assert.equal(source.split(removal).length - 1, 2);
  assert.equal(market.split(removal).length - 1, 1);
  assert.ok(market.includes("node --import tsx scripts/generate-market-cc0-catalog.mts --check"));
  for (const target of ["studio-entry-redirect", "marketplace-catalog-open", "studio-host-architecture-ratchet", "studio-pixel-selection-scene-target", "studio-marketplace-cc0-catalog", "community-marketplace", "marketplace-deep-link", "studio-creator-pack-runtime", "StudioCommunityMarketplacePanel.race", "cc0-asset-delivery", "StudioCommunityMarketplacePanel", "MarketResourceDetailArticle"]) {
    assert.ok(market.includes(`${target}.test.`), `Market 필수 회귀 누락: ${target}`);
  }
  assert.match(market, /pnpm exec vitest run/u);
  assert.doesNotMatch(market, /continue-on-error|\|\| true/u);
  for (const name of ["static", "lint", "typecheck", "serial", "database"]) assert.ok(!job(name).includes(stepName));
  const root = realpathSync(mkdtempSync(join(tmpdir(), "hosted-sdk-cleanup-contract-")));
  const bin = join(root, "bin");
  const workspace = join(root, "workspace");
  const sudoLog = join(root, "sudo-calls");
  mkdirSync(bin);
  mkdirSync(workspace);
  const writeExecutable = (name, body) => writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  // PATH에는 이 세 가짜 실행기만 둔다. sudo는 인자를 기록한 뒤 종료하며 명령을 실행하지 않는다.
  writeExecutable("sudo", 'printf "%s\\0" "$@" >> "$FAKE_SUDO_LOG"\nprintf "\\n" >> "$FAKE_SUDO_LOG"\nexit "${FAKE_SUDO_EXIT:-0}"');
  writeExecutable("uname", 'printf "%s\\n" "${FAKE_KERNEL:-Linux}"');
  writeExecutable("df", 'if [ "$2" = "-B1" ]; then\n  if [ "${FAKE_DF_HEADER:-1}" = 1 ]; then printf "Filesystem 1-blocks Used Available Capacity Mounted\\n"; fi\n  printf "fixture 999999999999 0 %s 0%% /\\n" "$FAKE_AVAILABLE"\nelse\n  printf "Filesystem Inodes IUsed IFree IUse%% Mounted\\nfixture 100 1 99 1%% /\\n"\nfi');
  const sentinels = [".git/preserved", "apps/web/public/preserved.bin", "node_modules/preserved"];
  for (const file of sentinels) {
    mkdirSync(dirname(join(workspace, file)), { recursive: true });
    writeFileSync(join(workspace, file), `그대로 보존: ${file}\n`);
  }
  const before = sentinels.map((file) => readFileSync(join(workspace, file)));
  const environment = {
    PATH: bin, GITHUB_ACTIONS: "true", RUNNER_ENVIRONMENT: "github-hosted", RUNNER_OS: "Linux", ImageOS: "ubuntu24",
    TOONSTUDIO_CI_RUNNER_ENVIRONMENT: "github-hosted", TOONSTUDIO_CI_RUNNER_OS: "Linux",
    GITHUB_WORKSPACE: workspace, FAKE_AVAILABLE: "21474836480", FAKE_SUDO_LOG: sudoLog,
  };
  const mockStat = 'test() { if [[ "$#" == 2 && "$1" == -L ]]; then [[ -n "${FAKE_SYMLINK:-}" && "${FAKE_SYMLINK:-}" == "$2" ]]; return; fi; builtin test "$@"; }\n';
  const execute = (changes = {}, missing = []) => {
    if (existsSync(sudoLog)) rmSync(sudoLog);
    const env = { ...environment, ...changes };
    for (const key of missing) delete env[key];
    const result = spawnSync("/bin/bash", ["-c", mockStat + bodies[0]], { cwd: workspace, env, encoding: "utf8", timeout: 10_000 });
    const calls = existsSync(sudoLog) ? readFileSync(sudoLog, "utf8").trim().split("\n").map((line) => line.split("\0").filter(Boolean)) : [];
    for (let index = 0; index < sentinels.length; index += 1) {
      assert.deepEqual(readFileSync(join(workspace, sentinels[index])), before[index], `필수 입력 변경: ${sentinels[index]}`);
    }
    return { ...result, calls };
  };
  const expected = [["rm", "-rf", "--", "/usr/local/lib/android/sdk", "/usr/share/dotnet/sdk"]];
  try {
    const success = execute();
    assert.equal(success.status, 0, success.stderr);
    assert.deepEqual(success.calls, expected);
    const decimal = execute({ FAKE_AVAILABLE: "021474836480" });
    assert.equal(decimal.status, 0, decimal.stderr);
    assert.deepEqual(decimal.calls, expected, "앞자리 0이 있는 정수도 10진수로 해석해야 합니다.");
    for (const changes of [
      { RUNNER_OS: "macOS" }, { RUNNER_ENVIRONMENT: "self-hosted" }, { ImageOS: "ubuntu22" },
      { GITHUB_ACTIONS: "false" }, { FAKE_KERNEL: "Darwin" },
      { TOONSTUDIO_CI_RUNNER_OS: "macOS" }, { TOONSTUDIO_CI_RUNNER_ENVIRONMENT: "self-hosted" },
      { GITHUB_WORKSPACE: "/" }, { GITHUB_WORKSPACE: "relative/workspace" },
      { FAKE_SYMLINK: "/usr/local/lib/android" }, { FAKE_SYMLINK: workspace },
    ]) {
      const rejected = execute(changes);
      assert.notEqual(rejected.status, 0, JSON.stringify(changes));
      assert.deepEqual(rejected.calls, [], "환경·중첩·링크 거절 전에 sudo를 호출하면 안 됩니다.");
    }
    for (const key of ["GITHUB_ACTIONS", "RUNNER_ENVIRONMENT", "RUNNER_OS", "ImageOS", "GITHUB_WORKSPACE", "TOONSTUDIO_CI_RUNNER_ENVIRONMENT", "TOONSTUDIO_CI_RUNNER_OS"]) {
      const rejected = execute({}, [key]);
      assert.notEqual(rejected.status, 0, `필수 변수 누락: ${key}`);
      assert.deepEqual(rejected.calls, []);
    }
    const sudoFailure = execute({ FAKE_SUDO_EXIT: "23" });
    assert.equal(sudoFailure.status, 23, "정리 실패를 재시도하거나 성공으로 바꾸면 안 됩니다.");
    assert.deepEqual(sudoFailure.calls, expected);
    for (const value of ["invalid", "-1", "12.5", "9999999999999999999"]) {
      const invalid = execute({ FAKE_AVAILABLE: value });
      assert.notEqual(invalid.status, 0, `잘못된 df 정수: ${value}`);
      assert.deepEqual(invalid.calls, [], "측정값 검증 실패 전에 sudo를 호출하면 안 됩니다.");
    }
    const noHeader = execute({ FAKE_DF_HEADER: "0" });
    assert.notEqual(noHeader.status, 0);
    assert.deepEqual(noHeader.calls, []);
    const insufficient = execute({ FAKE_AVAILABLE: "21474836479" });
    assert.notEqual(insufficient.status, 0, "20 GiB보다 1바이트 부족하면 실패해야 합니다.");
    assert.deepEqual(insufficient.calls, expected);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("번들 Python 회귀는 foundation에서 고정 wheel을 준비하고 두 필수 패턴을 실패 없이 생략하지 않는다", () => {
  const steps = job("static").split(/(?=^ {6}- )/mu);
  const named = (name) => {
    const matches = steps.filter((step) => step.startsWith(`      - name: ${name}\n`));
    assert.equal(matches.length, 1, name);
    const condition = name === "번들 정규화·렌더 Python 회귀 검증"
      ? /^ {8}if: matrix\.shard == 'studio-foundation' && matrix\.part == 1$/mu
      : /^ {8}if: matrix\.shard == 'studio-foundation'$/mu;
    assert.match(matches[0], condition);
    assert.doesNotMatch(matches[0], /continue-on-error|\|\| true/u);
    return matches[0];
  };
  const setup = named("번들 Python 검증 환경 준비");
  const install = named("번들 Python 검증 의존성 설치");
  const tests = named("번들 정규화·렌더 Python 회귀 검증");
  assert.match(setup, /uses: actions\/setup-python@[0-9a-f]{40}(?: # v7)?\n {8}with:\n {10}python-version: '3\.12'/u);
  const requirementPath = "scripts/requirements-creator-bundle-verification.txt";
  const installCommand = `python -m pip install --only-binary=:all: --require-hashes -r ${requirementPath}`;
  assert.ok(install.includes(`        run: >-\n          ${installCommand}\n`));
  assert.equal(source.split(installCommand).length - 1, 1);
  const requirements = readFileSync(join(repoRoot, requirementPath), "utf8");
  assert.match(requirements, /^Pillow==13\.0\.0 \\$/mu);
  const hashes = [...requirements.matchAll(/--hash=sha256:([a-f0-9]{64})/gu)].map((match) => match[1]);
  assert.equal(hashes.length, 82);
  assert.equal(new Set(hashes).size, hashes.length);
  const patterns = ["test_creator_bundle*.py", "test_studio_asset_glb.py"];
  for (const pattern of patterns) {
    const command = `python -m unittest discover -s scripts/tests -p '${pattern}' -v`;
    assert.ok(tests.includes(command), pattern);
    assert.equal(source.split(command).length - 1, 1, pattern);
  }
  for (const target of ["test_creator_bundle_render_preparation.py", "test_creator_bundle_publication.py", "test_creator_bundle_renders.py", "test_creator_bundle_scenes.py", "test_studio_asset_glb.py"]) {
    assert.ok(existsSync(join(repoRoot, "scripts/tests", target)), target);
  }
  assert.ok(steps.indexOf(setup) < steps.indexOf(install) && steps.indexOf(install) < steps.indexOf(tests));
  assert.ok(job("static").indexOf(tests) < job("static").indexOf("Run semantic regression shard"));
  const run = tests.match(/^ {8}run: \|\n((?: {10}[^\n]*\n)+)/mu)?.[1].replace(/^ {10}/gmu, "");
  assert.ok(run?.startsWith("set -euo pipefail\n"));
  const scratch = mkdtempSync(join(tmpdir(), "bundle-python-ci-contract-"));
  const log = join(scratch, "calls.jsonl");
  try {
    writeFileSync(join(scratch, "python"), '#!/usr/bin/env node\nconst fs = require("node:fs");\nfs.appendFileSync(process.env.CALL_LOG, JSON.stringify(process.argv.slice(2)) + "\\n");\nif (process.env.FAIL_PATTERN && process.argv.includes(process.env.FAIL_PATTERN)) process.exit(7);\n', { mode: 0o755 });
    const env = { ...process.env, PATH: `${scratch}:${process.env.PATH}`, CALL_LOG: log, FAIL_PATTERN: "" };
    const result = spawnSync("bash", ["-c", run], { cwd: repoRoot, env, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    const calls = () => readFileSync(log, "utf8").trim().split("\n").map((line) => JSON.parse(line));
    const expected = patterns.map((pattern) => ["-m", "unittest", "discover", "-s", "scripts/tests", "-p", pattern, "-v"]);
    assert.deepEqual(calls(), expected);
    writeFileSync(log, "");
    const failed = spawnSync("bash", ["-c", run], { cwd: repoRoot, env: { ...env, FAIL_PATTERN: patterns[0] }, encoding: "utf8" });
    assert.equal(failed.status, 7);
    assert.deepEqual(calls(), [expected[0]], "첫 Python 회귀 실패는 다음 명령을 막아야 한다");
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

test("protected core aggregates every lane without another checkout", () => {
  assert.ok(job("core").includes(`needs: [${REQUIRED_CORE_GATES.join(", ")}]`));
  assert.ok(job("core").includes("if: ${{ always() && !cancelled() }}"));
  assert.ok(job("core").includes("CORE_RESULTS: ${{ toJSON(needs) }}"));
  for (const name of REQUIRED_CORE_GATES) {
    assert.ok(job("core").includes(`"${name}"`), `inline aggregate is missing ${name}`);
  }
  assert.doesNotMatch(job("core"), /actions\/checkout|pnpm install/);
  assert.ok(job("verify").includes("needs: core"));
  assert.ok(job("verify").includes('test "$CORE_RESULT" = success'));
});

test("admin 회귀는 bootstrap한 제한 runtime 역할을 실제 workspace DB suite에 전달한다", () => {
  const workflow = suiteSource("admin-hardening-regression");
  const steps = workflow.split(/(?=^ {6}- (?:name|uses):)/mu);
  const bootstrap = steps.find((step) => step.includes("name: Bootstrap disposable loopback QA database\n"));
  const regression = steps.find((step) => step.includes("name: Actual repository admin regression suite\n"));
  assert.ok(bootstrap && regression, "실제 bootstrap과 관리자 회귀 단계가 필요합니다.");
  assert.match(bootstrap, /--runtime-database-role "\$TEST_RUNTIME_DATABASE_ROLE"/u,
    "격리 DB bootstrap이 검증된 runtime 환경변수를 사용해야 합니다.");
  const bootstrapRole = bootstrap.match(/^ {10}TEST_RUNTIME_DATABASE_ROLE: ([a-z_][a-z0-9_]{0,62})$/mu)?.[1]
    ?? workflow.match(/^ {6}TEST_RUNTIME_DATABASE_ROLE: ([a-z_][a-z0-9_]{0,62})$/mu)?.[1];
  const runtimeRole = regression.match(/^ {10}ADMIN_WORKSPACE_TEST_RUNTIME_ROLE: ([a-z_][a-z0-9_]{0,62})$/mu)?.[1]
    ?? workflow.match(/^ {6}ADMIN_WORKSPACE_TEST_RUNTIME_ROLE: ([a-z_][a-z0-9_]{0,62})$/mu)?.[1];
  assert.ok(bootstrapRole, "격리 DB bootstrap이 제한 runtime 역할을 만들어야 합니다.");
  assert.equal(runtimeRole, bootstrapRole, "DB suite가 bootstrap에서 만든 역할로 RLS·권한을 검사해야 합니다.");
  const testUrl = workflow.match(/^ {6}TEST_DATABASE_URL: (\S+)$/mu)?.[1];
  assert.ok(testUrl);
  assert.notEqual(runtimeRole, new URL(testUrl).username, "runtime 역할은 DB 소유자와 달라야 합니다.");
  assert.match(regression, /pnpm exec vitest run apps\/admin-web\/src\/domains\/console apps\/web\/src\/domains\/admin apps\/api\/src\/modules\/admin/u);
  assert.doesNotMatch(regression, /continue-on-error|\|\| true/u);
});

test("admin 일회성 DB의 생성·연결·QA와 NestJS 격리 guard가 같은 안전한 대상을 사용한다", () => {
  const workflow = suiteSource("admin-hardening-regression");
  const databaseName = workflow.match(/^ {10}POSTGRES_DB: ([a-z0-9_]+)$/mu)?.[1];
  const health = workflow.match(/pg_isready -U ([a-z0-9_]+) -d ([a-z0-9_]+)/u);
  const urls = Object.fromEntries([...workflow.matchAll(/^\s+(DATABASE_URL|TEST_DATABASE_URL|MIGRATION_DATABASE_URL): (\S+)$/gmu)]
    .map((match) => [match[1], match[2]]));
  assert.ok(databaseName && health);
  assert.deepEqual(Object.keys(urls).sort(), ["DATABASE_URL", "MIGRATION_DATABASE_URL", "TEST_DATABASE_URL"]);
  assert.equal(health[2], databaseName);
  for (const url of Object.values(urls)) {
    const target = validateAdminQaTarget({ NODE_ENV: "test", DATABASE_URL: url,
      TEST_DATABASE_URL: url, TOONSPECTRUM_ADMIN_QA_SEED: "1" });
    assert.ok(["127.0.0.1", "[::1]"].includes(target.host));
    assert.equal(target.databaseName, databaseName);
    assert.equal(new URL(url).username, health[1]);
  }
  assert.equal(urls.DATABASE_URL, urls.TEST_DATABASE_URL);
  assert.equal(urls.MIGRATION_DATABASE_URL, urls.TEST_DATABASE_URL);
  assert.equal(validateAdminQaTarget({ NODE_ENV: "test", DATABASE_URL: urls.DATABASE_URL,
    TEST_DATABASE_URL: urls.TEST_DATABASE_URL, TOONSPECTRUM_ADMIN_QA_SEED: "1" }).databaseName, databaseName);
  const integration = readFileSync(new URL("../apps/api/src/modules/admin-nestjs-quality/admin-nestjs-quality.integration.test.ts", import.meta.url), "utf8");
  const requiredName = integration.match(/!\/([^\n]+)\/([a-z]+)\.test\(database\.databaseName\)/u);
  const forbiddenName = integration.match(/^\s*\|\| \/([^\n]+)\/([a-z]+)\.test\(database\.databaseName\)/mu);
  assert.ok(requiredName && forbiddenName, "실제 NestJS 테스트의 허용·금지 이름 guard를 그대로 확인해야 합니다.");
  const required = new RegExp(requiredName[1], requiredName[2]);
  const forbidden = new RegExp(forbiddenName[1], forbiddenName[2]);
  assert.equal(required.test(databaseName), true);
  assert.equal(forbidden.test(databaseName), false);
  assert.equal(required.test("toonspectrum_admin_qa"), false, "test 토큰 없는 기존 대상은 실제 guard를 통과하지 않습니다.");
  assert.equal(forbidden.test("toonspectrum_production_test"), true, "운영 이름은 test 토큰이 있어도 거절해야 합니다.");
});

test("review database invariants execute with real PostgreSQL and the accepted graph triggers", () => {
  const database = job("database");
  assert.match(database, /image: postgres:16-alpine/u);
  assert.match(database, /TEST_DATABASE_URL: postgresql:\/\/studio_review_test@127\.0\.0\.1:5432\/studio_review_integration/u);
  assert.match(database, /STUDIO_LIVE_POSTGRES_INTEGRATION_URL: postgresql:\/\/studio_review_test@127\.0\.0\.1:5432\/studio_review_integration/u);
  assert.match(database, /ADMIN_WORKSPACE_TEST_RUNTIME_ROLE: studio_workspace_ci_runtime/u);
  assert.match(database, /node scripts\/prepare-studio-review-test-db\.mjs/u);
  assert.match(database, /pnpm exec vitest run --no-file-parallelism/u);
  assert.match(database, /studio-review-voice-note\.integration\.test\.ts/u);

  const preparation = readFileSync(
    new URL("./prepare-studio-review-test-db.mjs", import.meta.url),
    "utf8",
  );
  assert.match(preparation, /process\.env\.ADMIN_WORKSPACE_TEST_RUNTIME_ROLE/u);
  assert.match(preparation, /NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS/u);
  assert(preparation.indexOf('assert.equal(tables.rows[0].count, 0') < preparation.indexOf('CREATE ROLE'), "runtime 생성 전에 빈 테스트 DB를 확인해야 합니다.");
  const migrationFiles = [...preparation.matchAll(/"(\d{4}_[a-z0-9_]+\.sql)"/gu)]
    .map((match) => match[1]);
  assert.ok(migrationFiles.includes("0087_studio_pinned_review_share.sql"));
  assert.ok(migrationFiles.includes("0088_studio_review_delivery.sql"));
  assert.ok(migrationFiles.includes("0090_studio_review_voice_note.sql"));
  assert.ok(migrationFiles.includes("0091_creator_work_publication_media.sql"));
  assert.ok(migrationFiles.includes("0116_studio_review_comment_pen_strokes.sql"));
  assert.ok(migrationFiles.includes("0121_studio_bg3d_six_pass_bundle.sql"));
  assert.ok(migrationFiles.includes("0131_studio_space_poll.sql"));
  assert.ok(migrationFiles.includes("0168_studio_pinned_review_decision.sql"));
  assert.match(preparation, /"studio_pinned_review_decision_immutable_update"/u);
  assert.match(preparation, /"studio_bg3d_revision_guard"/u);
  assert.match(preparation, /"studio_bg3d_artifact_guard"/u);
  assert.ok(!migrationFiles.includes("0084_studio_pinned_review_share.sql"));
  for (const migration of migrationFiles) {
    assert.ok(
      existsSync(join(repoRoot, "apps/api/src/platform/database/migrations", migration)),
      `Review DB preparation references a missing migration: ${migration}`,
    );
  }

  const commands = [...database.matchAll(/^ {10}pnpm exec vitest run --no-file-parallelism(?: \\)?\n(?: {10}[^\n]+\n)+/gmu)];
  assert.equal(commands.length, 2, "리뷰와 교실·첨부의 직렬 PostgreSQL 명령이 모두 필요합니다.");
  const databaseArguments = commands.flatMap(([command]) => parseVitestShellArguments(command));
  for (const suite of CORE_DATABASE_VITEST_TARGETS) {
    assert.equal(databaseArguments.filter((argument) => argument === suite).length, 1,
      `실제 DB suite는 보호된 실행 명령에서 정확히 한 번 실행해야 합니다: ${suite}`);
  }
  for (const suite of [
    "apps/api/src/modules/admin-nestjs-quality/admin-nestjs-quality.integration.test.ts",
    "apps/api/src/modules/admin-workspace/admin-workspace.integration.test.ts",
    "apps/api/src/modules/business-plan/business-plan.integration.test.ts",
    "apps/api/src/modules/creator/studio-scoped-producer-http.integration.test.ts",
    "apps/api/src/modules/creator/studio-scoped-write-rest.integration.test.ts",
    "apps/api/src/modules/production-collaboration/production-auth-http.integration.test.ts",
    "apps/api/src/modules/studio-project-graph/studio-review-capture-source-revision.integration.test.ts",
    "apps/api/src/modules/studio-project-graph/studio-review-pen-comment.integration.test.ts",
    "apps/api/src/modules/studio-project-graph/studio-space-poll.integration.test.ts",
  ]) {
    assert.ok(CORE_DATABASE_VITEST_TARGETS.includes(suite), `고정 원고·첨삭·실제 인증 DB 검증의 소유 누락: ${suite}`);
    assert.ok(databaseArguments.includes(suite), `보호된 실제 DB job의 검증 누락: ${suite}`);
  }
  assert.ok(REQUIRED_CORE_GATES.includes("database"), "database failures must block protected core");
});

test("관리자 전방 migration과 SQL 전용 이력 보호를 리뷰 DB 준비에 빠짐없이 연결한다", () => {
  const preparation = readFileSync(new URL("./prepare-studio-review-test-db.mjs", import.meta.url), "utf8");
  const migrationFiles = [...preparation.matchAll(/"(\d{4}_[a-z0-9_]+\.sql)"/gu)].map((match) => match[1]);
  const adminMigrations = readFileSync(new URL("./production-database-migrations.manifest", import.meta.url), "utf8")
    .trim().split(/\r?\n/u).map((entry) => basename(entry))
    .filter((name) => /^\d{4}_admin_/u.test(name) && Number(name.slice(0, 4)) >= 122);
  assert(adminMigrations.length > 0, "관리자 전방 migration 기준이 비어 있습니다.");
  assert.deepEqual(migrationFiles.filter((name) => adminMigrations.includes(name)), adminMigrations,
    "관리자 migration은 정본 manifest 순서대로 한 번씩 준비해야 합니다.");
  assert.equal(new Set(migrationFiles).size, migrationFiles.length, "준비 migration의 중복 실행을 금지합니다.");
  for (const migration of adminMigrations) {
    const sql = readFileSync(join(repoRoot, "apps/api/src/platform/database/migrations", migration), "utf8");
    for (const [, trigger] of sql.matchAll(/CREATE TRIGGER (admin_[a-z0-9_]+)/gu)) {
      assert(preparation.includes(`"${trigger}"`), `SQL 전용 관리자 이력 보호의 준비 검증 누락: ${trigger}`);
    }
  }
  assert.doesNotMatch(preparation, /DROP (?:TABLE|SCHEMA)|TRUNCATE\s+(?:TABLE\s+)?public\./iu,
    "리뷰 DB 준비는 기존 테이블이나 자료를 초기화하지 않습니다.");
});

test("mandatory lanes start independently and dependency-free contracts run first", () => {
  assert.doesNotMatch(source, /^ {2}preflight:\n/m);
  for (const name of ["lint", "typecheck", "typecheck-coverage", "static", "serial", "build"]) {
    assert.doesNotMatch(job(name), /^ {4}needs:/m, `${name} should start independently`);
  }
  const typecheck = job("typecheck");
  assertTypecheckPreflightContract(typecheck);

  for (const excludedPath of [
    "!/apps/web/public/assets/",
    "!/apps/web/public/vrm/",
    "!/artifacts/",
    "!/docs/",
    "!/tests/benchmarks/results/",
  ]) {
    assert.match(typecheck, new RegExp(excludedPath.replaceAll(".", "\\.")));
  }
  for (const requiredManifest of [
    "/apps/web/public/assets/3d/environments/refined-v6/manifest.json",
    "/apps/web/public/assets/3d/environments/expansion-v1/manifest.json",
    "/apps/web/public/assets/3d/environments/webtoon-v7/manifest.json",
    "/apps/web/public/assets/3d/environments/mcp-free-v1/manifest.json",
  ]) {
    assert.ok(typecheck.includes(requiredManifest), `typecheck checkout is missing ${requiredManifest}`);
  }
});
test("PR lint is scoped while push and merge validation stay repository-wide", () => {
  const lint = job("lint");
  assert.match(lint, /if: github\.event_name == 'pull_request'/);
  assert.match(lint, /pulls\/\$PR_NUMBER\/files\?per_page=100&page=\$page/);
  assert.match(lint, /node scripts\/lint-changed\.mjs --files-from=/);
  assert.match(lint, /--full-on-config/);
  assert.match(lint, /if: github\.event_name != 'pull_request'/);
  assert.match(lint, /run: pnpm run lint:strict/);
  assert.match(lint, /path: node_modules\/\.cache\/eslint\n/);
  for (const path of [
    "filter: blob:none",
    "!/apps/web/public/assets/",
    "/apps/web/public/assets/reference-rebuild/",
    "!/apps/web/public/vrm/",
  ]) {
    assert.ok(lint.includes(path), `lint sparse checkout is missing ${path}`);
  }
});

test("초기 checkout은 foundation의 실제 아트만 포함하고 다른 검사에서는 제외한다", () => {
  const world = "apps/web/public/assets/virtual-studio/world/default-world.json";
  const requiredArt = [
    // 필수 소품 회귀가 읽는 네 분류를 모두 복원하되 다른 스튜디오 자산은 제외한다.
    "apps/web/public/assets/studio/props/daily/webtoon_cafe_table_for_two.webp",
    "apps/web/public/assets/studio/props/school/webtoon_school_desk_study_cluster.webp",
    "apps/web/public/assets/studio/props/fantasy/webtoon_royal_letter_seal_cluster.webp",
    "apps/web/public/assets/studio/props/urban/webtoon_street_fixture_cluster.webp",
    "apps/web/public/assets/virtual-studio/production-v2/art-manifest.json",
    "apps/web/public/assets/virtual-studio/production-v2/master-central-lossless.webp",
    "apps/web/public/assets/virtual-studio/production-v2/player-pink-direction-down.png",
    "apps/web/public/assets/virtual-studio/production-v2/player-pink-walk-down.webp",
    "apps/web/public/assets/virtual-studio/living-world/art-manifest.json",
    "apps/web/public/assets/virtual-studio/living-world/master-clean-plate.webp",
    "apps/web/public/assets/virtual-studio/npc-cast-v1/art-manifest.json",
    "apps/web/public/assets/virtual-studio/npc-cast-v1/npc-concierge-direction-down.png",
    "apps/web/public/assets/virtual-studio/npc-cast-v1/npc-editor-state-review.png",
    "apps/web/public/assets/virtual-studio/npc-cast-v1/npc-atelier-state-draw.png",
    "apps/web/public/assets/virtual-studio/npc-cast-v1/npc-archivist-walk-up.png",
    "apps/web/public/assets/virtual-studio/npc-cast-v2/art-manifest.json",
    "apps/web/public/assets/virtual-studio/npc-cast-v2/npc-concierge-direction-down.png",
    "apps/web/public/assets/virtual-studio/npc-cast-v2/npc-editor-state-review.png",
    "apps/web/public/assets/virtual-studio/npc-cast-v2/npc-atelier-state-draw.png",
    "apps/web/public/assets/virtual-studio/npc-cast-v2/npc-archivist-walk-up.png",
    "apps/web/public/assets/virtual-studio/npc-cast-v3/art-manifest.json",
    "apps/web/public/assets/virtual-studio/npc-cast-v3/npc-concierge-direction-down.png",
    "apps/web/public/assets/virtual-studio/npc-cast-v3/npc-producer-state-review.png",
    "apps/web/public/assets/virtual-studio/npc-cast-v3/npc-artist-state-draw.png",
    "apps/web/public/assets/virtual-studio/npc-cast-v3/npc-host-walk-up.png",
    // 가상 스튜디오 근접 상호작용이 읽는 LPC 캐릭터 시트와 NPC 대화 초상화(매니페스트 단위 회귀가 읽는다).
    "apps/web/public/assets/virtual-studio/characters-lpc-v1/manifest.json",
    "apps/web/public/assets/virtual-studio/characters-lpc-v1/credits.json",
    "apps/web/public/assets/virtual-studio/portraits-v1/manifest.json",
    "apps/web/public/assets/virtual-studio/portraits-v1/npc-concierge.webp",
    "apps/web/public/assets/virtual-studio/art-v4-manifest.json",
    "apps/web/public/assets/virtual-studio/art-v4/world/sky-island.webp",
    "apps/web/public/assets/virtual-studio/art-v4/authoring/tile-atlas.webp",
    "apps/web/public/assets/virtual-studio/npc-cast-v4/npc-concierge-sheet.webp",
    "apps/web/public/assets/virtual-studio/style-packs/sky-island/npc-cast-v4/npc-concierge-walk-down.webp",
    "apps/web/public/assets/virtual-studio/style-packs/webtoon/tiles/world-base.webp",
    "apps/web/public/assets/virtual-studio/style-packs-v5/art-v5-manifest.json",
    "apps/web/public/assets/virtual-studio/style-packs-v5/sky-island/world/world-base.webp",
    "apps/web/public/assets/virtual-studio/style-packs-v5/retro/players/player-pink-walk-down.webp",
    "apps/web/public/assets/virtual-studio/style-packs-v5/neon/npcs/npc-concierge-direction-down.webp",
    "apps/web/public/assets/virtual-studio/living-town-v6/art-v6-manifest.json",
    "apps/web/public/assets/virtual-studio/living-town-v6/sky-island/path-overlay.webp",
    "apps/web/public/assets/virtual-studio/living-town-v6/retro/waterfall-sheet.webp",
    "apps/web/public/assets/virtual-studio/imagegen25-v7/manifest.json",
    "apps/web/public/assets/virtual-studio/imagegen25-v7/places/personal-atelier.webp",
    "apps/web/public/assets/virtual-studio/imagegen25-v7/backgrounds/sky.webp",
    "apps/web/public/assets/virtual-studio/imagegen25-v7/tiles/terrain-atlas.webp",
    ...["art-manifest.json", "sky.png", "forest.png", "coast.png", "city.png", "furniture.png", "terrain.png"]
      .map((file) => `apps/web/public/assets/virtual-studio/experience-v8/${file}`),
    ...["art-manifest.json", ...["campus-day", "campus-garden", "campus-social", "studio-tour"].flatMap((id) => [480, 1024].map((width) => `${id}-${width}.webp`))].map((file) => `apps/web/public/assets/virtual-studio/cinematic-v9/${file}`),
    "apps/web/public/assets/virtual-studio/world-v2/manifest.json",
    "apps/web/public/assets/virtual-studio/world-v2/tiles/limestone-native.png",
    "apps/web/public/assets/virtual-studio/world-v2/tiles/grass-native.png",
    "apps/web/public/assets/virtual-studio/world-v2/characters/pixel-maker/manifest.json",
    ...["down", "up", "left", "right"].map((direction) =>
      `apps/web/public/assets/virtual-studio/world-v2/characters/pixel-maker/walk-${direction}.png`),
    "apps/web/public/assets/virtual-studio/drawn-characters-v1/art-manifest.json",
    ...["gentle-window-rain.ogg", "window-rain.ogg", "provenance.json", "CC0-1.0.txt"].map((name) =>
      `apps/web/public/assets/virtual-studio/ambient-audio/${name}`),
    ...["pink", "silver", "dark", "purple"].flatMap((skin) =>
      ["walk-down", "walk-right", "walk-left", "walk-up", "sit", "wave"].map((state) =>
        `apps/web/public/assets/virtual-studio/drawn-characters-v1/player-${skin}-${state}.png`)),
  ];
  const unrelatedArt = [
    "apps/web/public/assets/studio/unrelated-pack/large-image.webp",
    "apps/web/public/assets/3d/environments/refined-v6/large-model.glb",
    "apps/web/public/assets/virtual-studio/unrelated-pack/large-image.png",
  ];
  const excluded = [...requiredArt, ...unrelatedArt];
  const staticJob = job("static");
  const characterPatterns = sparsePatterns(staticJob, { shard: "studio-character" });
  const foundationPatterns = sparsePatterns(staticJob, { shard: "studio-foundation" });
  for (const pattern of [
    "/apps/web/public/assets/virtual-studio/production-v2/",
    "/apps/web/public/assets/virtual-studio/living-world/",
    "/apps/web/public/assets/virtual-studio/drawn-characters-v1/",
    "/apps/web/public/assets/virtual-studio/ambient-audio/",
    "/apps/web/public/assets/virtual-studio/npc-cast-v1/",
    "/apps/web/public/assets/virtual-studio/npc-cast-v2/",
    "/apps/web/public/assets/virtual-studio/npc-cast-v3/",
    "/apps/web/public/assets/virtual-studio/npc-cast-v4/",
    "/apps/web/public/assets/virtual-studio/characters-lpc-v1/",
    "/apps/web/public/assets/virtual-studio/portraits-v1/",
    "/apps/web/public/assets/virtual-studio/art-v4/",
    "/apps/web/public/assets/virtual-studio/art-v4-manifest.json",
    "/apps/web/public/assets/virtual-studio/style-packs/",
    "/apps/web/public/assets/virtual-studio/style-packs-v5/",
    "/apps/web/public/assets/virtual-studio/living-town-v6/",
    "/apps/web/public/assets/virtual-studio/imagegen25-v7/",
    "/apps/web/public/assets/virtual-studio/experience-v8/",
    "/apps/web/public/assets/virtual-studio/cinematic-v9/",
    "/apps/web/public/assets/virtual-studio/world-v2/",
  ]) assert.ok(characterPatterns.includes(pattern), `초기 character 아트 누락: ${pattern}`);
  assert.ok(foundationPatterns.includes("/apps/web/public/assets/studio/props/"), "초기 foundation 기본 소품 누락");
  assert.doesNotMatch(staticJob, /git sparse-checkout add/u, "정적 입력은 인증이 살아 있는 최초 checkout에서 준비해야 합니다.");
  assert.ok(requiredTargets.includes("scripts/verify-virtual-studio-art-manifest.test.mjs"),
    "the full build art gate does not replace the existing foundation art regression target");
  const artTestScript = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8")).scripts["test:studio-virtual-art"];
  assert.match(artTestScript, /verify-virtual-studio-art\.test\.mjs/u,
    "the production art gate must execute the v3 NPC/style-pack integrity test");
  assert.match(artTestScript, /verify-virtual-studio-art-scripts\.test\.mjs/u,
    "the production art gate must execute the v4 generated campus and NPC integrity test");
  assert.match(artTestScript, /verify-virtual-studio-art-scripts-2\.test\.mjs/u,
    "the production art gate must execute the independent v5 RPG art integrity test");
  assert.match(artTestScript, /verify-virtual-studio-living-town\.test\.mjs/u,
    "the production art gate must execute the Image Generation 2.5-directed living town integrity test");
  assert.match(artTestScript, /verify-virtual-studio-imagegen25\.test\.mjs/u,
    "the production art gate must execute the Image Generation 2.5 place and environment integrity test");
  assert.match(artTestScript, /verify-virtual-studio-world-art\.test\.mjs/u,
    "원본 타일과 캐릭터의 무결성 검사를 실행해야 합니다.");
  const scratch = mkdtempSync(join(tmpdir(), "virtual-studio-ci-inputs-"));
  const git = (...args) => {
    const result = spawnSync("git", args, { cwd: scratch, env: fixtureGitEnvironment(scratch), encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
  };
  try {
    git("init", "--quiet");
    for (const file of [world, ...excluded, "package.json"]) {
      const path = join(scratch, file);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, "{}\n");
    }
    git("add", ".");
    git("-c", "user.name=Virtual Studio CI Test", "-c", "user.email=ci@example.invalid",
      "-c", "commit.gpgsign=false", "commit", "--quiet", "-m", "fixture");
    git("config", "core.sparseCheckout", "true");
    git("config", "core.sparseCheckoutCone", "false");
    for (const lane of ["lint", "typecheck", "static"]) {
      const checkout = sparsePatterns(job(lane));
      writeFileSync(join(scratch, ".git/info/sparse-checkout"), `${checkout.join("\n")}\n`);
      git("read-tree", "-mu", "HEAD");
      assert.ok(existsSync(join(scratch, world)), `${lane} must include imported world JSON`);
      for (const file of excluded) assert.equal(existsSync(join(scratch, file)), false,
        `${lane} must not download artwork/model binaries: ${file}`);
    }
    writeFileSync(join(scratch, ".git/info/sparse-checkout"), `${characterPatterns.join("\n")}\n`);
    git("read-tree", "-mu", "HEAD");
    for (const file of [world, ...requiredArt.filter((entry) => entry.includes("/virtual-studio/"))]) assert.ok(existsSync(join(scratch, file)),
      `character must retain virtual-space art test input: ${file}`);
    writeFileSync(join(scratch, ".git/info/sparse-checkout"), `${foundationPatterns.join("\n")}\n`);
    git("read-tree", "-mu", "HEAD");
    for (const file of [world, ...requiredArt.filter((entry) => entry.includes("/studio/props/"))]) assert.ok(existsSync(join(scratch, file)),
      `foundation must retain studio props art test input: ${file}`);
    for (const file of unrelatedArt) assert.equal(existsSync(join(scratch, file)), false,
      `foundation must still exclude unrelated artwork/models: ${file}`);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

test("product 초기 checkout은 문서 정본을 포함하고 대형 아트는 제외한다", () => {
  const patterns = sparsePatterns(job("static"), { shard: "product" });
  for (const path of [
    "/docs/",
    "/apps/web/public/assets/3d/outfits/README.md",
    "/apps/web/public/assets/studio/cc0-20260906/README.md",
    "/apps/web/public/assets/3d/LICENSES.md",
    "/apps/web/public/assets/3d/environments/expansion-v1/LICENSES.md",
    "/apps/web/public/assets/3d/environments/mcp-free-v1/LICENSES.md",
    "/apps/web/public/assets/3d/environments/authored-v1/LICENSES.md",
    "/apps/web/public/assets/3d/environments/refined-v6/LICENSES.md",
    "/apps/web/public/assets/3d/environments/webtoon-v7/LICENSES.md",
    "/apps/web/public/assets/3d/refined-v8/LICENSES.md",
    "/apps/web/public/vrm/LICENSES.md",
    "/tests/benchmarks/results/app-startup-perf.json",
    "/tests/benchmarks/results/i18n-fix.json",
  ]) assert.ok(patterns.includes(path), `초기 product 문서 누락: ${path}`);
  assert.doesNotMatch(job("static"), /Restore documentation authority for product regressions/u);
});

test("문서 없는 typecheck checkout도 Git 추적 정본을 확인하고 미추적 물리 파일은 거부한다", () => {
  assertTrackedDocumentCheckoutContract(job("typecheck"));
});

test("공통 scripts checkout은 Linux Chemy 골든과 selector를 다섯 shard와 preflight에 보존한다", () => {
  const inputs = [
    "scripts/lib/studio-chemy-pressure-baselines.ts",
    "scripts/fixtures/studio-chemy-v1-pressure/linux-x64/baseline.json",
    "scripts/fixtures/studio-chemy-v1-pressure/linux-x64/low.png",
    "scripts/fixtures/studio-chemy-v1-pressure/linux-x64/high.png",
  ];
  const tracked = spawnSync("git", ["ls-files", "--error-unmatch", "--",
    ...inputs.map((path) => `:(literal)${path}`)], {
    cwd: repoRoot, env: fixtureGitEnvironment(repoRoot), encoding: "utf8",
  });
  assert.equal(tracked.status, 0,
    `Linux Chemy 소비 입력이 Git 정본에 없습니다: ${tracked.error?.message ?? tracked.stderr}`);
  const payloads = inputs.map((path) => ({ path, bytes: readFileSync(join(repoRoot, path)) }));
  const root = mkdtempSync(join(tmpdir(), "core-shared-chemy-inputs-"));
  const env = fixtureGitEnvironment(root);
  const git = (...args) => {
    const result = spawnSync("git", args, { cwd: root, env, encoding: "utf8" });
    assert.equal(result.status, 0, result.error?.message ?? result.stderr);
    return result.stdout.trim();
  };
  const unrelatedAsset = "apps/web/public/assets/unrelated/large.bin";
  try {
    git("init", "--quiet");
    for (const { path, bytes } of payloads) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), bytes);
    }
    mkdirSync(dirname(join(root, unrelatedAsset)), { recursive: true });
    writeFileSync(join(root, unrelatedAsset), "무관한 대형 자산\n");
    writeFileSync(join(root, "package.json"), "{}\n");
    git("add", ".");
    const tree = git("write-tree");
    git("config", "core.sparseCheckout", "true");
    git("config", "core.sparseCheckoutCone", "false");
    const checkouts = [
      ...SHARD_NAMES.map((shard) => ({ label: shard, patterns: sparsePatterns(job("static"), { shard }) })),
      ...["typecheck", "lint"].map((name) => ({ label: name, patterns: sparsePatterns(job(name)) })),
    ];
    for (const { label, patterns } of checkouts) {
      writeFileSync(join(root, ".git/info/sparse-checkout"), `${patterns.join("\n")}\n`);
      git("read-tree", "-mu", tree);
      for (const { path, bytes } of payloads) {
        assert.ok(existsSync(join(root, path)), `${label}: Linux Chemy 소비 입력 누락 ${path}`);
        assert.deepEqual(readFileSync(join(root, path)), bytes, `${label}: Linux Chemy 소비 입력 변경 ${path}`);
      }
      assert.equal(existsSync(join(root, unrelatedAsset)), false, `${label}: 무관한 대형 자산을 복원하면 안 됩니다.`);
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("다섯 shard는 foundation 64개·character 실물 VRM 23개·hero 모델 공유·vibrant/Atelier·페이지 시각·문서 입력을 최초 checkout에서 정확히 보존한다", () => {
  assertStaticCheckoutInputContract(job("static"), repoRoot, job("typecheck"));
  const atelier = "        /apps/web/public/assets/atelier/\n";
  assert.equal(job("static").split(atelier).length, 2);
  const ownership = "studio-character' && env.STUDIO_CHARACTER_PATHS";
  for (const [from, to] of [[atelier, ""], [atelier, atelier.repeat(2)], [ownership, ownership.replace("character", "editing")]]) {
    assert.throws(() => assertStaticCheckoutInputContract(job("static").replace(from, to), repoRoot, job("typecheck")), { code: "ERR_ASSERTION" },
      "Atelier 선언의 누락·중복·다른 shard 소유를 거부해야 합니다.");
  }
  const expressions = "        /apps/web/public/assets/3d/webtoon-scenes/expressions/*.webp\n";
  assert.equal(job("static").split(expressions).length, 2);
  for (const replacement of ["", expressions.repeat(2), expressions.replace("expressions", "unexpected"), expressions.replace("*.webp", "*")]) {
    const altered = job("static").replace(expressions, replacement);
    assert.throws(() => assertStaticCheckoutInputContract(altered, repoRoot, job("typecheck")), { code: "ERR_ASSERTION" },
      "배역 표정 입력의 누락·중복·다른 경로·넓은 패턴을 거부해야 합니다.");
  }
  const foundationDocuments = [...job("static").matchAll(/\$\{\{ matrix\.shard == 'studio-foundation' && '(\/docs\/[^']+)' \|\| '' \}\}/gu)];
  assert.equal(foundationDocuments.length, 19, "foundation 문서 선언은 정확히 19개여야 합니다.");
});

test("필수 정적·lint·타입 checkout은 실제 3D import 메타데이터를 보존하고 모델 본문은 제외한다", () => {
  const checkouts = [
    ...SHARD_NAMES.map((shard) => ({ label: shard, patterns: sparsePatterns(job("static"), { shard }) })),
    ...["lint", "typecheck"].map((name) => ({ label: name, patterns: sparsePatterns(job(name)) })),
    { label: "mesh application typecheck", patterns: sparsePatterns(suiteSource("studio-mesh-sync-repair")) },
  ];
  for (const { label, patterns } of checkouts) assertUniqueEnvironmentManifests(patterns, label);
  const manifests = [...new Set([
    ...["refined-v6", "expansion-v1", "webtoon-v7"].map((pack) => `apps/web/public/assets/3d/environments/${pack}/manifest.json`),
    ...environmentCatalogInputs(),
  ])];
  const stageOwnedModel = "apps/web/public/assets/3d/environments/webtoon-v7/webtoon_rooftop_utility_platform.glb";
  const models = [...new Set([
    ...["refined-v6/hospital_reception.glb", "expansion-v1/library_reading_room.glb", "webtoon-v7/webtoon_rooftop_utility_platform.glb", "webtoon-v7/unrelated-model.glb", "unrelated/large.glb"].map((file) => `apps/web/public/assets/3d/environments/${file}`),
    ...["boatyard-v1", "coast-v1", "specimen-v1", "glasshouse-v1"].map((pack) => `apps/web/public/assets/3d/environments/${pack}/unrelated-model.glb`),
  ])];
  const scratch = mkdtempSync(join(tmpdir(), "core-3d-manifests-"));
  const git = (...args) => {
    const result = spawnSync("git", args, { cwd: scratch, env: fixtureGitEnvironment(scratch), encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
  };
  try {
    git("init", "--quiet");
    for (const file of [...manifests, ...models, "package.json"]) { mkdirSync(dirname(join(scratch, file)), { recursive: true }); writeFileSync(join(scratch, file), "{}\n"); }
    git("add", ".");
    git("-c", "user.name=CI Test", "-c", "user.email=ci@example.invalid", "-c", "commit.gpgsign=false", "commit", "--quiet", "-m", "fixture");
    git("config", "core.sparseCheckout", "true"); git("config", "core.sparseCheckoutCone", "false");
    for (const { label, patterns } of checkouts) {
      writeFileSync(join(scratch, ".git/info/sparse-checkout"), `${patterns.join("\n")}\n`); git("read-tree", "-mu", "HEAD");
      for (const file of manifests) assert.ok(existsSync(join(scratch, file)), `${label}: missing 3D import: ${file}`);
      for (const file of models) {
        const expected = label === "studio-3d" && file === stageOwnedModel;
        assert.equal(existsSync(join(scratch, file)), expected, `${label}: unexpected binary presence: ${file}`);
      }
    }
  } finally { rmSync(scratch, { recursive: true, force: true }); }
});

test("번들 sparse checkout은 작은 manifest와 실제 회귀가 읽는 래스터만 복원한다", () => {
  const roots = ["studio/bundle-renders-v1", "studio/bundle-scenes-v1", "virtual-studio/bundle-decor-v1"];
  const prefix = "apps/web/public/assets/";
  const manifests = roots.map((root) => `${prefix}${root}/manifest.json`);
  const [renders, scenes, decor] = manifests.map((file) => JSON.parse(readFileSync(join(repoRoot, file), "utf8")));
  const rasters = [
    ...renders.assets.filter((asset) => typeof asset.sha256 === "string")
      .flatMap((asset) => [asset.path, asset.previewPath].map((path) => `${prefix}${roots[0]}/${path}`)),
    ...scenes.assets.flatMap((asset) => [asset.src, asset.previewSrc].map((path) => `apps/web/public${path}`)),
    ...decor.assets.map((asset) => `${prefix}${roots[2]}/${asset.path}`),
  ];
  assert.equal(new Set(rasters).size, rasters.length);
  const metadata = ["3d/environments/bundle-v1/theme-packs.json", "virtual-studio/bundle-v1/manifest.json"].map((path) => prefix + path);
  const relatedOriginalInputs = [
    `${prefix}3d/environments/bundle-v1/theme-packs.e855c272c15db1f75a7a398c93f01c9ce6ff27342f2b10b2707e4daf9abe3ce4.json`,
    ...["Kate", "Erika", "Olivia", "Cyberpal"].map((id) => `apps/web/public/vrm/${id}.vrm`),
  ];
  for (const file of relatedOriginalInputs) assert.match(file,
    /^apps\/web\/public\/(?:assets\/3d\/environments\/bundle-v1\/theme-packs\.[a-f0-9]{64}\.json|vrm\/[A-Za-z]+\.vrm)$/u);

  for (const file of [...manifests, ...metadata, ...rasters]) {
    assert.match(file, /^apps\/web\/public\/assets\/[A-Za-z0-9_/-]+\.(?:json|webp)$/u,
      `임시 Git fixture 밖의 경로는 허용하지 않습니다: ${file}`);
  }
  const excluded = [...["studio/bundle-v2/private-model.glb", "studio/unrelated/large.webp", "3d/unrelated/model.glb", "3d/environments/bundle-v1/unrelated-large.glb"].map((path) => prefix + path), "apps/web/public/vrm/unrelated.vrm"];
  const requiredPatterns = roots.map((root) => `/${prefix}${root}/`);
  const foundationPatterns = sparsePatterns(job("static"), { shard: "studio-foundation" });
  const characterPatterns = sparsePatterns(job("static"), { shard: "studio-character" });
  for (const path of requiredPatterns) {
    assert.ok(foundationPatterns.includes(path), `초기 foundation 번들 본문 누락: ${path}`);
    if (path.includes("bundle-decor-v1")) assert.ok(characterPatterns.includes(path), `초기 character 장식 본문 누락: ${path}`);
  }
  const scratch = mkdtempSync(join(tmpdir(), "core-bundle-sparse-"));
  const git = (...args) => {
    const result = spawnSync("git", args, { cwd: scratch, env: fixtureGitEnvironment(scratch), encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
  };
  const apply = (block, context) => {
    const patterns = sparsePatterns(block, context);
    writeFileSync(join(scratch, ".git/info/sparse-checkout"), `${patterns.join("\n")}\n`);
    git("read-tree", "-mu", "HEAD");
  };
  try {
    git("init", "--quiet");
    for (const file of [...manifests, ...metadata, ...rasters, ...relatedOriginalInputs, ...excluded, "package.json"]) {
      mkdirSync(dirname(join(scratch, file)), { recursive: true }); writeFileSync(join(scratch, file), "fixture\n");
    }
    git("add", ".");
    git("-c", "user.name=CI Test", "-c", "user.email=ci@example.invalid", "-c", "commit.gpgsign=false", "commit", "--quiet", "-m", "fixture");
    git("config", "core.sparseCheckout", "true"); git("config", "core.sparseCheckoutCone", "false");
    for (const lane of ["lint", "typecheck", "static"]) {
      apply(job(lane));
      for (const file of manifests) assert.ok(existsSync(join(scratch, file)), `${lane}: manifest 누락 ${file}`);
      for (const file of rasters) assert.equal(existsSync(join(scratch, file)), false, `${lane}: 무관한 래스터 다운로드 ${file}`);
    }
    apply(job("static"), { shard: "studio-foundation" });
    for (const file of [...manifests, ...metadata, ...rasters]) assert.ok(existsSync(join(scratch, file)), `foundation 입력 누락 ${file}`);
    apply(job("static"), { shard: "studio-character" });
    for (const file of [...manifests, ...metadata, ...rasters.filter((entry) => entry.includes("bundle-decor-v1"))]) assert.ok(existsSync(join(scratch, file)), `character 번들 장식 입력 누락 ${file}`);
    const focused = suiteSource("toonstudio-session-goals");
    apply(focused);
    for (const file of [...rasters, ...relatedOriginalInputs]) assert.equal(existsSync(join(scratch, file)), false, `manual smoke의 불필요한 번들 본문 ${file}`);
    assert.doesNotMatch(focused, /git sparse-checkout add/u, "PR 본문도 인증 범위 안에서 최초 checkout해야 합니다.");
    apply(focused, { eventName: "pull_request" });
    for (const file of [...manifests, ...metadata, ...rasters, ...relatedOriginalInputs]) assert.ok(existsSync(join(scratch, file)), `related 테스트 입력 누락 ${file}`);
    for (const file of excluded) assert.equal(existsSync(join(scratch, file)), false, `무관한 모델·래스터 복원 ${file}`);
  } finally { rmSync(scratch, { recursive: true, force: true }); }
});

test("production build verifies Virtual Studio art after the single existing build", () => {
  const build = job("build");
  const buildAt = build.indexOf("pnpm run build:bundle");
  const testsAt = build.indexOf("pnpm run test:studio-virtual-art");
  const verificationAt = build.indexOf("pnpm run verify:studio-virtual-art");
  assert.ok(buildAt >= 0 && testsAt > buildAt && verificationAt > testsAt,
    "the protected build must run art regression tests and output integrity verification");
  assert.equal(build.split("pnpm run build:bundle").length - 1, 1);
  assert.doesNotMatch(build, /sparse-checkout:/u, "art verification needs the existing full build checkout");
});

test("PR caches restore without paying cache-save post steps", () => {
  for (const [name, cacheId] of [
    ["lint", "eslint-cache"],
    ["typecheck", "typescript-cache"],
  ]) {
    const block = job(name);
    assert.match(block, new RegExp(`id: ${cacheId}\\n\\s+uses: actions/cache/restore@[0-9a-f]{40}(?: # v\\d+)?`));
    assert.match(block, /uses: actions\/cache\/save@[0-9a-f]{40}(?: # v\d+)?/);
    assert.match(block, /if: github\.event_name == 'push' && github\.ref == 'refs\/heads\/main'/);
    assert.doesNotMatch(block, /uses: actions\/cache@/);
  }
});

test("the required Vitest manifest is sorted, unique, resolvable and executed once", () => {
  assert.deepEqual(requiredTargets, [...requiredTargets].sort());
  assert.equal(new Set(requiredTargets).size, requiredTargets.length);
  assert.ok(requiredTargets.length >= 160, "unexpected regression coverage shrink");
  for (const target of requiredTargets) {
    assert.ok(targetExists(target), `missing mandatory Vitest target: ${target}`);
  }
  assert.ok(
    job("static").includes('node scripts/ci-core-regression-shards.mjs "${{ matrix.shard }}"'),
  );
});

test("semantic regression lanes delegate ownership to the shard runner", () => {
  const block = job("static");
  const install = block.indexOf("pnpm install --frozen-lockfile");
  const runner = block.indexOf('node scripts/ci-core-regression-shards.mjs "${{ matrix.shard }}"');
  assert.ok(install >= 0 && runner > install);
  assert.equal(
    block.split("node scripts/ci-core-regression-shards.mjs").length - 1,
    1,
    "each matrix lane must invoke exactly one semantic shard runner",
  );
});

test("production visual audit and protected core share the Vitest policy suite", () => {
  const audit = suiteSource("studio-3d-production-visual-audit");
  assert.ok(audit.includes("      - name: Verify audit policy\n        run: pnpm exec vitest run scripts/lib/studio-3d-production-audit-policy.test.mjs\n"));
  assert.doesNotMatch(audit, /node\s+--test\s+scripts\/lib\/studio-3d-production-audit-policy\.test\.mjs/);
  assert.ok(requiredTargets.includes("scripts/lib/studio-3d-production-audit-policy.test.mjs"));
  assert.ok(
    job("static").includes('node scripts/ci-core-regression-shards.mjs "${{ matrix.shard }}"'),
  );
});
test("manual validation cannot cancel push validation and retries retain evidence", () => {
  assert.ok(source.includes(
    "group: core-v3-${{ github.event_name }}-${{ github.event_name == 'push' && (github.ref == 'refs/heads/main' && github.ref || format('{0}-{1}', github.ref, github.sha)) || github.event.pull_request.number || github.ref }}",
  ));
  assert.ok(job("serial").includes("name: core-serial-attempt-${{ github.run_attempt }}"));
  assert.ok(job("build").includes("name: core-build-attempt-${{ github.run_attempt }}"));
});

test("세션 검증은 샤드마다 한 번 설치하고 전체 빌드와 타입 검사는 core에 맡긴다", () => {
  const session = suiteSource("toonstudio-session-goals");
  const sessionJobs = session.slice(session.indexOf("\njobs:\n") + 7)
    .split(/(?=^ {2}[a-z][a-z0-9-]*:\n)/m)
    .filter((entry) => /^ {2}[a-z][a-z0-9-]*:\n/.test(entry));
  assert.equal(sessionJobs.length, 1);
  assert.equal(extractExecutableRunCommands(session).filter(([bin, command]) => bin === "pnpm" && command === "install").length, 1);
  assert.match(session, /filter: blob:none/);
  assert.match(session, /!\/apps\/web\/public\/assets\//);
  assert.match(session, /git diff --no-renames --name-only -z --diff-filter=ACMR "\$BASE_SHA" HEAD/);
  assert.match(session, /pnpm exec eslint --max-warnings=0 --no-warn-ignored/);
  assert.match(session, /pnpm exec vitest related/);
  assert.doesNotMatch(session, /lint:quick|pnpm (?:run )?build(?:\s|$)|pnpm exec tsc/);
});

test("변경 파일이 100개 이상인 PR만 연관 검사를 네 샤드로 나누고 수동 스모크는 한 번 실행한다", () => {
  const session = suiteSource("toonstudio-session-goals");
  assert.ok(session.includes([
    "    strategy:",
    "      fail-fast: false",
    "      matrix:",
    "        shard: ${{ fromJSON(github.event_name == 'pull_request' && github.event.pull_request.changed_files >= 100 && '[1,2,3,4]' || '[1]') }}",
  ].join("\n")));
  const steps = session.split(/(?=^ {6}- )/mu);
  const condition = (name) => steps.find((step) => step.startsWith(`      - name: ${name}\n`))?.match(/^ {8}if: (.+)$/mu)?.[1];
  assert.equal(condition("Restore focused lint cache"), "matrix.shard == 1");
  assert.equal(condition("Verify planned feature ownership and UI reachability"), "matrix.shard == 1");
  assert.equal(condition("Lint changed ToonStudio sources"), "github.event_name == 'pull_request' && matrix.shard == 1");
  assert.equal(condition("Collect changed ToonStudio sources"), "github.event_name == 'pull_request'");
  assert.equal(condition("Run tests related to changed ToonStudio sources"), "github.event_name == 'pull_request'");
  assert.equal(condition("Run manual focused smoke suite"), "github.event_name == 'workflow_dispatch'");
  const vitest = extractExecutableRunCommands(session).filter((args) => args[2] === "vitest");
  assert.deepEqual(vitest, [
    ["pnpm", "exec", "vitest", "related", "${files[@]}", "--run", "--pool=forks", "--maxWorkers=2",
      "--shard=${{ matrix.shard }}/${{ strategy.job-total }}", "--exclude", "**/vrm-library.test.ts"],
    ["pnpm", "exec", "vitest", "run",
      "apps/web/src/domains/creator/workspace/quick-task-workspaces.test.ts",
      "apps/web/src/domains/creator/studio-shell/StudioQuickStart.test.tsx",
      "apps/web/src/domains/creator/studio-shell/StudioProjectLibraryPage.test.tsx", "--pool=forks", "--maxWorkers=2"],
  ]);
});

test("PR 전체 이력의 filtered merge checkout은 추가 인증 없이 기준 tree와 현재 변경 경로를 읽는다", () => {
  const focused = suiteSource("toonstudio-session-goals");
  assert.ok(focused.includes("fetch-depth: ${{ github.event_name != 'pull_request' && 1 || 0 }}"));
  assert.match(focused, /persist-credentials: false/u);
  assert.doesNotMatch(focused, /git fetch/u, "인증이 끝난 뒤 원격에서 기준 커밋을 다시 받으면 안 됩니다.");
  const steps = focused.split(/(?=^ {6}- )/mu);
  const baseStep = steps.find((step) => step.startsWith("      - name: PR 기준 커밋 존재 확인\n"));
  const selector = steps.find((step) => step.startsWith("      - name: Collect changed ToonStudio sources\n"));
  assert.ok(baseStep && selector);
  assert.match(baseStep, /if: github\.event_name == 'pull_request'/u);
  assert.match(baseStep, /run: git cat-file -e "\$BASE_SHA\^\{commit\}"/u);
  for (const step of [baseStep, selector]) {
    assert.ok(step.includes("BASE_SHA: ${{ github.event.pull_request.base.sha }}"));
    assert.match(step, /GIT_NO_LAZY_FETCH: ['"]1['"]/u);
  }
  const command = selector.match(/^ {8}run: \|\n((?: {10}[^\n]*\n)+)/mu)?.[1].replace(/^ {10}/gmu, "");
  assert.ok(command);
  assert.match(command, /git diff --no-renames --name-only -z --diff-filter=ACMR "\$BASE_SHA" HEAD --/u);
  const root = mkdtempSync(join(tmpdir(), "focused-filtered-base-"));
  const repository = join(root, "remote");
  const workspace = join(root, "workspace");
  const env = fixtureGitEnvironment(root);
  const runGit = (cwd, args, extra = {}) => spawnSync("git", args, { cwd, env: { ...env, ...extra }, encoding: "utf8" });
  const git = (cwd, ...args) => {
    const result = runGit(cwd, args);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  const write = (file, body) => {
    mkdirSync(dirname(join(repository, file)), { recursive: true });
    writeFileSync(join(repository, file), body);
  };
  const identity = ["-c", "user.name=CI Fixture", "-c", "user.email=ci@example.invalid", "-c", "commit.gpgsign=false"];
  try {
    mkdirSync(repository);
    git(repository, "init", "--quiet", "-b", "main");
    git(repository, "config", "uploadpack.allowFilter", "true");
    write("apps/web/src/domains/fixture/rename-old.ts", "export const original = 1;\n".repeat(300));
    write("apps/web/src/domains/fixture/modified.ts", "export const version = 1;\n");
    write("apps/web/src/domains/fixture/deleted.ts", "export const removed = true;\n");
    write("apps/web/src/domains/fixture/unchanged.ts", "export const unchanged = true;\n");
    write("outside/ignored.ts", "export const outside = 1;\n");
    git(repository, "add", ".");
    git(repository, ...identity, "commit", "--quiet", "-m", "base");
    const baseSha = git(repository, "rev-parse", "HEAD");
    const baseTree = git(repository, "rev-parse", "HEAD^{tree}");
    const oldBlob = git(repository, "rev-parse", "HEAD:apps/web/src/domains/fixture/rename-old.ts");
    git(repository, "checkout", "--quiet", "-b", "feature");
    git(repository, "mv", "apps/web/src/domains/fixture/rename-old.ts", "apps/web/src/domains/fixture/rename-new.ts");
    write("apps/web/src/domains/fixture/rename-new.ts", `${"export const original = 1;\n".repeat(299)}export const original = 2;\n`);
    write("apps/web/src/domains/fixture/modified.ts", "export const version = 2;\n");
    write("apps/web/src/domains/fixture/new.ts", "export const added = true;\n");
    write("outside/ignored.ts", "export const outside = 2;\n");
    rmSync(join(repository, "apps/web/src/domains/fixture/deleted.ts"));
    git(repository, "add", "-A");
    git(repository, ...identity, "commit", "--quiet", "-m", "feature");
    git(repository, "checkout", "--quiet", "main");
    git(repository, ...identity, "merge", "--quiet", "--no-ff", "feature", "-m", "merge");
    git(root, "clone", "--quiet", "--filter=blob:none", "--no-checkout", `file://${repository}`, workspace);
    git(workspace, "remote", "set-url", "origin", `file://${join(root, "unavailable-remote")}`);
    const noFetch = { GIT_NO_LAZY_FETCH: "1" };
    assert.equal(runGit(workspace, ["cat-file", "-e", `${baseSha}^{commit}`], noFetch).status, 0);
    assert.equal(runGit(workspace, ["cat-file", "-e", baseTree], noFetch).status, 0);
    assert.notEqual(runGit(workspace, ["cat-file", "-e", oldBlob], noFetch).status, 0, "필터된 기준 원문 blob은 없어야 합니다.");
    const result = spawnSync("bash", ["-c", command], {
      cwd: workspace, env: { ...env, ...noFetch, BASE_SHA: baseSha, RUNNER_TEMP: root }, encoding: "utf8",
    });
    assert.equal(result.status, 0, result.stderr);
    const actual = readFileSync(join(root, "toonstudio-related-files"), "utf8").split("\0").filter(Boolean).sort();
    assert.deepEqual(actual, ["apps/web/src/domains/fixture/modified.ts", "apps/web/src/domains/fixture/new.ts", "apps/web/src/domains/fixture/rename-new.ts"]);
    assert.notEqual(runGit(workspace, ["cat-file", "-e", oldBlob], noFetch).status, 0, "경로 비교가 기준 원문을 내려받으면 안 됩니다.");
  } finally { rmSync(root, { recursive: true, force: true }); }
});
test("focused integration checks cannot collide with the protected core status", () => {
  const integration = suiteSource("toonstudio-integration");
  const start = integration.indexOf("\n  validate:\n");
  assert.ok(start >= 0, "missing focused integration validation job");
  const validation = integration.slice(start);
  const displayName = validation.match(/^ {4}name: (.+)$/m)?.[1];
  assert.ok(displayName, "integration checks must declare a namespaced display name");
  const tracks = ["core", "ui", "editor"];
  const checks = tracks.map((track) => displayName.replace("${{ matrix.track }}", track));
  assert.deepEqual(checks, tracks.map((track) => `ToonStudio integration / ${track}`));
  assert.equal(new Set(checks).size, tracks.length);
  assert.ok(checks.every((name) => name !== "core" && name !== "verify"));
  assert.match(job("core"), /^ {4}name: core$/m, "preserve protected merge gate");
  assert.match(
    validation,
    /run: bash scripts\/verify-toonstudio-integration\.sh "\$\{\{ matrix\.track \}\}"/,
  );
});

test("focused ToonStudio checkout includes imported metadata, validated artwork and fault evidence without unrelated inputs", () => {
  const workflow = suiteSource("toonstudio-session-goals");
  const patterns = sparsePatterns(workflow);
  for (const eventName of ["pull_request", "workflow_dispatch"]) {
    assertUniqueEnvironmentManifests(sparsePatterns(workflow, { eventName }), `focused ToonStudio ${eventName}`);
  }
  const manifests = [...new Set([
    ...["3d/environments/refined-v6/manifest.json", "3d/environments/expansion-v1/manifest.json", "3d/environments/webtoon-v7/manifest.json", "3d/environments/mcp-free-v1/manifest.json", "virtual-studio/world/default-world.json"].map((file) => `apps/web/public/assets/${file}`),
    ...environmentCatalogInputs(),
  ])];
  const validatedArt = [
    "world-v2/characters/pixel-maker/manifest.json",
    ...["down", "right", "left", "up"].map((direction) => `world-v2/characters/pixel-maker/walk-${direction}.png`),
    "style-packs-v5/art-v5-manifest.json",
    ...["sky-island", "webtoon", "pastel", "retro", "ink", "neon"]
      .map((style) => `style-packs-v5/${style}/npcs/npc-producer-walk-down.webp`),
    "cinematic-v9/art-manifest.json",
    ...["campus-day", "campus-garden", "campus-social", "studio-tour"].flatMap((id) => [480, 1024].map((width) => `cinematic-v9/${id}-${width}.webp`)),
    "experience-v8/art-manifest.json",
    "experience-v8/npc-art-manifest.json",
    "experience-v8/avatar-webtoon.png",
    "experience-v8/npc-concierge.png",
    "experience-v8/landmarks-pastel.png",
    "experience-v8/backdrop-neon-city.png",
  ].map((file) => `apps/web/public/assets/virtual-studio/${file}`);
  const requiredInputs = [...manifests, ...validatedArt, "apps/web/public/assets/3d/environments/bundle-v1/deploy-index.b90b58fd4c87e9fddb2e39a7f1cbeb75ce93f0bc19f4f1cc053ac696e55e377c.json"];
  const faultEvidence = "tests/benchmarks/results/runtime-fault-matrix.json";
  const unrelatedResult = "tests/benchmarks/results/unrelated-benchmark.json";
  const artwork = "apps/web/public/assets/3d/environments/unrelated-pack/large-model.glb";
  const scratch = mkdtempSync(join(tmpdir(), "toonstudio-focused-inputs-"));
  const git = (...args) => {
    const result = spawnSync("git", args, { cwd: scratch, env: fixtureGitEnvironment(scratch), encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
  };
  try {
    git("init", "--quiet");
    for (const file of [...requiredInputs, faultEvidence, unrelatedResult, artwork, "package.json"]) {
      mkdirSync(dirname(join(scratch, file)), { recursive: true });
      writeFileSync(join(scratch, file), "{}\n");
    }
    git("add", ".");
    git("-c", "user.name=CI Test", "-c", "user.email=ci@example.invalid", "-c", "commit.gpgsign=false", "commit", "--quiet", "-m", "fixture");
    git("config", "core.sparseCheckout", "true");
    git("config", "core.sparseCheckoutCone", "false");
    writeFileSync(join(scratch, ".git/info/sparse-checkout"), `${patterns.join("\n")}\n`);
    git("read-tree", "-mu", "HEAD");
    for (const file of [...requiredInputs, faultEvidence]) assert.ok(existsSync(join(scratch, file)), `missing import: ${file}`);
    assert.equal(existsSync(join(scratch, unrelatedResult)), false);
    assert.equal(existsSync(join(scratch, artwork)), false);
  } finally { rmSync(scratch, { recursive: true, force: true }); }
});

test("reference-project certification executes the real entrypoint and emits its receipt", () => {
  const workflow = suiteSource("studio-competitor-replacement-certification");
  assert.ok(workflow.includes("node scripts/verify-studio-reference-projects.mjs --run --receipt qa-results/studio-reference-projects/receipt.json"));
  assert.doesNotMatch(workflow, /pnpm run verify:studio-reference-projects\b/u);
  assert.ok(existsSync(join(repoRoot, "scripts/verify-studio-reference-projects.mjs")));
  assert.match(workflow, /path: qa-results\/studio-reference-projects/u);
  assert.doesNotMatch(workflow, /continue-on-error|--check\b/u);
});

test("focused session checkout retains every non-brand route-purpose image", () => {
  const focused = suiteSource("toonstudio-session-goals");
  const profiles = readFileSync(new URL("../apps/web/src/shared/lib/site-route-visual.ts", import.meta.url), "utf8");
  // ba385cf04부터 경로 배경은 /brand/route-ambient 세로 그림이다. /brand는 assets 제외 규칙 밖이라
  // 기본 "/*" 체크아웃에 들어가고, /assets 그림만 개별 경로로 고정해야 한다.
  const images = [...new Set([...profiles.matchAll(/image:\s*"(\/(?:assets|brand)\/[^"\n]+)"/gu)].map((match) => match[1]))];
  assert.ok(images.length >= 2, "route-purpose fixture must include both spatial and review artwork");
  assert.match(focused, /^\s*\/\*$/mu, "focused checkout must keep the default root pattern that carries /brand artwork");
  assert.doesNotMatch(focused, /^\s*!\/apps\/web\/public\/brand\//mu, "focused checkout must not exclude /brand artwork");
  for (const image of images) {
    const trackedPath = join("apps/web/public", image.slice(1));
    const tracked = spawnSync("git", ["ls-files", "--error-unmatch", "--", trackedPath], {
      cwd: repoRoot,
      encoding: "utf8",
    });
    assert.equal(
      tracked.status,
      0,
      `route-purpose artwork is missing from the repository: ${image}
${tracked.stderr}`,
    );
    if (!image.startsWith("/assets/")) continue;
    assert.ok(
      focused.includes(`/apps/web/public${image}`),
      `focused checkout omits actual route-purpose artwork: ${image}`,
    );
  }
});


test("full-suite health probes cannot race the target database's NOLOGIN bootstrap gate", () => {
  for (const name of ["full-test-diagnostic.yml"]) {
    const workflow = readFileSync(new URL(`../.github/workflows/${name}`, import.meta.url), "utf8");
    assert.match(workflow, /POSTGRES_DB: studio_full_integration/u);
    assert.match(workflow, /--health-cmd "pg_isready -U studio_full_test -d postgres"/u);
    assert.doesNotMatch(workflow, /--health-cmd [^\n]*-d studio_full_integration/u);
    assert.match(workflow, /node scripts\/bootstrap-empty-production-database\.mjs --execute --allow-loopback/u);
    assert.match(workflow, /node scripts\/run-full-test-ci\.mjs/u);
    assert.doesNotMatch(workflow, /continue-on-error/u);
  }
  const bootstrap = readFileSync(new URL("./bootstrap-empty-production-database.mjs", import.meta.url), "utf8");
  assert.ok(bootstrap.includes("database client raced the runtime login gate"));
  assert.ok(bootstrap.includes("ALTER ROLE %I NOLOGIN"));
});

test("Chromium caches follow the installed browser manifest without skipping runtime installation", () => {
  const character = readFileSync(new URL("../.github/workflows/character-merge-validation.yml", import.meta.url), "utf8");
  const key = "key: ${{ runner.os }}-${{ runner.arch }}-playwright-v2-${{ hashFiles('node_modules/.pnpm/playwright-core@*/node_modules/playwright-core/browsers.json') != '' && hashFiles('node_modules/.pnpm/playwright-core@*/node_modules/playwright-core/browsers.json', 'node_modules/.pnpm/playwright-core@*/node_modules/playwright-core/package.json') || hashFiles('pnpm-lock.yaml') }}";
  const core = job("a11y");
  const characterJobs = character.slice(character.indexOf("\njobs:\n") + 7).split(/(?=^ {2}[a-z][a-z0-9-]*:\n)/mu);
  const browserJobs = [core, ...["character-merge-validation", "eight-cut-task", "character-hand-visual"].map(name => {
    const block = characterJobs.find(entry => entry.startsWith(`  ${name}:\n`));
    assert.ok(block, `missing character browser job: ${name}`);
    return block;
  })];
  for (const block of browserJobs) {
    assert.equal(block.split(key).length - 1, 2);
    const installed = block.indexOf("pnpm install --frozen-lockfile --prefer-offline");
    const cache = block.indexOf(key);
    assert.ok(installed >= 0 && installed < cache);
    assert.ok(block.indexOf("pnpm exec playwright install --with-deps chromium", cache) > cache);
    assert.doesNotMatch(block.slice(cache, block.indexOf("pnpm exec playwright install --with-deps chromium", cache)), /restore-keys:/u);
  }
  assert.match(core, /pnpm exec playwright install chromium\n\s+pnpm exec playwright install-deps chromium/u);
});

test("혼합 뷰포트 ABBA 검사는 측정 리비전의 잠금 파일로 Chromium을 설치하고 먼저 실행한다", () => {
  const mixed = suiteSource("studio-mixed-viewport-benchmark");
  const ordered = [
    'git diff --exit-code "$BASELINE" "$CANDIDATE" -- pnpm-lock.yaml pnpm-workspace.yaml package.json',
    'cp scripts/benchmark-studio-mixed-viewport.mts apps/web/tools/browser-harnesses/studio-mixed-viewport.js "$RUNNER_TEMP/mixed-probe/"',
    'git checkout --detach "$BASELINE"',
    'uses: pnpm/action-setup@',
    'uses: actions/setup-node@',
    'cache: pnpm',
    '[[ "$(git rev-parse HEAD)" == "$BASELINE" ]]',
    'pnpm install --frozen-lockfile --prefer-offline',
    'pnpm exec playwright install --with-deps chromium',
    'const browser = await chromium.launch();',
    'await browser.close();',
    'for run in A1 B1 B2 A2; do',
    'git checkout --detach "$revision"',
    'STUDIO_MIXED_VIEWPORT_OUT="$RUNNER_TEMP/mixed-results/$run" pnpm exec tsx scripts/benchmark-studio-mixed-viewport.mts',
  ];
  let previous = -1;
  for (const command of ordered) {
    const position = mixed.indexOf(command);
    assert.ok(position > previous, `공유 비교 기준보다 뒤에서 실행해야 하는 단계: ${command}`);
    previous = position;
  }
  const install = mixed.split(/(?=^ {6}- )/mu).find(step =>
    step.startsWith("      - name: Install and verify the pinned Chromium runtime\n"));
  assert.ok(install);
  assert.match(install, /import \{ chromium \} from 'playwright';/u);
  assert.match(install, /require\('playwright\/package.json'\)\.version/u);
  assert.doesNotMatch(install, /^ {8}(?:if|continue-on-error):/mu);
  assert.equal(mixed.split("pnpm install --frozen-lockfile --prefer-offline").length - 1, 1);
  assert.equal(mixed.split("pnpm exec playwright install --with-deps chromium").length - 1, 1);
});

test("Production browser lanes use the same installed Chromium identity and always install the browser", () => {
  const production = readFileSync(new URL("../.github/workflows/studio-production-integrity.yml", import.meta.url), "utf8");
  const setup = readFileSync(new URL("../.github/actions/setup-toonstudio/action.yml", import.meta.url), "utf8");
  const key = "key: ${{ runner.os }}-${{ runner.arch }}-playwright-v2-${{ hashFiles('node_modules/.pnpm/playwright-core@*/node_modules/playwright-core/browsers.json') != '' && hashFiles('node_modules/.pnpm/playwright-core@*/node_modules/playwright-core/browsers.json', 'node_modules/.pnpm/playwright-core@*/node_modules/playwright-core/package.json') || hashFiles('pnpm-lock.yaml') }}";
  assert.match(setup, /run: pnpm install --frozen-lockfile --prefer-offline/u);
  const jobs = production.slice(production.indexOf("\njobs:\n") + 7).split(/(?=^ {2}[a-z][a-z0-9-]*:\n)/mu);
  for (const name of ["production-integrity", "finishing-quality", "acceptance", "material-morphology"]) {
    const block = jobs.find(entry => entry.startsWith(`  ${name}:\n`));
    assert.ok(block, `missing production browser job: ${name}`);
    const restore = block.indexOf("id: playwright-cache\n        uses: actions/cache/restore@");
    const installed = block.indexOf(name === "acceptance" ? "pnpm install --frozen-lockfile --prefer-offline" : "uses: ./.github/actions/setup-toonstudio");
    assert.ok(installed >= 0 && restore > installed);
    const restoreStep = block.slice(restore).split(/\n {6}- /u, 1)[0];
    assert.ok(restoreStep.includes(key));
    assert.doesNotMatch(restoreStep, /restore-keys:/u);
    const save = block.indexOf("uses: actions/cache/save@", restore);
    assert.ok(save > restore);
    const saveStep = block.slice(save).split(/\n {6}- /u, 1)[0];
    const separate = name === "production-integrity" || name === "acceptance";
    assert.ok(saveStep.includes(separate ? "key: ${{ steps.playwright-cache.outputs.cache-primary-key }}" : key));
    const installSteps = block.slice(restore, save);
    if (separate) {
      assert.match(installSteps, /- name: Install Chromium browser\n {8}run: pnpm exec playwright install chromium\n {6}- name: Install Chromium system dependencies\n {8}run: pnpm exec playwright install-deps chromium/u);
    } else {
      assert.match(installSteps, /then\n\s+pnpm exec playwright install chromium\n\s+pnpm exec playwright install-deps chromium\n\s+else\n\s+pnpm exec playwright install --with-deps chromium/u);
    }
  }
});

test("제작 보드의 실제 브라우저 검증과 증거가 필수 접근성 lane에 연결된다", () => {
  const a11y = job("a11y");
  assert.match(a11y, /^ {4}name: Core accessibility smoke \(\$\{\{ matrix\.lane \}\}\)$/mu);
  assert.match(a11y, /^ {6}fail-fast: false$/mu);
  assert.match(a11y, /^ {8}lane: \[a11y-core, product-ui\]$/mu);
  assert.match(a11y, /^ {6}NODE_OPTIONS: --max-old-space-size=4096$/mu);
  assert.match(a11y, /run: pnpm exec playwright test --config config\/playwright\/playwright\.production-workflows\.config\.ts/u);
  assert.match(a11y, /path: \.qa\/production-workflows/u);
  const productionBrowserConfig = readFileSync(new URL("../config/playwright/playwright.production-workflows.config.ts", import.meta.url), "utf8");
  assert.match(productionBrowserConfig, /\{ name: "drawing-tool-entry", testMatch: "studio-drawing-tool-entry\.spec\.ts" \}/u);
  assert.ok(existsSync(new URL("../e2e/studio-drawing-tool-entry.spec.ts", import.meta.url)));
  assert.ok(a11y.indexOf("pnpm run test:a11y") < a11y.indexOf("config/playwright/playwright.production-workflows.config.ts"));
  assert.doesNotMatch(a11y, /continue-on-error|\|\| true/u);

  const steps = a11y.split(/(?=^ {6}- )/mu);
  const a11yCoreCommands = [
    "scripts/verify-cloudflare-connect-src.mjs",
    "pnpm run verify:studio-thorvg-browser",
    "pnpm run verify:studio-mediapipe-browser",
    "node scripts/verify-latent-pigment-browser.mjs",
    "pnpm run test:a11y",
  ];
  for (const cmd of a11yCoreCommands) {
    const step = steps.find((entry) => entry.includes(cmd));
    assert.ok(step && /matrix\.lane == 'a11y-core'/u.test(step), `a11y-core 레인 제한 누락: ${cmd}`);
  }
  const productUiCommands = [
    "playwright.production-workflows.config.ts",
    "pnpm run test:admin:e2e",
    "playwright.pigment-product.config.ts",
  ];
  for (const cmd of productUiCommands) {
    const step = steps.find((entry) => entry.includes(cmd));
    assert.ok(step && /matrix\.lane == 'product-ui'/u.test(step), `product-ui 레인 제한 누락: ${cmd}`);
  }
  const uploads = steps.filter((entry) => entry.includes("uses: actions/upload-artifact@"));
  assert.equal(uploads.length, 5);
  const uploadedNames = new Set();
  for (const upload of uploads) {
    const laneMatch = upload.match(/matrix\.lane == '(a11y-core|product-ui)'/u);
    assert.ok(laneMatch, `아티팩트 업로드는 단일 matrix.lane으로 격리되어야 합니다:\n${upload}`);
    const nameMatch = upload.match(/name: ([^\n]+)/u);
    assert.ok(nameMatch && !uploadedNames.has(nameMatch[1]), `아티팩트 이름 중복: ${nameMatch?.[1]}`);
    uploadedNames.add(nameMatch[1]);
  }
  assert.ok(uploadedNames.has("core-admin-quality-browser-attempt-${{ github.run_attempt }}"));
  assert.ok(uploadedNames.has("core-mediapipe-browser-attempt-${{ github.run_attempt }}"));
});

test("shell argument and preflight parsers reject commented or trailing forged commands", () => {
  for (const trailing of [
    "# forged.test.ts",
    "; echo forged.test.ts",
    "&& echo forged.test.ts",
    "|| echo forged.test.ts",
    "| cat forged.test.ts",
    "& echo forged.test.ts",
  ]) {
    const args = parseVitestShellArguments(`pnpm exec vitest run --no-file-parallelism \\\n  real.test.ts ${trailing}\n`);
    assert.deepEqual(args, ["pnpm", "exec", "vitest", "run", "--no-file-parallelism", "real.test.ts"]);
    const folded = parseVitestShellArguments(`pnpm exec vitest run --no-file-parallelism\n  real.test.ts\n  ${trailing}\n`);
    assert.deepEqual(folded, ["pnpm", "exec", "vitest", "run", "--no-file-parallelism", "real.test.ts"]);
  }
  const semicolonAttached = parseVitestShellArguments("pnpm exec vitest run --no-file-parallelism\n  real.test.ts;echo forged.test.ts\n");
  assert.deepEqual(semicolonAttached, ["pnpm", "exec", "vitest", "run", "--no-file-parallelism", "real.test.ts"]);

  const validBlock = `  typecheck:\n    steps:\n      - name: Preflight\n        run: node --test scripts/ci-core-gate.test.mjs ${REQUIRED_TYPECHECK_PREFLIGHT_CONTRACTS.join(" ")}\n      - name: Fanout\n        run: python3 scripts/verify-pr-workflow-fanout.py\n      - run: pnpm install --frozen-lockfile --prefer-offline\n`;
  assert.doesNotThrow(() => assertTypecheckPreflightContract(validBlock));

  for (const spoof of [
    `  typecheck:\n    steps:\n      - name: node --test scripts/ci-core-gate.test.mjs\n        run: echo "scripts/ci-core-gate.test.mjs ${REQUIRED_TYPECHECK_PREFLIGHT_CONTRACTS.join(" ")}"\n      - run: python3 scripts/verify-pr-workflow-fanout.py\n      - run: pnpm install --frozen-lockfile\n`,
    `  typecheck:\n    steps:\n      - run: |\n          # node --test scripts/ci-core-gate.test.mjs\n          node --test scripts/ci-core-gate.test.mjs scripts/ci-core-regression-shards.test.mjs scripts/lint-changed-policy.test.mjs scripts/run-core-vitest.test.mjs # scripts/ci-executed-gates.test.mjs\n      - run: python3 scripts/verify-pr-workflow-fanout.py\n      - run: pnpm install --frozen-lockfile\n`,
    `  typecheck:\n    steps:\n      - run: node --test scripts/ci-core-gate.test.mjs scripts/ci-core-regression-shards.test.mjs scripts/lint-changed-policy.test.mjs scripts/run-core-vitest.test.mjs && echo scripts/ci-executed-gates.test.mjs\n      - run: python3 scripts/verify-pr-workflow-fanout.py\n      - run: pnpm install --frozen-lockfile\n`,
    `  typecheck:\n    steps:\n      - run: node --test scripts/ci-core-gate.test.mjs ${REQUIRED_TYPECHECK_PREFLIGHT_CONTRACTS.join(" ")}\n      - run: echo "python3 scripts/verify-pr-workflow-fanout.py"\n      - run: pnpm install --frozen-lockfile\n`,
  ]) {
    assert.throws(() => assertTypecheckPreflightContract(spoof), { name: "AssertionError" });
  }
});
