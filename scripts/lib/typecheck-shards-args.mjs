import { totalmem } from "node:os";
import { resolve } from "node:path";

import {
  DEFAULT_HEAP_MB,
  DEFAULT_MAX_SOURCE_BYTES,
  MIN_SAFE_HEAP_MB,
  readHostAvailableMemoryBytes,
  resolveAdaptiveTypecheckLimits,
  resolveWorkerConcurrency,
} from "./typecheck-memory-budget.mjs";
import { REPOSITORY_ROOT } from "./typecheck-shards-checkpoint.mjs";

function numericOption(value, name, minimum) {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < minimum) throw new Error(`${name}는 ${minimum} 이상의 정수여야 합니다.`);
  return number;
}

function parseRunnerShard(value) {
  const match = /^(\d+)\/(\d+)$/u.exec(value);
  if (!match) {
    throw new Error(`--runner-shard는 <k/N> 형식의 정수여야 합니다: ${value}`);
  }
  const index = Number(match[1]);
  const count = Number(match[2]);
  if (!Number.isSafeInteger(index) || !Number.isSafeInteger(count) || count < 2 || index < 1 || index > count) {
    throw new Error(`--runner-shard는 1 <= k <= N, N >= 2를 만족해야 합니다: ${value}`);
  }
  return { index, count };
}

export function perWorkerFreeForAdaptive(freeMemoryBytes, workerConcurrency) {
  return freeMemoryBytes !== undefined && workerConcurrency > 1
    ? freeMemoryBytes / workerConcurrency
    : freeMemoryBytes;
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
  let explicitMaxActiveFiles;
  let explicitWorkerConcurrency;
  let explicitReport = false;
  const options = {
    project: resolve(REPOSITORY_ROOT, "tsconfig.json"),
    report: resolve(REPOSITORY_ROOT, "node_modules/.cache/typecheck-shards/report.json"),
    heapMb: DEFAULT_HEAP_MB,
    maxBytes: DEFAULT_MAX_SOURCE_BYTES,
    maxActiveFiles: Infinity,
    list: false,
    printCacheKey: false,
    autoTune: env.TOONSTUDIO_TYPECHECK_AUTO_TUNE === "1",
    noCache: env.TOONSTUDIO_TYPECHECK_NO_CACHE === "1",
    changedOnly: false,
    staged: false,
    base: env.HARNESS_BASE || "origin/main",
    changedFiles: null,
    runnerShard: null,
    mergeRunnerShards: null,
    shardCount: null,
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
    } else if (arg.startsWith("--max-active-files=")) {
      const value = arg.slice("--max-active-files=".length);
      if (!value) throw new Error("--max-active-files 값을 지정하세요.");
      explicitMaxActiveFiles = numericOption(value, "--max-active-files", 1);
    } else if (arg.startsWith("--worker-concurrency=")) {
      explicitWorkerConcurrency = numericOption(arg.slice("--worker-concurrency=".length), "--worker-concurrency", 1);
    } else if (arg.startsWith("--runner-shard=")) {
      const value = arg.slice("--runner-shard=".length);
      if (!value) throw new Error("--runner-shard 값을 지정하세요.");
      options.runnerShard = parseRunnerShard(value);
    } else if (arg.startsWith("--merge-runner-shards=")) {
      const value = arg.slice("--merge-runner-shards=".length);
      if (!value) throw new Error("--merge-runner-shards 값을 지정하세요.");
      options.mergeRunnerShards = resolve(REPOSITORY_ROOT, value);
    } else if (arg.startsWith("--shard-count=")) {
      const value = arg.slice("--shard-count=".length);
      if (!value) throw new Error("--shard-count 값을 지정하세요.");
      options.shardCount = numericOption(value, "--shard-count", 2);
    } else if ([
      "--project",
      "--report",
      "--heap-mb",
      "--max-source-bytes",
      "--max-active-files",
      "--base",
      "--changed-files",
      "--worker-concurrency",
      "--runner-shard",
      "--merge-runner-shards",
      "--shard-count",
    ].includes(arg)) {
      const value = args[++index];
      if (!value || value.startsWith("--")) throw new Error(`${arg} 값을 지정하세요.`);
      if (arg === "--project") options.project = resolve(REPOSITORY_ROOT, value);
      else if (arg === "--report") {
        options.report = resolve(REPOSITORY_ROOT, value);
        explicitReport = true;
      } else if (arg === "--heap-mb") explicitHeapMb = numericOption(value, arg, MIN_SAFE_HEAP_MB);
      else if (arg === "--max-source-bytes") explicitMaxBytes = numericOption(value, arg, 1);
      else if (arg === "--max-active-files") explicitMaxActiveFiles = numericOption(value, arg, 1);
      else if (arg === "--worker-concurrency") explicitWorkerConcurrency = numericOption(value, arg, 1);
      else if (arg === "--runner-shard") options.runnerShard = parseRunnerShard(value);
      else if (arg === "--merge-runner-shards") options.mergeRunnerShards = resolve(REPOSITORY_ROOT, value);
      else if (arg === "--shard-count") options.shardCount = numericOption(value, arg, 2);
      else if (arg === "--base") options.base = value;
      else options.changedFiles = value.split(",").map((item) => item.trim()).filter(Boolean);
    } else throw new Error(`알 수 없는 인자: ${arg}`);
  }

  if (options.runnerShard && options.changedOnly) {
    throw new Error("--runner-shard는 --changed-only와 함께 사용할 수 없습니다.");
  }
  if (options.mergeRunnerShards && options.runnerShard) {
    throw new Error("--merge-runner-shards는 --runner-shard와 함께 사용할 수 없습니다.");
  }
  if (options.mergeRunnerShards && options.changedOnly) {
    throw new Error("--merge-runner-shards는 --changed-only와 함께 사용할 수 없습니다.");
  }
  if (options.mergeRunnerShards && options.shardCount === null) {
    throw new Error("--merge-runner-shards 사용 시 --shard-count <N>을 함께 지정해야 합니다.");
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
  if (explicitMaxActiveFiles !== undefined) {
    options.maxActiveFiles = explicitMaxActiveFiles;
  }
  const maxActiveFiles = env.TOONSTUDIO_TYPECHECK_MAX_ACTIVE_FILES;
  if (maxActiveFiles !== undefined) {
    options.maxActiveFiles = numericOption(maxActiveFiles, "TOONSTUDIO_TYPECHECK_MAX_ACTIVE_FILES", 1);
  }
  return options;
}
