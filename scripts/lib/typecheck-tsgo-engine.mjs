import { spawnSync } from "node:child_process";
import { accessSync, constants, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { cpus, tmpdir, totalmem } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";

import { MIB, readHostAvailableMemoryBytes } from "./typecheck-memory-budget.mjs";
import { REPOSITORY_ROOT } from "./typecheck-shards-checkpoint.mjs";

export const SUPPORTED_TYPECHECK_ENGINES = Object.freeze(["tsc", "tsgo"]);
export const DEFAULT_TSGO_LOCK_DIR = resolve(tmpdir(), "toonstudio-tsgo-host.lock");
const GIB = 1024 * MIB;
const DEFAULT_TSGO_LOCK_TIMEOUT_MS = 15 * 60 * 1000;
const DEFAULT_TSGO_LOCK_POLL_MS = 250;
const DEFAULT_TSGO_LOCK_STALE_MS = 10 * 60 * 1000;
const SLEEP_BUFFER = new Int32Array(new SharedArrayBuffer(4));
export const DEFAULT_TYPECHECK_ENGINE = "tsgo";
const TSGO_BINARY_NAMES = process.platform === "win32" ? ["tsgo.exe", "tsgo.cmd", "tsgo"] : ["tsgo"];
export const DEFAULT_TSGO_BIN = resolve(REPOSITORY_ROOT, "node_modules", ".bin", TSGO_BINARY_NAMES[0]);

export function validateTypecheckEngine(value, sourceLabel) {
  if (value === "tsc" || value === "tsgo") return value;
  throw new Error(`지원하지 않는 ${sourceLabel} 값입니다: ${String(value)} (tsc 또는 tsgo만 허용)`);
}

export function isExecutableFile(candidate) {
  try {
    if (!statSync(candidate).isFile()) return false;
    if (process.platform !== "win32") accessSync(candidate, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

// Distributed checkpoints, cache keys and file lists use the TypeScript API.
// Otherwise resolve the binary (workspace or PATH) at execution, failing closed.
export function resolveDefaultTypecheckEngine(parsed) {
  if (parsed?.list || parsed?.runnerShard || parsed?.mergeRunnerShards || parsed?.printCacheKey) return "tsc";
  return DEFAULT_TYPECHECK_ENGINE;
}

export function resolveTsgoExecutable({
  env = process.env,
  localBin = env?.TOONSTUDIO_TSGO_BIN !== undefined ? env.TOONSTUDIO_TSGO_BIN : DEFAULT_TSGO_BIN,
  isExecutable = isExecutableFile,
} = {}) {
  if (localBin && isExecutable(localBin)) return localBin;
  const pathValue = env?.PATH ?? "";
  for (const entry of pathValue.split(delimiter)) {
    if (!entry) continue;
    for (const binaryName of TSGO_BINARY_NAMES) {
      const candidate = resolve(entry, binaryName);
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
      current = { code: Number(code), category: categoryName === "error" ? 1 : categoryName === "warning" ? 0 : 3, message };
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

function syncSleepMs(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return;
  Atomics.wait(SLEEP_BUFFER, 0, 0, Math.floor(ms));
}

function isProcessAlive(pid, killFn = (targetPid) => process.kill(targetPid, 0)) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    killFn(pid);
    return true;
  } catch (error) {
    return error?.code === "EPERM";
  }
}

export function resolveTsgoLockDir(env = process.env) {
  const configured = env?.TOONSTUDIO_TSGO_LOCK_DIR ? String(env.TOONSTUDIO_TSGO_LOCK_DIR).trim() : "";
  return configured ? resolve(configured) : DEFAULT_TSGO_LOCK_DIR;
}

// Go accepts nonnegative integer byte counts and binary units, not decimal GB.
function goMemoryBytes(value) {
  const match = /^([0-9]+)(B|KiB|MiB|GiB|TiB)?$/u.exec(value);
  if (!match) return null;
  const multipliers = { B: 1, KiB: 1024, MiB: MIB, GiB: GIB, TiB: 1024 * GIB };
  const bytes = Number(match[1]) * multipliers[match[2] ?? "B"];
  return Number.isSafeInteger(bytes) ? bytes : null;
}

function boundedGoInteger(value, ceiling, min) {
  if (!/^[0-9]+$/u.test(value)) return String(ceiling);
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= min && parsed <= ceiling
    ? value : String(ceiling);
}

export function resolveTsgoRuntimeBudget({
  env = process.env,
  isCi = Boolean(env?.CI && env.CI !== "0" && env.CI !== "false"),
  totalMemoryBytes = totalmem(),
  availableMemoryBytes = readHostAvailableMemoryBytes(),
  cpuCount = cpus().length,
  scope = "full",
} = {}) {
  const totalBytes = Number.isFinite(totalMemoryBytes) && totalMemoryBytes > 0 ? totalMemoryBytes : 16 * GIB;
  const totalMb = Math.floor(totalBytes / MIB);
  const availableMb = Number.isFinite(availableMemoryBytes) && availableMemoryBytes >= 0
    ? Math.floor(availableMemoryBytes / MIB)
    : null;
  if (isCi && totalBytes <= 18 * GIB) {
    // GOMEMLIMIT is a soft target. Leave headroom for live data and the runner, even with inherited Go settings.
    const usableMb = Math.min(totalMb, availableMb ?? totalMb);
    const limitMb = Math.max(512, Math.min(3072, Math.floor(usableMb * 0.45)));
    return {
      gomemlimit: `${limitMb}MiB`, gogc: "50", gomaxprocs: "2",
      checkers: 1, singleThreaded: true, availableMb, totalMb,
    };
  }
  const ceilingMb = isCi ? 6144 : (scope === "changed-only" ? 2048 : 4608);
  const physicalCapMb = Math.max(1024, Math.floor(totalMb * (isCi ? 0.65 : 0.45)));
  const freeCapMb = availableMb !== null
    ? Math.max(1024, Math.floor(availableMb * (isCi ? 0.6 : 0.45)))
    : ceilingMb;
  const computedMemMb = Math.max(1024, Math.min(ceilingMb, physicalCapMb, freeCapMb));
  const explicitMem = env?.GOMEMLIMIT ? String(env.GOMEMLIMIT).trim() : "";
  const explicitGc = env?.GOGC ? String(env.GOGC).trim() : "";
  const explicitProcs = env?.GOMAXPROCS ? String(env.GOMAXPROCS).trim() : "";
  const explicitCheckers = env?.TOONSTUDIO_TSGO_CHECKERS ? Number(env.TOONSTUDIO_TSGO_CHECKERS) : null;
  const tightFreeMemory = availableMb !== null && availableMb < 10240;
  const hasExplicitCheckers = Number.isInteger(explicitCheckers) && explicitCheckers >= 1;
  // 32GiB 이하 개발 호스트는 IDE·브라우저·Rust와 메모리를 공유한다.
  // 전체 프로젝트의 다중 체커를 기본값으로 두지 않는다. 명시적 병렬 선택은 유지한다.
  const serialDesktop = !isCi && totalBytes <= 32 * GIB
    && !(hasExplicitCheckers && explicitCheckers > 1);
  const checkers = hasExplicitCheckers
    ? explicitCheckers
    : (serialDesktop ? 1 : (isCi || (scope !== "changed-only" && !tightFreeMemory) ? 2 : 1));
  const singleThreaded = env?.TOONSTUDIO_TSGO_SINGLE_THREADED === "1"
    || serialDesktop
    || (!isCi && (scope === "changed-only" || (availableMb !== null && availableMb < 4096)));
  const defaultProcs = !serialDesktop && (isCi || (scope !== "changed-only" && !tightFreeMemory))
    ? String(Math.min(4, Math.max(2, cpuCount)))
    : "2";
  const localMemoryCap = !isCi && totalBytes <= 32 * GIB;
  const explicitMemBytes = goMemoryBytes(explicitMem);
  const defaultMem = `${computedMemMb}MiB`;
  const defaultGc = !serialDesktop && (isCi || scope !== "changed-only") ? "75" : "50";
  // Inherited Go globals can otherwise undo the local desktop budget. Explicit
  // project checker parallelism remains opt-in, but never lifts the memory cap.
  return {
    gomemlimit: localMemoryCap
      ? (explicitMemBytes !== null && explicitMemBytes <= computedMemMb * MIB ? explicitMem : defaultMem)
      : explicitMem || defaultMem,
    gogc: serialDesktop ? boundedGoInteger(explicitGc, Number(defaultGc), 0) : explicitGc || defaultGc,
    gomaxprocs: serialDesktop ? boundedGoInteger(explicitProcs, Number(defaultProcs), 1) : explicitProcs || defaultProcs,
    checkers,
    singleThreaded,
    availableMb,
    totalMb,
  };
}

export function applyTsgoBudgetToEnv(baseEnv = process.env, budget = resolveTsgoRuntimeBudget({ env: baseEnv })) {
  return {
    ...baseEnv,
    GOMEMLIMIT: budget.gomemlimit,
    GOGC: budget.gogc,
    GOMAXPROCS: budget.gomaxprocs,
  };
}

export function appendTsgoBudgetArgs(baseArgs, budget) {
  const args = [...baseArgs];
  const hasExplicitConcurrency = args.some(
    (token) => token === "--singleThreaded" || token === "--checkers" || String(token).startsWith("--checkers="),
  );
  if (hasExplicitConcurrency) return args;
  if (budget.singleThreaded) {
    args.push("--singleThreaded");
  } else {
    args.push("--checkers", String(budget.checkers));
  }
  return args;
}

function reclaimLockDirAtomically(lockDir) {
  const tombDir = `${lockDir}.reclaim-${process.pid}-${Date.now()}`;
  try {
    renameSync(lockDir, tombDir);
    rmSync(tombDir, { recursive: true, force: true });
    return true;
  } catch (error) {
    if (error?.code === "ENOENT") return true;
    rmSync(lockDir, { recursive: true, force: true });
    return true;
  }
}

function tryReclaimStaleTsgoLock(lockDir, staleMs, isAliveFn) {
  const ownerPath = join(lockDir, "owner.json");
  let owner;
  try {
    owner = JSON.parse(readFileSync(ownerPath, "utf8"));
  } catch {
    owner = null;
  }
  if (owner && Number.isInteger(owner.pid) && owner.pid > 0) {
    if (isAliveFn(owner.pid)) return false;
    return reclaimLockDirAtomically(lockDir);
  }
  try {
    const dirStat = statSync(lockDir);
    const missingOwnerStaleMs = Math.min(staleMs, 5000);
    if (Date.now() - dirStat.mtimeMs >= missingOwnerStaleMs) {
      return reclaimLockDirAtomically(lockDir);
    }
  } catch (error) {
    if (error?.code === "ENOENT") return true;
  }
  return false;
}

/**
 * 동일 호스트 내 여러 worktree/서브에이전트가 tsgo를 동시에 띄워 수십 GB OOM을 유발하지 않도록
 * 원자적 디렉터리 생성과 죽은 PID 자동 회수를 이용해 tsgo 실행을 직렬화한다.
 */
export function withTsgoHostLock(
  fn,
  {
    env = process.env,
    lockDir = resolveTsgoLockDir(env),
    timeoutMs = DEFAULT_TSGO_LOCK_TIMEOUT_MS,
    pollMs = DEFAULT_TSGO_LOCK_POLL_MS,
    staleMs = DEFAULT_TSGO_LOCK_STALE_MS,
    isAliveFn = isProcessAlive,
    sleepFn = syncSleepMs,
  } = {},
) {
  if (env?.TOONSTUDIO_TSGO_NO_LOCK === "1") {
    return fn({ lockDir: null, bypassed: true });
  }
  const deadline = Date.now() + timeoutMs;
  let acquired = false;
  while (!acquired) {
    try {
      mkdirSync(dirname(lockDir), { recursive: true });
      mkdirSync(lockDir, { recursive: false });
      acquired = true;
    } catch (error) {
      if (error?.code !== "EEXIST") throw error;
      if (tryReclaimStaleTsgoLock(lockDir, staleMs, isAliveFn)) continue;
      if (Date.now() >= deadline) {
        throw new Error(`tsgo 호스트 실행 락(${lockDir}) 대기가 ${timeoutMs}ms를 초과했습니다.`, { cause: error });
      }
      sleepFn(pollMs);
    }
  }
  const release = () => {
    try {
      rmSync(lockDir, { recursive: true, force: true });
    } catch {
      // 이미 정리된 락 디렉터리는 무시한다.
    }
  };
  const onExit = () => release();
  const onSignal = (signal) => {
    release();
    process.removeListener("exit", onExit);
    process.removeListener("SIGINT", onSignal);
    process.removeListener("SIGTERM", onSignal);
    process.kill(process.pid, signal);
  };
  process.once("exit", onExit);
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);
  try {
    writeFileSync(
      join(lockDir, "owner.json"),
      JSON.stringify({ pid: process.pid, ppid: process.ppid, startedAt: new Date().toISOString() }),
      "utf8",
    );
    return fn({ lockDir, bypassed: false });
  } finally {
    process.removeListener("exit", onExit);
    process.removeListener("SIGINT", onSignal);
    process.removeListener("SIGTERM", onSignal);
    release();
  }
}

export function runTsgoTypecheck(
  options,
  {
    executable = resolveTsgoExecutable(),
    executableArgs = [],
    compiler,
    spawnSyncFn = spawnSync,
    cwd = dirname(options.project),
    env = process.env,
    budget = options.budget ?? resolveTsgoRuntimeBudget({ env, scope: options.scope ?? "full" }),
    useLock = spawnSyncFn === spawnSync,
    lockOptions = {},
  } = {},
) {
  if (!executable) {
    throw new Error("tsgo 실행 파일을 찾을 수 없습니다. PATH 또는 node_modules/.bin/tsgo를 확인하세요.");
  }
  const tsgoArgs = appendTsgoBudgetArgs(["--project", options.project, "--noEmit", "--pretty", "false"], budget);
  const tsgoEnv = applyTsgoBudgetToEnv(env, budget);
  const execute = () => spawnSyncFn(
    executable,
    [...executableArgs, ...tsgoArgs],
    { cwd, env: tsgoEnv, encoding: "utf8", maxBuffer: 64 * MIB },
  );
  const started = Date.now();
  const result = useLock ? withTsgoHostLock(execute, { env, ...lockOptions }) : execute();
  if (result.error) throw new Error(`tsgo 실행 실패: ${result.error.message}`, { cause: result.error });
  if (result.signal) throw new Error(`tsgo 프로세스가 시그널(${result.signal})로 종료됐습니다.`);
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
    ...(compiler ? { compiler } : {}),
    scope: options.scope ?? "full",
    project: options.project,
    budget,
    complete: result.status === 0,
    diagnostics,
    elapsedMs,
  };
}
