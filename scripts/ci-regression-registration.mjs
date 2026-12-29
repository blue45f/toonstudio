#!/usr/bin/env node
/** 변경된 표준 회귀를 필수 CI의 실제 실행 선택자와 대조한다. 파일별 수동 등록을 커밋 훅으로 대체한다. */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { CORE_DATABASE_VITEST_TARGETS, executionTargetsByShard, SHARD_NAMES, assertShardManifest } from "./ci-core-regression-shards.mjs";
import { loadRequiredTargets, parseRequiredTargets, resolveRequiredTargets } from "./run-core-vitest.mjs";
import { SERIAL_TEST_FILES } from "../vitest.serial-test-files.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const MANIFEST = "scripts/ci-required-vitest-targets.txt";
const WORKFLOW = ".github/workflows/ci.yml";
const ROOTS = ["apps/web/src", "apps/admin-web/src", "apps/api/src", "packages/contracts/src"];
const SOURCE = /^(?:apps\/(?:web|admin-web|api)\/src|packages\/contracts\/src)\/[A-Za-z0-9_./-]+\.[cm]?[jt]sx?$/u;
const TEST = /\.(?:test|spec)\.[cm]?[jt]sx?$/u;
const SPECIAL = /\.(?:perf|postgres|benchmark)\.(?:test|spec)\./u;

function safeSource(file) {
  return SOURCE.test(file) && !file.split("/").includes("..");
}
function needsDedicatedLane(file) {
  return SPECIAL.test(file) || (file.startsWith("apps/api/") && /\.integration\.(?:test|spec)\./u.test(file));
}

/** 현재 변경된 표준 테스트 및 변경 소스와 같은 이름의 기존 회귀를 정확한 경로로 수집한다. */
export function collectRegressionCandidates(changed, tracked) {
  const files = new Set(tracked);
  const tests = [...files].filter(file => safeSource(file) && TEST.test(file));
  const candidates = new Set();
  for (const file of changed) {
    if (!safeSource(file) || !files.has(file)) continue;
    if (TEST.test(file)) {
      candidates.add(file);
      continue;
    }
    if (file.endsWith(".d.ts")) continue;
    const stem = file.replace(/\.[cm]?[jt]sx?$/u, "");
    const localStem = posix.dirname(stem) + "/__tests__/" + stem.split("/").at(-1);
    for (const test of tests) {
      if (!needsDedicatedLane(test) && (test.startsWith(stem + ".") || test.startsWith(localStem + "."))) candidates.add(test);
    }
  }
  return [...candidates].sort();
}

/** 필수 DB 작업의 실제 명령 인자만 읽는다. CORE_DATABASE_VITEST_TARGETS는 정적 실행 제외 목록이지 전체 DB 실행 목록이 아니다. */
export function readDatabaseJobTargets(workflow) {
  const database = workflow.match(/^ {2}database:\n([\s\S]*?)(?=^ {2}[a-z][a-z-]*:\n|$(?![\s\S]))/mu)?.[1];
  const core = workflow.match(/^ {2}core:\n([\s\S]*?)(?=^ {2}[a-z][a-z-]*:\n|$(?![\s\S]))/mu)?.[1];
  if (!database || !core?.match(/^ {4}needs: \[[^\n\]]*\bdatabase\b[^\n\]]*\]/mu)) {
    throw new Error("필수 Core DB 실행 작업을 확인할 수 없습니다.");
  }
  const lines = database.split("\n"), targets = [];
  for (let index = 0; index < lines.length; index++) {
    if (!/^ {10,}pnpm exec vitest run --no-file-parallelism(?: \\)?$/u.test(lines[index])) continue;
    for (let next = index + 1; next < lines.length; next++) {
      const match = lines[next].match(/^ {10,}((?:apps\/api\/src|scripts)\/[A-Za-z0-9_./-]+\.(?:test|spec)\.[cm]?[jt]sx?)(?: \\)?$/u);
      if (!match) break;
      if (match[1].split("/").includes("..")) throw new Error("잘못된 DB 테스트 경로: " + match[1]);
      targets.push(match[1]);
    }
  }
  if (!targets.length || new Set(targets).size !== targets.length) throw new Error("필수 DB 테스트 명령이 없거나 중복됐습니다.");
  return targets.sort();
}

/** 필수 build 작업(전체 체크아웃)이 직접 실행하는 Vitest 대상만 읽는다. sparse 샤드 중복 등록을 막는다. */
export function readBuildJobTargets(workflow) {
  const build = workflow.match(/^ {2}build:\n([\s\S]*?)(?=^ {2}[a-z][a-z-]*:\n|$(?![\s\S]))/mu)?.[1];
  const core = workflow.match(/^ {2}core:\n([\s\S]*?)(?=^ {2}[a-z][a-z-]*:\n|$(?![\s\S]))/mu)?.[1];
  if (!build || !core?.match(/^ {4}needs: \[[^\n\]]*\bbuild\b[^\n\]]*\]/mu)) {
    throw new Error("필수 Core build 실행 작업을 확인할 수 없습니다.");
  }
  const lines = build.split("\n"), targets = [];
  for (let index = 0; index < lines.length; index++) {
    if (!/^ {10,}pnpm exec vitest run(?: \\)?$/u.test(lines[index])) continue;
    for (let next = index + 1; next < lines.length; next++) {
      const match = lines[next].match(/^ {10,}((?:apps\/(?:web|admin-web|api)\/src|packages\/contracts\/src|scripts)\/[A-Za-z0-9_./-]+\.(?:test|spec)\.[cm]?[jt]sx?)(?: \\)?$/u);
      if (!match) break;
      if (match[1].split("/").includes("..")) throw new Error("잘못된 build 테스트 경로: " + match[1]);
      targets.push(match[1]);
    }
  }
  if (new Set(targets).size !== targets.length) throw new Error("필수 build 테스트 명령이 중복됐습니다.");
  return targets.sort();
}

function requiredOwners(targets, { cwd, resolveTargets, serial, database, databaseJob, buildJob = [] }) {
  const execution = executionTargetsByShard(targets);
  const owners = new Map(), serialSet = new Set(serial), databaseSet = new Set(database);
  const add = (file, owner) => owners.set(file, [...(owners.get(file) ?? []), owner]);
  for (const shard of SHARD_NAMES) {
    for (const file of resolveTargets(execution[shard], { cwd })) {
      // 실제 정적 실행기의 제외 계약과 동일한 목록을 적용한다.
      if (!serialSet.has(file) && !databaseSet.has(file)) add(file, shard);
    }
  }
  for (const file of serialSet) add(file, "serial");
  for (const file of new Set(databaseJob)) add(file, "database");
  for (const file of new Set(buildJob)) add(file, "build");
  return owners;
}

/** 기존 디렉터리/글롭/개별 선택자는 그대로 사용한다. 실제 중복·누락만 판정한다. */
export function planRegressionRegistration({
  candidates, targets, cwd = ROOT, resolveTargets = resolveRequiredTargets,
  serial = SERIAL_TEST_FILES, database = CORE_DATABASE_VITEST_TARGETS, databaseJob = database, buildJob = [],
}) {
  const owners = requiredOwners(targets, { cwd, resolveTargets, serial, database, databaseJob, buildJob });
  const missing = [], duplicate = [], dedicated = [];
  for (const file of candidates) {
    const selected = owners.get(file) ?? [];
    if (selected.length > 1) {
      duplicate.push({ file, shards: selected });
    } else if (!selected.length) {
      // 별도 PostgreSQL·성능 실행용 테스트를 DB 없는 기본 샤드에 임의 등록하지 않는다.
      if (needsDedicatedLane(file)) {
        dedicated.push(file);
      } else {
        missing.push(file);
      }
    }
  }
  return { missing, duplicate, dedicated, targets: [...new Set([...targets, ...missing])].sort() };
}

/** 기존 목록만 바뀐 경우에도 현재 남아 있는 테스트가 필수 소유자를 잃지 못하게 한다. 삭제·이름 변경은 현재 파일 기준으로 제외한다. */
export function lostRequiredCoverage({
  previous, targets, cwd = ROOT, resolveTargets = resolveRequiredTargets, exists = file => existsSync(resolve(cwd, file)),
  serial = SERIAL_TEST_FILES, database = CORE_DATABASE_VITEST_TARGETS, databaseJob = database, buildJob = [],
}) {
  const before = new Set();
  for (const selector of previous) {
    try {
      for (const file of resolveTargets([selector], { cwd })) if (exists(file)) before.add(file);
    } catch (error) {
      // 삭제 또는 이름 변경으로 예전 선택자가 현재 파일을 찾지 못하는 것은 누락이 아니다.
      if (!(error instanceof Error) || !error.message.startsWith("core Vitest selector matched no tests:")) throw error;
    }
  }
  const owners = requiredOwners(targets, { cwd, resolveTargets, serial, database, databaseJob, buildJob });
  return [...before].sort().flatMap(file => {
    const selected = owners.get(file) ?? [];
    return selected.length === 1 ? [] : [{ file, shards: selected }];
  });
}

function git(args, cwd = ROOT) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
  if (result.error || result.status !== 0) throw new Error("필수 CI 선택자용 Git 경로 확인 실패: " + args[0]);
  return result.stdout;
}

function collectPaths(argv) {
  const staged = argv.includes("--staged");
  const from = argv.find(arg => arg.startsWith("--files-from="));
  const base = argv.find(arg => arg.startsWith("--base="))?.slice("--base=".length);
  if (Number(staged) + Number(Boolean(from)) + Number(Boolean(base)) !== 1) {
    throw new Error("--staged, --base=브랜치 또는 --files-from=경로 중 하나를 지정하세요.");
  }
  if (base && (!/^[A-Za-z0-9][A-Za-z0-9_./-]*$/u.test(base) || base.includes(".."))) throw new Error("잘못된 비교 기준입니다.");
  const changed = staged
    ? git(["diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z", "--"]).split("\0")
    : base ? git(["diff", "--name-only", "--diff-filter=ACMR", "-z", base + "...HEAD", "--"]).split("\0")
      : readFileSync(from.slice("--files-from=".length), "utf8").split(/\r?\n/u);
  const tracked = git(["ls-files", "-z", "--", ...ROOTS]).split("\0");
  const baseline = argv.find(arg => arg.startsWith("--baseline="))?.slice("--baseline=".length);
  if (baseline && !/^[a-f0-9]{40}$/u.test(baseline)) throw new Error("비교 기준 SHA가 올바르지 않습니다.");
  return { changed: changed.filter(Boolean), candidates: collectRegressionCandidates(changed.filter(Boolean), tracked.filter(Boolean)),
    baseline: staged ? "HEAD" : base ?? baseline };
}

function main(argv) {
  const write = argv.includes("--write"), stage = argv.includes("--stage");
  if (argv.some(arg => !["--staged", "--write", "--stage"].includes(arg) && !arg.startsWith("--files-from=") && !arg.startsWith("--base=") && !arg.startsWith("--baseline="))) {
    throw new Error("사용법: node scripts/ci-regression-registration.mjs --staged 또는 --base=브랜치 [--write [--stage]] 또는 --files-from=경로");
  }
  if ((write && argv.some(arg => arg.startsWith("--files-from="))) || (stage && !write)) {
    throw new Error("원격 파일 목록 검증은 읽기 전용입니다. 쓰기는 --staged 또는 --base와 --write를 사용하세요.");
  }
  const { candidates, changed, baseline } = collectPaths(argv);
  const manifestChanged = changed.includes(MANIFEST);
  if (!candidates.length && !manifestChanged) {
    console.log("필수 회귀 등록: 변경된 표준 회귀 없음.");
    return;
  }
  for (const candidate of candidates) {
    if (!existsSync(resolve(ROOT, candidate))) throw new Error("추적 대상 회귀의 작업 파일이 없습니다: " + candidate);
  }
  const targets = loadRequiredTargets();
  const workflowSource = readFileSync(resolve(ROOT, WORKFLOW), "utf8");
  const databaseJob = readDatabaseJobTargets(workflowSource);
  const buildJob = readBuildJobTargets(workflowSource);
  const plan = planRegressionRegistration({ candidates, targets, databaseJob, buildJob });
  if (manifestChanged) {
    if (!baseline) throw new Error("필수 목록 변경에는 비교 기준 SHA가 필요합니다.");
    const previous = parseRequiredTargets(git(["show", baseline + ":" + MANIFEST]));
    const lost = lostRequiredCoverage({ previous, targets, databaseJob, buildJob });
    if (lost.length) throw new Error("변경 전 필수 회귀 소유권이 누락되거나 중복되었습니다:\n" + lost.map(({ file, shards }) => file + " → " + (shards.join(", ") || "누락")).join("\n"));
  }
  if (plan.duplicate.length) {
    throw new Error("필수 회귀가 여러 샤드에 중복 등록되었습니다:\n" + plan.duplicate.map(({ file, shards }) => file + " → " + shards.join(", ")).join("\n"));
  }
  if (plan.dedicated.length) {
    throw new Error("필수 DB·성능 레인에 소유자가 없는 회귀(자동 등록 제외):\n" + plan.dedicated.join("\n")
      + "\n기존 CORE_DATABASE_VITEST_TARGETS 또는 SERIAL_TEST_FILES 계약에 맞게 전용 레인을 먼저 등록하세요.");
  }
  if (!plan.missing.length) {
    console.log("필수 회귀 등록: 변경된 표준 회귀 " + candidates.length + "개 누락 없음.");
    return;
  }
  if (!write) {
    throw new Error("필수 CI에서 빠진 회귀 " + plan.missing.length + "개:\n" + plan.missing.join("\n")
      + "\n커밋 전 node scripts/ci-regression-registration.mjs --staged --write --stage, 이미 커밋했다면 --base=origin/main --write 를 실행하세요.");
  }
  if (stage) {
    const diff = spawnSync("git", ["diff", "--quiet", "--", MANIFEST], { cwd: ROOT });
    if (diff.error || diff.status !== 0) throw new Error("필수 목록에 미스테이징 변경이 있습니다. 이를 먼저 정리한 뒤 다시 실행하세요.");
  }
  const content = plan.targets.join("\n") + "\n";
  parseRequiredTargets(content);
  assertShardManifest(plan.targets);
  const verified = planRegressionRegistration({ candidates, targets: plan.targets, databaseJob, buildJob });
  if (verified.missing.length || verified.duplicate.length) throw new Error("새 필수 회귀가 정확히 한 샤드에 수집되지 않았습니다.");
  writeFileSync(resolve(ROOT, MANIFEST), content);
  if (stage) git(["add", "--", MANIFEST]);
  console.log("필수 CI 회귀 " + plan.missing.length + "개 자동 등록:\n" + plan.missing.join("\n"));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(process.argv.slice(2)); }
  catch (error) {
    console.error(error instanceof Error ? error.message : "필수 CI 회귀 등록 검사 실패");
    process.exitCode = 1;
  }
}
