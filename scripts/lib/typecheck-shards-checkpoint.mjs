import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const REPOSITORY_ROOT = fileURLToPath(new URL("../../", import.meta.url));

const CACHE_KEY_ROOT_FILES = new Set([
  "pnpm-lock.yaml",
  "tsconfig.json",
  "package.json",
  "eslint.config.mjs",
  "postcss.config.mjs",
]);
const CACHE_KEY_EXCLUDED_TREES = /^(?:\.github|apps\/api|artifacts|dist|e2e|worktrees|\.worktrees|\.claude\/worktrees)\//u;
const CACHE_KEY_NON_WEB_TREES = /^(?:docs|apps\/admin-web|apps\/mobile|apps\/desktop-sync|apps\/brush-lab|deploy\/core-api|openwiki|coverage|third_party|test-results|onnx-poc|bundle)\//u;
const CACHE_KEY_INCLUDED_SCRIPT_FILES = new Set([
  "scripts/studio-gpu-committed-parity-browser.ts",
  "scripts/studio-bg3d-webgpu-engine-browser.ts",
]);
const CACHE_KEY_SOURCE_EXTENSION = /\.(?:[cm]?[jt]sx?|jsonc?)$/u;

export function diagnosticKey(diagnostic) {
  return JSON.stringify(diagnostic);
}

export function mergeDiagnostics(groups) {
  const records = new Map(groups.flat().map((record) => [diagnosticKey(record), record]));
  return [...records.values()].sort((left, right) => diagnosticKey(left).localeCompare(diagnosticKey(right), "en"));
}

export function assertCompleteCoverage(expected, groups) {
  const remaining = new Set(expected);
  if (remaining.size !== expected.length) throw new Error("전체 프로그램 목록에 중복 파일이 있습니다.");
  for (const files of groups) {
    for (const file of files) {
      if (!remaining.delete(file)) throw new Error(`중복 또는 알 수 없는 검사 파일: ${file}`);
    }
  }
  if (remaining.size > 0) throw new Error(`의미 검사가 끝나지 않은 파일이 ${remaining.size}개 있습니다.`);
}

/** 루트 tsconfig.json 프로그램 입력에 영향을 줄 수 있는 Git 추적 경로를 판별한다. */
export function isTypecheckShardsCacheInputPath(relativePath) {
  if (typeof relativePath !== "string" || relativePath.length === 0) return false;
  if (CACHE_KEY_ROOT_FILES.has(relativePath)) return true;
  if (CACHE_KEY_EXCLUDED_TREES.test(relativePath)) return false;
  if (relativePath.endsWith(".mts")) return true;
  if (relativePath.startsWith("crates/") && !/\.d\.[cm]?ts$/u.test(relativePath)) return false;
  if (relativePath.startsWith("scripts/")) {
    return CACHE_KEY_INCLUDED_SCRIPT_FILES.has(relativePath);
  }
  if (CACHE_KEY_NON_WEB_TREES.test(relativePath)) return false;
  return CACHE_KEY_SOURCE_EXTENSION.test(relativePath);
}

/**
 * Git 트리 객체만으로 typecheck-shards 캐시 키 다이제스트를 계산한다(lazy fetch·작업 트리 스캔 없음).
 * 실제 재사용 가능 여부는 실행 시 extractReusableCheckpoint의 전체 TS fingerprint 대조로 fail-closed 검증한다.
 */
export function computeTypecheckShardsCacheKey({
  cwd = REPOSITORY_ROOT,
  run = execFileSync,
} = {}) {
  const tree = String(run("git", ["ls-tree", "-r", "-z", "HEAD"], {
    cwd,
    env: { ...process.env, GIT_NO_LAZY_FETCH: "1" },
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  }));
  const relevant = [];
  for (const entry of tree.split("\0")) {
    if (!entry) continue;
    const tab = entry.indexOf("\t");
    if (tab < 0) continue;
    const filePath = entry.slice(tab + 1);
    if (isTypecheckShardsCacheInputPath(filePath)) relevant.push(entry);
  }
  relevant.sort((left, right) => left.localeCompare(right, "en"));
  return createHash("sha256")
    .update(`typecheck-shards-cache-v1\n${relevant.join("\n")}`)
    .digest("hex");
}

/**
 * 동일 입력 fingerprint의 기존 체크포인트를 검증해 완전 재사용 또는 미완료 샤드 이어달리기를 판정한다.
 * 입력·프로젝트·TS 버전·워커 coverage·진단 합계 중 하나라도 달라지면 fail-closed로 캐시를 폐기한다.
 */
export function extractReusableCheckpoint(existingReport, { project, identity, fingerprint }) {
  if (!existingReport || typeof existingReport !== "object") return { mode: "none" };
  if (
    existingReport.schemaVersion !== 1
    || existingReport.scope === "changed-only"
    || existingReport.project !== project
    || existingReport.typescriptVersion !== identity.version
    || existingReport.fingerprint !== fingerprint
    || !Array.isArray(existingReport.diagnostics)
  ) {
    return { mode: "none" };
  }

  const preflight = existingReport.phases?.preflight;
  if (
    !preflight
    || preflight.fingerprint !== fingerprint
    || preflight.semanticAllowed !== true
    || !Array.isArray(preflight.diagnostics)
  ) {
    return { mode: "none" };
  }

  const expectedSet = new Set(identity.files.map((file) => file.path));
  const checkedSet = new Set();
  const checkedGroups = [];
  const reusedWorkers = [];
  const shardDiagnostics = [];
  for (const worker of Array.isArray(existingReport.workers) ? existingReport.workers : []) {
    if (
      !worker
      || worker.failed
      || worker.retry
      || worker.fingerprint !== fingerprint
      || !Array.isArray(worker.files)
      || worker.checked !== worker.files.length
      || !Array.isArray(worker.diagnostics)
    ) {
      continue;
    }
    const valid = worker.files.length > 0
      && worker.files.every((filePath) => expectedSet.has(filePath) && !checkedSet.has(filePath));
    if (!valid) continue;
    for (const filePath of worker.files) checkedSet.add(filePath);
    checkedGroups.push(worker.files);
    shardDiagnostics.push(worker.diagnostics);
    reusedWorkers.push({ ...worker, reused: true });
  }

  const expectedCount = identity.files.length;
  const mergedDiagnostics = mergeDiagnostics([preflight.diagnostics, ...shardDiagnostics]);
  if (
    existingReport.complete === true
    && !existingReport.failure
    && existingReport.phases?.finalSnapshot?.fingerprint === fingerprint
    && existingReport.phases?.semantic?.checkedFiles === expectedCount
    && existingReport.phases?.semantic?.expectedFiles === expectedCount
    && checkedSet.size === expectedCount
    && JSON.stringify(existingReport.diagnostics) === JSON.stringify(mergedDiagnostics)
  ) {
    return { mode: "complete", report: existingReport };
  }

  if (reusedWorkers.length === 0) return { mode: "none" };
  return {
    mode: "partial",
    preflight,
    reusedWorkers,
    checkedGroups,
    checkedSet,
    shardDiagnostics,
  };
}

export function readExistingCheckpoint(reportPath) {
  if (!reportPath || !existsSync(reportPath)) return null;
  try {
    return JSON.parse(readFileSync(reportPath, "utf8"));
  } catch {
    return null;
  }
}
