#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir, totalmem } from "node:os";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  buildScopedTsconfig,
  collectChangedTypecheckTargets,
  isScopedWebTypecheckPath,
} from "./lib/typecheck-changed-scope.mjs";
import {
  clampHeapToFreeMemory,
  DEFAULT_HEAP_MB,
  DEFAULT_MAX_SOURCE_BYTES,
  FREE_MEMORY_HEADROOM_RATIO,
  MIB,
  MIN_SAFE_HEAP_MB,
  parseDarwinVmStatAvailableBytes,
  readHostAvailableMemoryBytes,
  resolveAdaptiveTypecheckLimits,
  resolveRuntimeExecutionBudget,
  resolveWorkerConcurrency,
  resolveWorkerRecycleThresholds,
} from "./lib/typecheck-memory-budget.mjs";
import {
  createPersistentWorkerPool,
  createWorkerRunner,
  spawnPersistentWorkerClient,
} from "./typecheck-shards-worker.mjs";
import { partitionFiles, repartitionFailedTypecheckShard } from "./lib/typecheck-shard-partition.mjs";

export {
  buildScopedTsconfig, clampHeapToFreeMemory, collectChangedTypecheckTargets,
  createPersistentWorkerPool, DEFAULT_HEAP_MB, DEFAULT_MAX_SOURCE_BYTES,
  FREE_MEMORY_HEADROOM_RATIO, isScopedWebTypecheckPath, MIN_SAFE_HEAP_MB,
  parseDarwinVmStatAvailableBytes, readHostAvailableMemoryBytes,
  resolveAdaptiveTypecheckLimits, resolveRuntimeExecutionBudget,
  resolveWorkerConcurrency, resolveWorkerRecycleThresholds, spawnPersistentWorkerClient,
  partitionFiles,
};

export const REPOSITORY_ROOT = fileURLToPath(new URL("../", import.meta.url));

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

function numericOption(value, name, minimum) {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < minimum) throw new Error(`${name}는 ${minimum} 이상의 정수여야 합니다.`);
  return number;
}

export function parseArguments(args, runtimeOrEnv) {
  const hasExplicitSecondArg = runtimeOrEnv !== undefined;
  const isRuntimeConfig = Boolean(
    runtimeOrEnv
    && typeof runtimeOrEnv === "object"
    && (
      "totalMemoryBytes" in runtimeOrEnv
      || "freeMemoryBytes" in runtimeOrEnv
      || "isCi" in runtimeOrEnv
      || "env" in runtimeOrEnv
    ),
  );
  const env = isRuntimeConfig
    ? (runtimeOrEnv.env ?? process.env)
    : (runtimeOrEnv ?? process.env);
  const isCi = isRuntimeConfig
    ? (runtimeOrEnv.isCi ?? Boolean(env.CI || env.GITHUB_ACTIONS))
    : Boolean(env.CI || env.GITHUB_ACTIONS);
  const totalMemoryBytes = isRuntimeConfig
    ? (runtimeOrEnv.totalMemoryBytes ?? totalmem())
    : totalmem();
  const freeMemoryBytes = !hasExplicitSecondArg
    ? readHostAvailableMemoryBytes()
    : isRuntimeConfig && "freeMemoryBytes" in runtimeOrEnv
      ? runtimeOrEnv.freeMemoryBytes
      : undefined;
  let explicitHeapMb;
  let explicitMaxBytes;
  let explicitWorkerConcurrency;
  let explicitReport = false;
  const options = {
    project: resolve(REPOSITORY_ROOT, "tsconfig.json"),
    report: resolve(REPOSITORY_ROOT, "node_modules/.cache/typecheck-shards/report.json"),
    heapMb: DEFAULT_HEAP_MB,
    maxBytes: DEFAULT_MAX_SOURCE_BYTES,
    list: false,
    printCacheKey: false,
    autoTune: env.TOONSTUDIO_TYPECHECK_AUTO_TUNE === "1",
    noCache: env.TOONSTUDIO_TYPECHECK_NO_CACHE === "1",
    changedOnly: false,
    staged: false,
    base: env.HARNESS_BASE || "origin/main",
    changedFiles: null,
    explicitHeap: false,
    explicitMaxBytes: false,
    workerConcurrency: 1,
    explicitWorkerConcurrency: false,
    tuningTier: "explicit",
  };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--list" || arg === "--dry-run") options.list = true;
    else if (arg === "--print-cache-key") options.printCacheKey = true;
    else if (arg === "--auto-tune") options.autoTune = true;
    else if (arg === "--no-cache" || arg === "--fresh") options.noCache = true;
    else if (arg === "--changed-only") options.changedOnly = true;
    else if (arg === "--staged") options.staged = true;
    else if (arg.startsWith("--base=")) {
      const value = arg.slice("--base=".length);
      if (!value) throw new Error("--base 값을 지정하세요.");
      options.base = value;
    } else if (arg.startsWith("--changed-files=")) {
      const value = arg.slice("--changed-files=".length);
      options.changedFiles = value.split(",").map((item) => item.trim()).filter(Boolean);
    } else if (arg.startsWith("--worker-concurrency=")) {
      explicitWorkerConcurrency = numericOption(arg.slice("--worker-concurrency=".length), "--worker-concurrency", 1);
    } else if (["--project", "--report", "--heap-mb", "--max-source-bytes", "--base", "--changed-files", "--worker-concurrency"].includes(arg)) {
      const value = args[++index];
      if (!value || value.startsWith("--")) throw new Error(`${arg} 값을 지정하세요.`);
      if (arg === "--project") options.project = resolve(REPOSITORY_ROOT, value);
      else if (arg === "--report") {
        options.report = resolve(REPOSITORY_ROOT, value);
        explicitReport = true;
      } else if (arg === "--heap-mb") explicitHeapMb = numericOption(value, arg, MIN_SAFE_HEAP_MB);
      else if (arg === "--max-source-bytes") explicitMaxBytes = numericOption(value, arg, 1);
      else if (arg === "--worker-concurrency") explicitWorkerConcurrency = numericOption(value, arg, 1);
      else if (arg === "--base") options.base = value;
      else options.changedFiles = value.split(",").map((item) => item.trim()).filter(Boolean);
    } else throw new Error(`알 수 없는 인자: ${arg}`);
  }

  options.explicitHeap = explicitHeapMb !== undefined;
  options.explicitMaxBytes = explicitMaxBytes !== undefined;
  if (explicitWorkerConcurrency !== undefined) {
    options.explicitWorkerConcurrency = true;
    options.workerConcurrency = resolveWorkerConcurrency(
      explicitWorkerConcurrency,
      true,
      isCi ? undefined : freeMemoryBytes,
    );
    if (options.workerConcurrency < explicitWorkerConcurrency) {
      options.requestedWorkerConcurrency = explicitWorkerConcurrency;
    }
  }
  if (options.changedOnly && isCi) {
    options.changedOnly = false;
    options.changedOnlyBypassedForCi = true;
  }
  if (options.changedOnly && !explicitReport) {
    options.report = resolve(REPOSITORY_ROOT, "node_modules/.cache/typecheck-shards/report.changed-only.json");
  }

  const adaptive = resolveAdaptiveTypecheckLimits({
    totalMemoryBytes,
    freeMemoryBytes: perWorkerFreeForAdaptive(freeMemoryBytes, options.workerConcurrency),
    isCi,
  });
  if (options.autoTune) {
    if (isCi) {
      options.heapMb = explicitHeapMb !== undefined ? Math.min(explicitHeapMb, DEFAULT_HEAP_MB) : adaptive.heapMb;
      options.maxBytes = explicitMaxBytes ?? adaptive.maxBytes;
    } else if (adaptive.memoryClamped) {
      options.heapMb = adaptive.heapMb;
      options.maxBytes = explicitMaxBytes !== undefined
        ? (explicitHeapMb !== undefined && adaptive.heapMb >= explicitHeapMb && adaptive.heapMb >= 12288
          ? Math.max(explicitMaxBytes, adaptive.maxBytes)
          : Math.min(explicitMaxBytes, adaptive.maxBytes))
        : adaptive.maxBytes;
    } else {
      options.heapMb = explicitHeapMb !== undefined ? Math.max(explicitHeapMb, adaptive.heapMb) : adaptive.heapMb;
      options.maxBytes = explicitMaxBytes !== undefined ? Math.max(explicitMaxBytes, adaptive.maxBytes) : adaptive.maxBytes;
    }
    options.tuningTier = adaptive.tier;
  } else if (hasExplicitSecondArg && !isRuntimeConfig) {
    options.heapMb = explicitHeapMb ?? DEFAULT_HEAP_MB;
    options.maxBytes = explicitMaxBytes ?? DEFAULT_MAX_SOURCE_BYTES;
    options.tuningTier = "explicit";
  } else {
    options.heapMb = explicitHeapMb ?? adaptive.heapMb;
    options.maxBytes = explicitMaxBytes ?? adaptive.maxBytes;
    options.tuningTier = explicitHeapMb === undefined ? adaptive.tier : "explicit";
  }
  if (adaptive.memoryClamped && (explicitHeapMb === undefined || options.autoTune)) {
    options.memoryGuard = {
      clamped: true,
      requestedHeapMb: explicitHeapMb ?? adaptive.unclampedHeapMb,
      effectiveHeapMb: options.heapMb,
      freeMemoryGiB: adaptive.freeMemoryGiB,
      totalMemoryGiB: adaptive.totalMemoryGiB,
    };
  }
  // CI는 pnpm의 기존 명령을 그대로 호출한다. 설정된 환경값만 CLI의 기본 예산을 덮어쓴다.
  const maxSourceBytes = env.TOONSTUDIO_TYPECHECK_MAX_SOURCE_BYTES;
  if (maxSourceBytes !== undefined) {
    options.maxBytes = numericOption(maxSourceBytes, "TOONSTUDIO_TYPECHECK_MAX_SOURCE_BYTES", 1);
    options.explicitMaxBytes = true;
  }
  return options;
}

const CACHE_KEY_ROOT_FILES = new Set([
  "pnpm-lock.yaml",
  "tsconfig.json",
  "package.json",
  "eslint.config.mjs",
  "postcss.config.mjs",
]);
const CACHE_KEY_EXCLUDED_TREES = /^(?:\.github|apps\/api|artifacts|dist|worktrees|\.worktrees|\.claude\/worktrees)\//u;
const CACHE_KEY_NON_WEB_TREES = /^(?:docs|apps\/admin-web|apps\/mobile|apps\/desktop-sync|apps\/brush-lab)\//u;
const CACHE_KEY_SOURCE_EXTENSION = /\.(?:[cm]?[jt]sx?|jsonc?)$/u;

/** 루트 tsconfig.json 프로그램 입력에 영향을 줄 수 있는 Git 추적 경로를 판별한다. */
export function isTypecheckShardsCacheInputPath(relativePath) {
  if (typeof relativePath !== "string" || relativePath.length === 0) return false;
  if (CACHE_KEY_ROOT_FILES.has(relativePath)) return true;
  if (CACHE_KEY_EXCLUDED_TREES.test(relativePath)) return false;
  if (relativePath.endsWith(".mts")) return true;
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

function readExistingCheckpoint(reportPath) {
  if (!reportPath || !existsSync(reportPath)) return null;
  try {
    return JSON.parse(readFileSync(reportPath, "utf8"));
  } catch {
    return null;
  }
}

function describeWorkerFailure(result) {
  const detail = result.message?.trim();
  return `exit=${result.exit ?? "null"}, signal=${result.signal ?? "none"}${detail ? `: ${detail}` : "; worker stderr가 없습니다."}\n종료 원인을 해결한 뒤 pnpm typecheck를 다시 실행하세요.`;
}

function perWorkerFreeForAdaptive(freeMemoryBytes, workerConcurrency) {
  return freeMemoryBytes !== undefined && workerConcurrency > 1
    ? freeMemoryBytes / workerConcurrency
    : freeMemoryBytes;
}

function buildReusedCompleteReport(reuse, options, identity, fingerprint, onProgress, onCheckpoint) {
  const reusedReport = {
    ...reuse.report,
    limits: {
      workerConcurrency: options.workerConcurrency ?? 1,
      heapMb: options.heapMb,
      maxSourceBytes: options.maxBytes,
      tuningTier: options.tuningTier ?? "explicit",
    },
    cacheReuse: {
      mode: "complete",
      reusedFiles: identity.files.length,
      skippedShards: Array.isArray(reuse.report.workers) ? reuse.report.workers.length : 0,
    },
  };
  onProgress(
    `동일 fingerprint(${fingerprint.slice(0, 12)}) 완료 체크포인트 재사용: `
      + `${identity.files.length}/${identity.files.length}개, 진단 ${reusedReport.diagnostics.length}개`,
  );
  onCheckpoint(reusedReport);
  return reusedReport;
}

function createSemanticSessionState({ options, identity, fingerprint, reuse, preflight, combinedPreflight, onProgress, onCheckpoint }) {
  const report = {
    schemaVersion: 1,
    project: options.project,
    typescriptVersion: identity.version,
    limits: {
      workerConcurrency: options.workerConcurrency ?? 1,
      heapMb: options.heapMb,
      maxSourceBytes: options.maxBytes,
      tuningTier: options.tuningTier ?? "explicit",
    },
    fingerprint,
    identity,
    phases: {},
    workers: [],
    diagnostics: [],
    complete: false,
  };
  const checked = [];
  const diagnostics = [];
  let pending;

  if (reuse.mode === "partial") {
    report.phases.preflight = reuse.preflight;
    checked.push(...reuse.checkedGroups);
    diagnostics.push(reuse.preflight.diagnostics, ...reuse.shardDiagnostics);
    report.workers.push(...reuse.reusedWorkers);
    report.diagnostics = mergeDiagnostics(diagnostics);
    report.phases.semantic = { checkedFiles: checked.flat().length, expectedFiles: identity.files.length };
    report.cacheReuse = { mode: "partial", reusedFiles: reuse.checkedSet.size, reusedShards: reuse.reusedWorkers.length };
    onCheckpoint(report);
    onProgress(
      `동일 fingerprint(${fingerprint.slice(0, 12)}) 부분 체크포인트 이어달리기: `
        + `${reuse.checkedSet.size}/${identity.files.length}개(${reuse.reusedWorkers.length}개 샤드) 재사용`,
    );
    pending = partitionFiles(
      { ...identity, files: identity.files.filter((file) => !reuse.checkedSet.has(file.path)) },
      options.maxBytes,
    );
  } else {
    if (preflight.failed) throw new Error(`전역·구문 검사 실패: ${describeWorkerFailure(preflight)}`);
    if (preflight.fingerprint !== fingerprint) throw new Error("Preflight 입력 fingerprint가 일치하지 않습니다.");
    const effectivePreflight = combinedPreflight ?? preflight;
    report.phases.preflight = effectivePreflight;
    report.diagnostics = effectivePreflight.diagnostics;
    onCheckpoint(report);
    if (!effectivePreflight.semanticAllowed) return { blocked: true, report };
    diagnostics.push(effectivePreflight.diagnostics);
    pending = partitionFiles(identity, options.maxBytes);
  }
  return {
    blocked: false,
    report,
    identity,
    fingerprint,
    checked,
    checkedCount: checked.flat().length,
    diagnostics,
    pending,
    maxBytes: options.maxBytes,
  };
}

function applySemanticResult(state, files, result, onProgress, onCheckpoint) {
  if (result.failed) {
    if (result.memoryFailure && files.length > 1) {
      const split = repartitionFailedTypecheckShard(state.identity, files, state.pending, state.maxBytes);
      state.pending = split.pending;
      state.maxBytes = split.maxBytes;
      state.report.workers.push({ files, ...result, retry: "bisect" });
      onCheckpoint(state.report);
      onProgress(`메모리 한도로 ${files.length}개 그룹만 ${split.left.length}/${split.right.length}개로 나눕니다. 나머지 대기 그룹은 ${split.maxBytes}바이트 예산을 유지합니다.`);
      return "continue";
    }
    state.report.failure = { files, ...result };
    state.report.diagnostics = mergeDiagnostics(state.diagnostics);
    state.report.phases.semantic = { checkedFiles: state.checkedCount, expectedFiles: state.identity.files.length };
    return "abort";
  }
  if (result.fingerprint !== state.fingerprint) throw new Error("Worker 입력 fingerprint가 일치하지 않습니다.");
  assertCompleteCoverage(files, [result.checked]);
  state.checked.push(result.checked);
  state.checkedCount += result.checked.length;
  state.diagnostics.push(result.diagnostics);
  state.report.workers.push({
    files,
    checked: result.checked.length,
    fingerprint: state.fingerprint,
    diagnostics: result.diagnostics,
    elapsedMs: result.elapsedMs,
    peakRssBytes: result.peakRssBytes,
  });
  state.report.phases.semantic = { checkedFiles: state.checkedCount, expectedFiles: state.identity.files.length };
  state.report.diagnostics = mergeDiagnostics(state.diagnostics);
  onCheckpoint(state.report);
  onProgress(`샤드 완료: ${result.checked.length}개, ${(result.elapsedMs / 1000).toFixed(1)}초, peak RSS ${(result.peakRssBytes / 1024 ** 3).toFixed(2)}GiB, 진단 ${result.diagnostics.length}개`);
  return "continue";
}

function finalizeVerificationReport(state, finalResult, fastPhases) {
  if (finalResult.failed) throw new Error(`최종 입력 확인 실패: ${describeWorkerFailure(finalResult)}`);
  if ((fastPhases && !finalResult.matched) || finalResult.fingerprint !== state.fingerprint) {
    const reasonDetail = finalResult.reason ? ` (${finalResult.reason})` : "";
    throw new Error(`최종 입력 확인 실패${reasonDetail}: 검사 중 파일이 바뀌었거나 전체 프로그램을 다시 읽지 못했습니다.`);
  }
  state.report.phases.semantic = { checkedFiles: state.checkedCount, expectedFiles: state.identity.files.length };
  state.report.phases.finalSnapshot = fastPhases
    ? { fingerprint: finalResult.fingerprint, fastVerified: true }
    : { fingerprint: finalResult.fingerprint };
  state.report.diagnostics = mergeDiagnostics(state.diagnostics);
  state.report.complete = true;
  return state.report;
}

function* verifyInShardsPlan(options, onProgress = () => {}, onCheckpoint = () => {}) {
  const fastPhases = options.fastPhases === true;
  let identity;
  let fingerprint;
  let combinedPreflight = null;
  let reuse = { mode: "none" };

  if (
    fastPhases
    && !options.noCache
    && options.resumeCheckpoint?.identity
    && typeof options.resumeCheckpoint.fingerprint === "string"
  ) {
    const snap = yield {
      phase: "verify-snapshot",
      identity: options.resumeCheckpoint.identity,
      fingerprint: options.resumeCheckpoint.fingerprint,
    };
    if (!snap.failed && snap.matched === true && snap.fingerprint === options.resumeCheckpoint.fingerprint) {
      identity = snap.identity;
      fingerprint = snap.fingerprint;
      reuse = extractReusableCheckpoint(options.resumeCheckpoint, { project: options.project, identity, fingerprint });
    }
  }

  if (!identity) {
    if (fastPhases) {
      const combined = yield { phase: "inventory-preflight" };
      if (combined.failed) throw new Error(`전체 프로그램·사전 검사 실패: ${describeWorkerFailure(combined)}`);
      identity = combined.identity;
      fingerprint = combined.fingerprint;
      combinedPreflight = {
        fingerprint: combined.fingerprint,
        diagnostics: combined.diagnostics,
        semanticAllowed: combined.semanticAllowed,
        elapsedMs: combined.elapsedMs,
        peakRssBytes: combined.peakRssBytes,
      };
    } else {
      const inventory = yield { phase: "inventory" };
      if (inventory.failed) throw new Error(`전체 프로그램 목록 생성 실패: ${describeWorkerFailure(inventory)}`);
      identity = inventory.identity;
      fingerprint = inventory.fingerprint;
    }
    reuse = options.noCache
      ? { mode: "none" }
      : extractReusableCheckpoint(options.resumeCheckpoint, { project: options.project, identity, fingerprint });
  }

  if (reuse.mode === "complete") {
    return buildReusedCompleteReport(reuse, options, identity, fingerprint, onProgress, onCheckpoint);
  }

  let preflight = combinedPreflight;
  if (reuse.mode !== "partial" && !preflight) {
    preflight = yield { phase: "preflight", fingerprint };
  }
  const state = createSemanticSessionState({
    options, identity, fingerprint, reuse, preflight, combinedPreflight, onProgress, onCheckpoint,
  });
  if (state.blocked) return state.report;
  return { state, fastPhases };
}

/** Worker 실패·중복·미검사·입력 변경을 통과로 취급하지 않는다. */
export function verifyInShards(options, runWorker, onProgress = () => {}, onCheckpoint = () => {}) {
  const plan = verifyInShardsPlan(options, onProgress, onCheckpoint);
  let step = plan.next();
  while (!step.done) step = plan.next(runWorker(step.value));
  if (!step.value?.state) return step.value;
  const { state, fastPhases } = step.value;
  while (state.pending.length > 0) {
    const files = state.pending.shift();
    onProgress(`의미 검사: ${state.checkedCount}/${state.identity.files.length}개 완료, 다음 ${files.length}개`);
    const result = runWorker({ phase: "semantic", fingerprint: state.fingerprint, files });
    if (applySemanticResult(state, files, result, onProgress, onCheckpoint) === "abort") return state.report;
  }
  assertCompleteCoverage(state.identity.files.map((file) => file.path), state.checked);
  const finalResult = runWorker(
    fastPhases
      ? { phase: "verify-snapshot", identity: state.identity, fingerprint: state.fingerprint }
      : { phase: "inventory", fingerprint: state.fingerprint },
  );
  return finalizeVerificationReport(state, finalResult, fastPhases);
}

/** 비동기 영속 워커 풀(단일·다중 동시성)과 함께 실행하는 `verifyInShards`. 검증 규칙은 완전히 동일하다. */
export async function verifyInShardsAsync(options, runWorker, onProgress = () => {}, onCheckpoint = () => {}) {
  const plan = verifyInShardsPlan(options, onProgress, onCheckpoint);
  let step = plan.next();
  while (!step.done) step = plan.next(await runWorker(step.value));
  if (!step.value?.state) return step.value;
  const { state, fastPhases } = step.value;
  const concurrency = Math.max(1, options.workerConcurrency ?? 1);
  if (concurrency === 1 || state.pending.length <= 1) {
    while (state.pending.length > 0) {
      const files = state.pending.shift();
      onProgress(`의미 검사: ${state.checkedCount}/${state.identity.files.length}개 완료, 다음 ${files.length}개`);
      const result = await runWorker({ phase: "semantic", fingerprint: state.fingerprint, files });
      if (applySemanticResult(state, files, result, onProgress, onCheckpoint) === "abort") return state.report;
    }
  } else {
    let inFlight = 0;
    let aborted = false;
    let thrown = null;
    const waiters = [];
    const notify = () => { while (waiters.length > 0) waiters.shift()(); };
    const workerLoop = async () => {
      while (!aborted && !thrown) {
        const files = state.pending.shift();
        if (!files) {
          if (inFlight === 0) break;
          await new Promise((resolveWake) => waiters.push(resolveWake));
          continue;
        }
        inFlight += 1;
        try {
          onProgress(`의미 검사: ${state.checkedCount}/${state.identity.files.length}개 완료, 다음 ${files.length}개`);
          const result = await runWorker({ phase: "semantic", fingerprint: state.fingerprint, files });
          if (aborted || thrown) continue;
          if (applySemanticResult(state, files, result, onProgress, onCheckpoint) === "abort") aborted = true;
        } catch (error) {
          thrown = error;
        } finally {
          inFlight -= 1;
          notify();
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, state.pending.length) }, workerLoop));
    if (thrown) throw thrown;
    if (aborted) return state.report;
  }
  assertCompleteCoverage(state.identity.files.map((file) => file.path), state.checked);
  const finalResult = await runWorker(
    fastPhases
      ? { phase: "verify-snapshot", identity: state.identity, fingerprint: state.fingerprint }
      : { phase: "inventory", fingerprint: state.fingerprint },
  );
  return finalizeVerificationReport(state, finalResult, fastPhases);
}

// 시간 제한에 걸려도 마지막으로 완료한 샤드의 JSON을 잘라 쓰지 않는다.
function writeCheckpointFile(path, payload) {
  const next = `${path}.${process.pid}.tmp`;
  try {
    writeFileSync(next, payload);
    renameSync(next, path);
  } finally {
    rmSync(next, { force: true });
  }
}

export async function main(args = process.argv.slice(2)) {
  const parsedOptions = parseArguments(args);
  if (parsedOptions.printCacheKey) {
    process.stdout.write(`${computeTypecheckShardsCacheKey()}\n`);
    return 0;
  }
  const options = parsedOptions.list ? parsedOptions : resolveRuntimeExecutionBudget(parsedOptions);
  if (options.coreMemory) {
    const { capacityMb, availableMb } = options.coreMemory;
    process.stdout.write(`[typecheck-shards] Core 워커 예산 ${options.tuningTier}: 힙 ${options.heapMb}MiB, 샤드 ${options.maxBytes / MIB}MiB`
      + ` (워커 ${options.workerConcurrency}개, 시작 시 용량/가용 MiB ${capacityMb ?? "?"}/${availableMb ?? "?"})\n`);
  }
  if (options.changedOnlyBypassedForCi) {
    process.stdout.write("[typecheck-shards] CI 환경에서는 --changed-only를 비활성화하고 전체 샤드 타입 검사를 수행합니다.\n");
  }
  if (options.memoryGuard?.clamped) {
    const guard = options.memoryGuard;
    process.stdout.write(
      `[typecheck-shards] 가용 메모리(${guard.freeMemoryGiB}GiB / 전체 ${guard.totalMemoryGiB}GiB)에 맞춰 `
        + `워커 힙을 ${guard.requestedHeapMb}MB → ${guard.effectiveHeapMb}MB, 샤드 상한을 ${(options.maxBytes / MIB).toFixed(1)}MiB로 자동 조정했습니다.\n`,
    );
  }
  if (options.memoryWarning) {
    process.stderr.write(`[typecheck-shards] 경고: ${options.memoryWarning}\n`);
  }
  const scratch = mkdtempSync(resolve(tmpdir(), "toonstudio-typecheck-shards-"));
  let pool = null;
  try {
    let effectiveProject = options.project;
    let scope = "full";
    let changedTargetPlan = null;
    if (options.changedOnly) {
      changedTargetPlan = collectChangedTypecheckTargets({
        cwd: dirname(options.project),
        base: options.base,
        staged: options.staged,
        explicitFiles: options.changedFiles,
      });
      if (changedTargetPlan.mode === "empty") {
        process.stdout.write(`[typecheck-shards] ${changedTargetPlan.reason}\n`);
        return 0;
      }
      if (changedTargetPlan.mode === "fallback-full") {
        process.stdout.write(`[typecheck-shards] ${changedTargetPlan.reason}\n`);
      } else {
        effectiveProject = buildScopedTsconfig({
          project: options.project,
          files: changedTargetPlan.files,
          scratchDir: scratch,
        });
        scope = "changed-only";
        if (!options.explicitHeap) {
          const scopedCeilingMb = changedTargetPlan.files.length <= 20 ? 6144 : 8192;
          options.heapMb = Math.min(options.heapMb, scopedCeilingMb);
        }
        if (!options.explicitMaxBytes) options.maxBytes = Math.min(options.maxBytes, 4 * MIB);
        options.workerConcurrency = 1;
        process.stdout.write(
          `[typecheck-shards] 로컬 변경 범위 고속 검사(--changed-only): 대상 ${changedTargetPlan.files.length}개 파일 `
            + `(워커 힙 ${options.heapMb}MB · tier=${options.tuningTier})\n`,
        );
      }
    }
    const runOptions = {
      ...options,
      project: effectiveProject,
      noCache: scope === "changed-only" ? true : options.noCache,
    };
    if (runOptions.list) {
      const inventory = createWorkerRunner(runOptions, scratch)({ phase: "inventory" });
      if (inventory.failed) throw new Error(`전체 프로그램 목록 생성 실패: ${describeWorkerFailure(inventory)}`);
      partitionFiles(inventory.identity, runOptions.maxBytes).forEach((files, index) => process.stdout.write(`${index + 1}: ${files.length}개 파일\n`));
      return 0;
    }
    const freeGuard = process.env.CI || process.env.GITHUB_ACTIONS
      ? null
      : clampHeapToFreeMemory(runOptions.heapMb, runOptions.maxBytes, perWorkerFreeForAdaptive(readHostAvailableMemoryBytes(), runOptions.workerConcurrency ?? 1));
    const effectiveFreeCapMb = freeGuard?.safeFreeCapMb != null && String(runOptions.tuningTier ?? "").includes("+host-heap")
      ? Math.max(freeGuard.safeFreeCapMb, Math.floor(runOptions.heapMb * 0.95))
      : (freeGuard?.safeFreeCapMb ?? null);
    const recycleThresholds = resolveWorkerRecycleThresholds({ heapMb: runOptions.heapMb, safeFreeCapMb: effectiveFreeCapMb });
    const onProgress = (message) => process.stdout.write(`${message}\n`);
    pool = createPersistentWorkerPool(runOptions, scratch, { onProgress, recycleThresholds });
    const existingCheckpoint = runOptions.noCache ? null : readExistingCheckpoint(runOptions.report);
    mkdirSync(dirname(runOptions.report), { recursive: true });
    if (!existingCheckpoint) writeCheckpointFile(runOptions.report, `${JSON.stringify({ schemaVersion: 1, scope, project: runOptions.project, complete: false, status: "running" })}\n`);
    let cachedIdentityRef = null;
    let cachedIdentityJson = "";
    const serializeCheckpoint = (checkpoint) => {
      if (checkpoint.identity !== cachedIdentityRef) { cachedIdentityRef = checkpoint.identity; cachedIdentityJson = JSON.stringify(checkpoint.identity); }
      const rest = { ...checkpoint, scope };
      delete rest.identity;
      const restJson = JSON.stringify(rest);
      return `${restJson.slice(0, -1)},"identity":${cachedIdentityJson}}\n`;
    };
    const report = await verifyInShardsAsync(
      { ...runOptions, fastPhases: true, resumeCheckpoint: existingCheckpoint },
      (job) => pool.run(job),
      onProgress,
      (checkpoint) => writeCheckpointFile(runOptions.report, serializeCheckpoint(checkpoint)),
    );
    const finalizedReport = { ...report, scope };
    mkdirSync(dirname(runOptions.report), { recursive: true });
    writeCheckpointFile(runOptions.report, `${JSON.stringify(finalizedReport, null, 2)}\n`);
    for (const diagnostic of finalizedReport.diagnostics) {
      const location = diagnostic.file ? `${relative(REPOSITORY_ROOT, diagnostic.file)}(${diagnostic.line ?? 1},${diagnostic.column ?? 1})` : "전역";
      process.stderr.write(`${location} TS${diagnostic.code}: ${diagnostic.message}\n`);
    }
    const passed = finalizedReport.complete && finalizedReport.diagnostics.length === 0;
    const scopeLabel = scope === "changed-only" ? "변경 범위 타입 검사" : "전체 타입 검사";
    process.stdout.write(`${scopeLabel} ${passed ? "통과" : "실패"}: ${finalizedReport.phases.semantic?.checkedFiles ?? 0}/${finalizedReport.identity.files.length}개, 진단 ${finalizedReport.diagnostics.length}개. ${runOptions.report}\n`);
    if (finalizedReport.failure) process.stderr.write(`${describeWorkerFailure(finalizedReport.failure)}\n`);
    return passed ? 0 : 1;
  } catch (error) {
    if (!options.list) {
      mkdirSync(dirname(options.report), { recursive: true });
      writeFileSync(options.report, `${JSON.stringify({ schemaVersion: 1, project: options.project, complete: false, failure: error instanceof Error ? error.message : String(error) }, null, 2)}\n`);
    }
    throw error;
  } finally {
    await pool?.closeAll();
    rmSync(scratch, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main()
    .then((code) => { process.exitCode = code; })
    .catch((error) => {
      process.stderr.write(`전체 타입 검사 실패: ${error instanceof Error ? error.message : String(error)}\n`);
      process.exitCode = 2;
    });
}
