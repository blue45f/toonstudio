#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { accessSync, constants, mkdirSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  buildScopedTsconfig, collectChangedTypecheckTargets, isScopedWebTypecheckPath,
} from "./lib/typecheck-changed-scope.mjs";
import {
  clampHeapToFreeMemory, DEFAULT_HEAP_MB, DEFAULT_MAX_SOURCE_BYTES, FREE_MEMORY_HEADROOM_RATIO,
  MIB, MIN_SAFE_HEAP_MB, parseDarwinVmStatAvailableBytes, readHostAvailableMemoryBytes,
  resolveAdaptiveTypecheckLimits, resolveRuntimeExecutionBudget, resolveWorkerConcurrency,
  resolveWorkerRecycleThresholds,
} from "./lib/typecheck-memory-budget.mjs";
import {
  mergeRunnerShardReports, sliceRunnerShardGroups, validateRunnerShard,
  writeCheckpointFile, writeJsonAtomic,
} from "./lib/typecheck-runner-shards.mjs";
import { parseArguments as parseBaseArguments, perWorkerFreeForAdaptive } from "./lib/typecheck-shards-args.mjs";
import {
  assertCompleteCoverage, computeTypecheckShardsCacheKey, diagnosticKey, extractReusableCheckpoint,
  isTypecheckShardsCacheInputPath, mergeDiagnostics, readExistingCheckpoint, REPOSITORY_ROOT,
} from "./lib/typecheck-shards-checkpoint.mjs";
import { createPersistentWorkerPool, createWorkerRunner, spawnPersistentWorkerClient } from "./typecheck-shards-worker.mjs";
import { partitionFiles, repartitionFailedTypecheckShard } from "./lib/typecheck-shard-partition.mjs";

export const SUPPORTED_TYPECHECK_ENGINES = Object.freeze(["tsc", "tsgo"]);
const DEFAULT_TYPECHECK_ENGINE = "tsc";
const TSGO_BINARY_NAMES = process.platform === "win32" ? ["tsgo.exe", "tsgo.cmd", "tsgo"] : ["tsgo"];
const DEFAULT_TSGO_BIN = resolve(REPOSITORY_ROOT, "node_modules", ".bin", TSGO_BINARY_NAMES[0]);

function validateTypecheckEngine(value, sourceLabel) {
  if (value === "tsc" || value === "tsgo") return value;
  throw new Error(`지원하지 않는 ${sourceLabel} 값입니다: ${String(value)} (tsc 또는 tsgo만 허용)`);
}

function readEnvFromRuntimeConfig(runtimeOrEnv) {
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
  return isRuntimeConfig ? (runtimeOrEnv.env ?? process.env) : (runtimeOrEnv ?? process.env);
}

function extractEngineAndFilterArgs(args) {
  const filteredArgs = [];
  let explicitEngine;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg.startsWith("--engine=")) {
      const value = arg.slice("--engine=".length);
      if (!value) throw new Error("--engine 값을 지정하세요.");
      explicitEngine = validateTypecheckEngine(value, "--engine");
    } else if (arg === "--engine") {
      const value = args[++index];
      if (!value || value.startsWith("--")) throw new Error("--engine 값을 지정하세요.");
      explicitEngine = validateTypecheckEngine(value, "--engine");
    } else {
      filteredArgs.push(arg);
    }
  }
  return { filteredArgs, explicitEngine };
}

export function parseArguments(args, runtimeOrEnv) {
  const env = readEnvFromRuntimeConfig(runtimeOrEnv);
  const envEngineRaw = env.TOONSTUDIO_TYPECHECK_ENGINE;
  const envEngine = envEngineRaw !== undefined
    ? validateTypecheckEngine(envEngineRaw, "TOONSTUDIO_TYPECHECK_ENGINE")
    : undefined;
  const { filteredArgs, explicitEngine } = extractEngineAndFilterArgs(args);
  const parsed = parseBaseArguments(filteredArgs, runtimeOrEnv);
  return {
    ...parsed,
    engine: explicitEngine ?? envEngine ?? DEFAULT_TYPECHECK_ENGINE,
  };
}

function isExecutableFile(candidate) {
  try {
    if (!statSync(candidate).isFile()) return false;
    if (process.platform !== "win32") accessSync(candidate, constants.X_OK);
    return true;
  } catch {
    // 존재하지 않거나 실행 권한이 없는 후보는 무시한다.
    return false;
  }
}

export function resolveTsgoExecutable({
  env = process.env,
  localBin = DEFAULT_TSGO_BIN,
  isExecutable = isExecutableFile,
} = {}) {
  if (localBin && isExecutable(localBin)) return localBin;
  const pathValue = env?.PATH ?? "";
  for (const entry of pathValue.split(delimiter)) {
    if (!entry) continue;
    for (const binaryName of TSGO_BINARY_NAMES) {
      const candidate = join(entry, binaryName);
      if (isExecutable(candidate)) return candidate;
    }
  }
  return null;
}

export function parseTsgoOutput(output, cwd = REPOSITORY_ROOT) {
  const diagnostics = [];
  let current = null;
  for (const rawLine of String(output ?? "").split(/\r?\n/u)) {
    const fileMatch = /^(.+)\((\d+),(\d+)\):\s+(error|warning|message)\s+TS(\d+):\s+(.*)$/u.exec(rawLine);
    if (fileMatch) {
      const [, filePath, line, column, categoryName, code, message] = fileMatch;
      current = {
        code: Number(code),
        category: categoryName === "error" ? 1 : categoryName === "warning" ? 0 : 3,
        message,
        file: resolve(cwd, filePath),
        line: Number(line),
        column: Number(column),
      };
      diagnostics.push(current);
      continue;
    }
    const globalMatch = /^(error|warning|message)\s+TS(\d+):\s+(.*)$/u.exec(rawLine);
    if (globalMatch) {
      const [, categoryName, code, message] = globalMatch;
      current = {
        code: Number(code),
        category: categoryName === "error" ? 1 : categoryName === "warning" ? 0 : 3,
        message,
      };
      diagnostics.push(current);
      continue;
    }
    if (current && /^\s+\S/u.test(rawLine)) {
      current.message = `${current.message}\n${rawLine.trimStart()}`;
    } else {
      current = null;
    }
  }
  return diagnostics;
}

export function runTsgoTypecheck(
  options,
  {
    executable = resolveTsgoExecutable(),
    spawnSyncFn = spawnSync,
    cwd = dirname(options.project),
  } = {},
) {
  if (!executable) {
    throw new Error("tsgo 실행 파일을 찾을 수 없습니다. PATH 또는 node_modules/.bin/tsgo를 확인하세요.");
  }
  const started = Date.now();
  const result = spawnSyncFn(
    executable,
    ["--project", options.project, "--noEmit", "--pretty", "false"],
    { cwd, encoding: "utf8", maxBuffer: 64 * MIB },
  );
  if (result.error) {
    throw new Error(`tsgo 실행 실패: ${result.error.message}`, { cause: result.error });
  }
  if (result.signal) {
    throw new Error(`tsgo 프로세스가 시그널(${result.signal})로 종료됐습니다.`);
  }
  const combinedOutput = [result.stdout, result.stderr].filter(Boolean).join("\n");
  const diagnostics = parseTsgoOutput(combinedOutput, cwd);
  const elapsedMs = Date.now() - started;
  if (result.status !== 0 && diagnostics.length === 0) {
    const detail = combinedOutput.trim().slice(-2000) || `exit=${result.status ?? "null"}`;
    throw new Error(`tsgo가 진단 없이 비정상 종료했습니다(exit=${result.status ?? "null"}): ${detail}`);
  }
  return {
    schemaVersion: 1,
    engine: "tsgo",
    executable,
    scope: options.scope ?? "full",
    project: options.project,
    complete: result.status === 0,
    diagnostics,
    elapsedMs,
  };
}

export {
  assertCompleteCoverage, buildScopedTsconfig, clampHeapToFreeMemory, collectChangedTypecheckTargets,
  computeTypecheckShardsCacheKey, createPersistentWorkerPool, DEFAULT_HEAP_MB, DEFAULT_MAX_SOURCE_BYTES,
  diagnosticKey, extractReusableCheckpoint, FREE_MEMORY_HEADROOM_RATIO, isScopedWebTypecheckPath,
  isTypecheckShardsCacheInputPath, mergeDiagnostics, mergeRunnerShardReports, MIN_SAFE_HEAP_MB,
  parseDarwinVmStatAvailableBytes, partitionFiles, readHostAvailableMemoryBytes, REPOSITORY_ROOT,
  resolveAdaptiveTypecheckLimits, resolveRuntimeExecutionBudget, resolveWorkerConcurrency,
  resolveWorkerRecycleThresholds, spawnPersistentWorkerClient,
};

function describeWorkerFailure(result) {
  const detail = result.message?.trim();
  return `exit=${result.exit ?? "null"}, signal=${result.signal ?? "none"}${detail ? `: ${detail}` : "; worker stderr가 없습니다."}\n종료 원인을 해결한 뒤 pnpm typecheck를 다시 실행하세요.`;
}

function buildReusedCompleteReport(reuse, options, identity, fingerprint, onProgress, onCheckpoint) {
  const reusedReport = {
    ...reuse.report,
    ...(options.runnerShard ? { reusedComplete: true, scope: reuse.report.scope ?? "full" } : {}),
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

function createSemanticSessionState({
  options,
  identity,
  fingerprint,
  reuse,
  preflight,
  combinedPreflight,
  runnerShard,
  onProgress,
  onCheckpoint,
}) {
  const report = {
    schemaVersion: 1,
    ...(runnerShard ? { scope: "runner-shard" } : {}),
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
  let expectedFiles = identity.files.map((file) => file.path);

  if (reuse.mode === "partial") {
    report.phases.preflight = reuse.preflight;
    checked.push(...reuse.checkedGroups);
    diagnostics.push(reuse.preflight.diagnostics, ...reuse.shardDiagnostics);
    report.workers.push(...reuse.reusedWorkers);
    report.diagnostics = mergeDiagnostics(diagnostics);
    report.phases.semantic = { checkedFiles: checked.flat().length, expectedFiles: expectedFiles.length };
    report.cacheReuse = { mode: "partial", reusedFiles: reuse.checkedSet.size, reusedShards: reuse.reusedWorkers.length };
    onCheckpoint(report);
    onProgress(
      `동일 fingerprint(${fingerprint.slice(0, 12)}) 부분 체크포인트 이어달리기: `
        + `${reuse.checkedSet.size}/${identity.files.length}개(${reuse.reusedWorkers.length}개 샤드) 재사용`,
    );
    pending = partitionFiles(
      { ...identity, files: identity.files.filter((file) => !reuse.checkedSet.has(file.path)) },
      options.maxBytes,
      options.maxActiveFiles,
    );
  } else {
    if (preflight.failed) throw new Error(`전역·구문 검사 실패: ${describeWorkerFailure(preflight)}`);
    if (preflight.fingerprint !== fingerprint) throw new Error("Preflight 입력 fingerprint가 일치하지 않습니다.");
    const effectivePreflight = combinedPreflight ?? preflight;
    report.phases.preflight = effectivePreflight;
    report.diagnostics = effectivePreflight.diagnostics;
    if (!effectivePreflight.semanticAllowed) {
      if (runnerShard) {
        report.runnerShard = {
          index: runnerShard.index,
          count: runnerShard.count,
          totalGroups: 0,
          assignedFileCount: 0,
        };
        report.phases.semantic = { checkedFiles: 0, expectedFiles: 0 };
      }
      onCheckpoint(report);
      return { blocked: true, report };
    }
    diagnostics.push(effectivePreflight.diagnostics);
    const allGroups = partitionFiles(identity, options.maxBytes, options.maxActiveFiles);
    pending = runnerShard ? sliceRunnerShardGroups(allGroups, runnerShard) : allGroups;
    if (runnerShard) {
      expectedFiles = pending.flat();
      report.runnerShard = {
        index: runnerShard.index,
        count: runnerShard.count,
        totalGroups: allGroups.length,
        assignedFileCount: expectedFiles.length,
      };
      report.phases.semantic = { checkedFiles: 0, expectedFiles: expectedFiles.length };
    }
    onCheckpoint(report);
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
    expectedFiles,
    expectedFileCount: expectedFiles.length,
    runnerShard,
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
    state.report.phases.semantic = { checkedFiles: state.checkedCount, expectedFiles: state.expectedFileCount };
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
  state.report.phases.semantic = { checkedFiles: state.checkedCount, expectedFiles: state.expectedFileCount };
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
  state.report.phases.semantic = { checkedFiles: state.checkedCount, expectedFiles: state.expectedFileCount };
  state.report.phases.finalSnapshot = fastPhases
    ? { fingerprint: finalResult.fingerprint, fastVerified: true }
    : { fingerprint: finalResult.fingerprint };
  state.report.diagnostics = mergeDiagnostics(state.diagnostics);
  state.report.complete = !state.runnerShard;
  return state.report;
}

function* verifyInShardsPlan(options, onProgress = () => {}, onCheckpoint = () => {}) {
  const fastPhases = options.fastPhases === true;
  const runnerShard = validateRunnerShard(options.runnerShard);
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
    return buildReusedCompleteReport(
      reuse,
      { ...options, runnerShard },
      identity,
      fingerprint,
      onProgress,
      onCheckpoint,
    );
  }
  if (runnerShard && reuse.mode === "partial") {
    reuse = { mode: "none" };
  }

  let preflight = combinedPreflight;
  if (reuse.mode !== "partial" && !preflight) {
    preflight = yield { phase: "preflight", fingerprint };
  }
  const state = createSemanticSessionState({
    options, identity, fingerprint, reuse, preflight, combinedPreflight, runnerShard, onProgress, onCheckpoint,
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
    onProgress(`의미 검사: ${state.checkedCount}/${state.expectedFileCount}개 완료, 다음 ${files.length}개`);
    const result = runWorker({ phase: "semantic", fingerprint: state.fingerprint, files });
    if (applySemanticResult(state, files, result, onProgress, onCheckpoint) === "abort") return state.report;
  }
  assertCompleteCoverage(state.expectedFiles, state.checked);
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
      onProgress(`의미 검사: ${state.checkedCount}/${state.expectedFileCount}개 완료, 다음 ${files.length}개`);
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
          onProgress(`의미 검사: ${state.checkedCount}/${state.expectedFileCount}개 완료, 다음 ${files.length}개`);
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
  assertCompleteCoverage(state.expectedFiles, state.checked);
  const finalResult = await runWorker(
    fastPhases
      ? { phase: "verify-snapshot", identity: state.identity, fingerprint: state.fingerprint }
      : { phase: "inventory", fingerprint: state.fingerprint },
  );
  return finalizeVerificationReport(state, finalResult, fastPhases);
}



function resolveCheckpointForRun(runOptions) {
  if (runOptions.noCache) return null;
  const direct = readExistingCheckpoint(runOptions.report);
  if (direct && (!runOptions.runnerShard || direct.complete === true)) return direct;
  if (!runOptions.runnerShard) return null;
  const candidates = [resolve(dirname(runOptions.report), "report.json")];
  if (runOptions.project === resolve(REPOSITORY_ROOT, "tsconfig.json")) {
    candidates.push(resolve(REPOSITORY_ROOT, "node_modules/.cache/typecheck-shards/report.json"));
  }
  for (const candidatePath of candidates) {
    if (candidatePath === runOptions.report) continue;
    const candidate = readExistingCheckpoint(candidatePath);
    if (candidate?.complete === true && !candidate.failure && candidate.project === runOptions.project) {
      return candidate;
    }
  }
  return null;
}

function isRunPassed(report, options) {
  if (report.failure || report.diagnostics.length > 0) return false;
  if (options.runnerShard && !report.reusedComplete) {
    return report.phases?.preflight?.semanticAllowed === true
      && report.phases?.finalSnapshot?.fingerprint === report.fingerprint
      && report.phases?.semantic?.checkedFiles === report.runnerShard?.assignedFileCount;
  }
  return report.complete === true;
}

function printDiagnosticsToStderr(diagnostics) {
  for (const diagnostic of diagnostics) {
    const location = diagnostic.file
      ? `${relative(REPOSITORY_ROOT, diagnostic.file)}(${diagnostic.line ?? 1},${diagnostic.column ?? 1})`
      : "전역";
    process.stderr.write(`${location} TS${diagnostic.code}: ${diagnostic.message}\n`);
  }
}

function printVerificationSummary(report, reportPath, passed, label) {
  printDiagnosticsToStderr(report.diagnostics);
  const denom = report.scope === "runner-shard"
    ? (report.runnerShard?.assignedFileCount ?? 0)
    : (report.identity?.files?.length ?? 0);
  process.stdout.write(
    `${label} ${passed ? "통과" : "실패"}: ${report.phases?.semantic?.checkedFiles ?? 0}/${denom}개, `
      + `진단 ${report.diagnostics.length}개. ${reportPath}\n`,
  );
  if (report.failure) process.stderr.write(`${describeWorkerFailure(report.failure)}\n`);
}

function printTsgoSummary(report, reportPath, passed) {
  printDiagnosticsToStderr(report.diagnostics);
  const scopeLabel = report.scope === "changed-only" ? "변경 범위 tsgo 타입 검사" : "전체 tsgo 타입 검사";
  process.stdout.write(
    `${scopeLabel} ${passed ? "통과" : "실패"}: 진단 ${report.diagnostics.length}개 (${(report.elapsedMs / 1000).toFixed(1)}초). ${reportPath}\n`,
  );
}

export async function main(args = process.argv.slice(2)) {
  const parsedOptions = parseArguments(args);
  if (parsedOptions.printCacheKey) {
    process.stdout.write(`${computeTypecheckShardsCacheKey()}\n`);
    return 0;
  }
  if (parsedOptions.mergeRunnerShards) {
    if (parsedOptions.engine === "tsgo") {
      throw new Error("--engine=tsgo는 --merge-runner-shards와 함께 사용할 수 없습니다.");
    }
    try {
      const mergedReport = mergeRunnerShardReports({
        dir: parsedOptions.mergeRunnerShards,
        shardCount: parsedOptions.shardCount,
        reportPath: parsedOptions.report,
        project: parsedOptions.project,
      });
      const passed = mergedReport.complete && mergedReport.diagnostics.length === 0;
      printVerificationSummary(mergedReport, parsedOptions.report, passed, "분산 샤드 병합");
      return passed ? 0 : 1;
    } catch (error) {
      writeJsonAtomic(parsedOptions.report, {
        schemaVersion: 1,
        project: parsedOptions.project,
        complete: false,
        failure: error instanceof Error ? error.message : String(error),
      });
      throw error;
    }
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
    let tsgoExecutable = null;
    if (options.engine === "tsgo") {
      if (options.list || options.runnerShard) {
        throw new Error("--engine=tsgo는 --runner-shard 및 --list를 지원하지 않습니다.");
      }
      tsgoExecutable = resolveTsgoExecutable();
      if (!tsgoExecutable) {
        throw new Error("tsgo 실행 파일을 찾을 수 없습니다. PATH 또는 node_modules/.bin/tsgo를 확인하세요.");
      }
    }
    let effectiveProject = options.project;
    let scope = options.runnerShard ? "runner-shard" : "full";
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
    if (options.engine === "tsgo") {
      const tsgoReport = runTsgoTypecheck(
        { project: effectiveProject, scope },
        { executable: tsgoExecutable, cwd: dirname(options.project) },
      );
      writeJsonAtomic(options.report, tsgoReport);
      const passed = tsgoReport.complete === true && tsgoReport.diagnostics.length === 0;
      printTsgoSummary(tsgoReport, options.report, passed);
      return passed ? 0 : 1;
    }
    const runOptions = {
      ...options,
      project: effectiveProject,
      noCache: scope === "changed-only" ? true : options.noCache,
    };
    if (runOptions.list) {
      const inventory = createWorkerRunner(runOptions, scratch)({ phase: "inventory" });
      if (inventory.failed) throw new Error(`전체 프로그램 목록 생성 실패: ${describeWorkerFailure(inventory)}`);
      const allGroups = partitionFiles(inventory.identity, runOptions.maxBytes, runOptions.maxActiveFiles);
      const groups = runOptions.runnerShard
        ? sliceRunnerShardGroups(allGroups, runOptions.runnerShard)
        : allGroups;
      groups.forEach((files, index) => process.stdout.write(`${index + 1}: ${files.length}개 파일\n`));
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
    const existingCheckpoint = resolveCheckpointForRun(runOptions);
    mkdirSync(dirname(runOptions.report), { recursive: true });
    if (!existingCheckpoint) writeCheckpointFile(runOptions.report, `${JSON.stringify({ schemaVersion: 1, scope, project: runOptions.project, complete: false, status: "running" })}\n`);
    let cachedIdentityRef = null;
    let cachedIdentityJson = "";
    const serializeCheckpoint = (checkpoint) => {
      if (checkpoint.identity !== cachedIdentityRef) { cachedIdentityRef = checkpoint.identity; cachedIdentityJson = JSON.stringify(checkpoint.identity); }
      const effectiveScope = checkpoint.reusedComplete ? (checkpoint.scope ?? "full") : scope;
      const rest = { ...checkpoint, scope: effectiveScope };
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
    const effectiveScope = report.reusedComplete ? (report.scope ?? "full") : scope;
    const finalizedReport = { ...report, scope: effectiveScope };
    writeJsonAtomic(runOptions.report, finalizedReport);
    const passed = isRunPassed(finalizedReport, runOptions);
    const scopeLabel = finalizedReport.scope === "changed-only"
      ? "변경 범위 타입 검사"
      : finalizedReport.scope === "runner-shard"
        ? `분산 샤드(${runOptions.runnerShard.index}/${runOptions.runnerShard.count}) 타입 검사`
        : "전체 타입 검사";
    printVerificationSummary(finalizedReport, runOptions.report, passed, scopeLabel);
    return passed ? 0 : 1;
  } catch (error) {
    if (!options.list) {
      writeJsonAtomic(options.report, {
        schemaVersion: 1,
        project: options.project,
        complete: false,
        failure: error instanceof Error ? error.message : String(error),
      });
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
