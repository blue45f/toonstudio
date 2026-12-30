/**
 * 전체 tsgo 타입 검사를 6개 버킷(web-prod / web-tests-{3d,drawing,creator,other} / scripts)으로
 * 순차 실행해 단일 프로세스 피크 RAM을 낮추면서 루트 tsconfig.json과 동일한 커버리지를 유지한다.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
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

const WORKSPACE_REFS_CONFIG = "tsconfig.workspace-packages.json";
const require = createRequire(import.meta.url);

export function ensureWorkspaceProjectRefs(
  repositoryRoot,
  { spawnSyncFn = spawnSync, env = process.env, onProgress = () => {} } = {},
) {
  const workspaceConfig = resolve(repositoryRoot, WORKSPACE_REFS_CONFIG);
  if (!existsSync(workspaceConfig)) {
    return { skipped: true, elapsedMs: 0 };
  }
  const tscBin = require.resolve("typescript/bin/tsc");
  onProgress(`[typecheck-shards] 워크스페이스 프로젝트 참조 선언(.d.ts) 확인: ${WORKSPACE_REFS_CONFIG}`);
  const started = Date.now();
  const result = spawnSyncFn(
    process.execPath,
    [tscBin, "-b", workspaceConfig],
    { cwd: repositoryRoot, env, encoding: "utf8", maxBuffer: 64 * MIB },
  );
  const elapsedMs = Date.now() - started;
  if (result.error) {
    throw new Error(`워크스페이스 프로젝트 참조 빌드 실행 실패: ${result.error.message}`, { cause: result.error });
  }
  if (result.signal) {
    throw new Error(`워크스페이스 프로젝트 참조 빌드가 시그널(${result.signal})로 종료됐습니다.`);
  }
  if (result.status !== 0) {
    const detail = [result.stdout, result.stderr].filter(Boolean).join("\n").trim().slice(-2000);
    throw new Error(
      `워크스페이스 프로젝트 참조 빌드(${WORKSPACE_REFS_CONFIG}) 실패(exit=${result.status ?? "null"})${detail ? `:\n${detail}` : ""}`,
    );
  }
  onProgress(`[typecheck-shards] 워크스페이스 프로젝트 참조 선언 준비 완료 (${(elapsedMs / 1000).toFixed(2)}초)`);
  return { skipped: false, elapsedMs };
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
    const workspaceRefs = ensureWorkspaceProjectRefs(repositoryRoot, {
      spawnSyncFn: runtimeOptions.spawnSyncFn,
      env,
      onProgress,
    });
    const bucketReports = [];
    let totalElapsedMs = workspaceRefs.elapsedMs;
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
