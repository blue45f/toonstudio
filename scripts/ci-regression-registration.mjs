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

/** 기존 디렉터리/글롭/개별 선택자는 그대로 사용한다. 실제 중복·누락만 판정한다. */
export function planRegressionRegistration({
  candidates, targets, cwd = ROOT, resolveTargets = resolveRequiredTargets,
  serial = SERIAL_TEST_FILES, database = CORE_DATABASE_VITEST_TARGETS,
}) {
  const execution = executionTargetsByShard(targets);
  const owners = new Map();
  const serialSet = new Set(serial), databaseSet = new Set(database);
  for (const shard of SHARD_NAMES) {
    for (const file of resolveTargets(execution[shard], { cwd })) {
      // 직렬·실제 DB 소유 테스트는 일반 Vitest에서 제외되는 기존 계약을 유지한다.
      if (serialSet.has(file) || databaseSet.has(file)) continue;
      owners.set(file, [...(owners.get(file) ?? []), shard]);
    }
  }
  const missing = [], duplicate = [], dedicated = [];
  for (const file of candidates) {
    if (serialSet.has(file) || databaseSet.has(file)) continue;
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
  return collectRegressionCandidates(changed.filter(Boolean), tracked.filter(Boolean));
}

function main(argv) {
  const write = argv.includes("--write"), stage = argv.includes("--stage");
  if (argv.some(arg => !["--staged", "--write", "--stage"].includes(arg) && !arg.startsWith("--files-from=") && !arg.startsWith("--base="))) {
    throw new Error("사용법: node scripts/ci-regression-registration.mjs --staged 또는 --base=브랜치 [--write [--stage]] 또는 --files-from=경로");
  }
  if ((write && argv.some(arg => arg.startsWith("--files-from="))) || (stage && !write)) {
    throw new Error("원격 파일 목록 검증은 읽기 전용입니다. 쓰기는 --staged 또는 --base와 --write를 사용하세요.");
  }
  const candidates = collectPaths(argv);
  if (!candidates.length) {
    console.log("필수 회귀 등록: 변경된 표준 회귀 없음.");
    return;
  }
  for (const candidate of candidates) {
    if (!existsSync(resolve(ROOT, candidate))) throw new Error("추적 대상 회귀의 작업 파일이 없습니다: " + candidate);
  }
  const targets = loadRequiredTargets();
  const plan = planRegressionRegistration({ candidates, targets });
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
  const verified = planRegressionRegistration({ candidates, targets: plan.targets });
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
