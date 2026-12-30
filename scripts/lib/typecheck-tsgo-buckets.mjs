/**
 * 전체 tsgo 타입 검사를 6개 버킷(web-prod / web-tests-{3d,drawing,creator,other} / scripts)으로
 * 순차 실행해 단일 프로세스 피크 RAM을 낮추면서 루트 tsconfig.json과 동일한 커버리지를 유지한다.
 */
import { existsSync, mkdirSync } from "node:fs";
import { totalmem } from "node:os";
import { dirname, resolve } from "node:path";

import { MIB } from "./typecheck-memory-budget.mjs";
import { diagnosticKey } from "./typecheck-shards-checkpoint.mjs";
import { runTsgoTypecheck, withTsgoHostLock } from "./typecheck-tsgo-engine.mjs";

const GIB = 1024 * MIB;
const LOCAL_BUCKETED_MEMORY_THRESHOLD_BYTES = 32 * GIB;

export const TSGO_FULL_BUCKET_CONFIGS = Object.freeze([
  Object.freeze({ name: "web-prod", config: "tsconfig.web-prod.json" }),
  Object.freeze({ name: "web-tests-3d", config: "tsconfig.web-tests-3d.json" }),
  Object.freeze({ name: "web-tests-drawing", config: "tsconfig.web-tests-drawing.json" }),
  Object.freeze({ name: "web-tests-creator", config: "tsconfig.web-tests-creator.json" }),
  Object.freeze({ name: "web-tests-other", config: "tsconfig.web-tests-other.json" }),
  Object.freeze({ name: "scripts", config: "tsconfig.scripts.json" }),
]);

export function resolveTsgoFullBucketProjects(repositoryRoot) {
  const projects = TSGO_FULL_BUCKET_CONFIGS.map((entry) => ({
    name: entry.name,
    project: resolve(repositoryRoot, entry.config),
  }));
  return projects.every((entry) => existsSync(entry.project)) ? projects : null;
}

export function shouldUseBucketedTsgoFull({
  scope,
  project,
  repositoryRoot,
  env = process.env,
  isCi = Boolean(env?.CI && env.CI !== "0" && env.CI !== "false"),
  totalMemoryBytes = totalmem(),
  explicitBucketed,
}) {
  if (scope !== "full") return false;
  if (resolve(project) !== resolve(repositoryRoot, "tsconfig.json")) return false;
  if (!resolveTsgoFullBucketProjects(repositoryRoot)) return false;
  if (explicitBucketed !== undefined) return explicitBucketed;
  if (env?.TOONSTUDIO_TSGO_BUCKETED === "0") return false;
  if (env?.TOONSTUDIO_TSGO_BUCKETED === "1") return true;
  return !isCi && totalMemoryBytes <= LOCAL_BUCKETED_MEMORY_THRESHOLD_BYTES;
}

function dedupeDiagnostics(groups) {
  const seen = new Set();
  const merged = [];
  for (const list of groups) {
    for (const diagnostic of list) {
      const key = diagnosticKey(diagnostic);
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(diagnostic);
    }
  }
  return merged;
}

export function runTsgoBucketedTypecheck(
  {
    repositoryRoot,
    scope = "full",
    buckets = resolveTsgoFullBucketProjects(repositoryRoot),
    env = process.env,
    onProgress = () => {},
  },
  runtimeOptions = {},
) {
  if (!buckets || buckets.length === 0) {
    throw new Error("버킷 tsgo 설정 파일(tsconfig.web-prod/web-tests-*/scripts.json)을 찾을 수 없습니다.");
  }
  mkdirSync(resolve(repositoryRoot, "node_modules/.cache/tsgo"), { recursive: true });
  const runAll = () => {
    const bucketReports = [];
    let totalElapsedMs = 0;
    let lastBudget = null;
    let lastExecutable = null;
    let lastCompiler = null;
    let allComplete = true;

    for (const bucket of buckets) {
      onProgress(`[typecheck-shards] tsgo 버킷 시작: ${bucket.name} (${bucket.project})`);
      const result = runTsgoTypecheck(
        { project: bucket.project, scope },
        { ...runtimeOptions, cwd: dirname(bucket.project), env, useLock: false },
      );
      bucketReports.push({
        name: bucket.name,
        project: bucket.project,
        complete: result.complete === true,
        diagnosticCount: result.diagnostics.length,
        elapsedMs: result.elapsedMs,
        diagnostics: result.diagnostics,
      });
      totalElapsedMs += result.elapsedMs;
      lastBudget = result.budget;
      lastExecutable = result.executable;
      lastCompiler = result.compiler ?? null;
      if (result.complete !== true) allComplete = false;
      onProgress(
        `[typecheck-shards] tsgo 버킷 완료: ${bucket.name} `
          + `(${(result.elapsedMs / 1000).toFixed(1)}초, 진단 ${result.diagnostics.length}개)`,
      );
    }

    const diagnostics = dedupeDiagnostics(bucketReports.map((entry) => entry.diagnostics));
    return {
      schemaVersion: 1,
      engine: "tsgo",
      mode: "bucketed-full",
      executable: lastExecutable,
      ...(lastCompiler ? { compiler: lastCompiler } : {}),
      scope,
      project: resolve(repositoryRoot, "tsconfig.json"),
      budget: lastBudget,
      complete: allComplete,
      buckets: bucketReports.map(({ name, project, complete, diagnosticCount, elapsedMs }) => ({
        name,
        project,
        complete,
        diagnosticCount,
        elapsedMs,
      })),
      diagnostics,
      elapsedMs: totalElapsedMs,
    };
  };
  const useOuterLock = runtimeOptions.useLock ?? runtimeOptions.spawnSyncFn === undefined;
  return useOuterLock ? withTsgoHostLock(runAll, { env, ...(runtimeOptions.lockOptions ?? {}) }) : runAll();
}
