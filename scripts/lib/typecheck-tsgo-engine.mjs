import { spawnSync } from "node:child_process";
import { accessSync, constants, statSync } from "node:fs";
import { delimiter, dirname, resolve } from "node:path";

import { MIB } from "./typecheck-memory-budget.mjs";
import { REPOSITORY_ROOT } from "./typecheck-shards-checkpoint.mjs";

export const SUPPORTED_TYPECHECK_ENGINES = Object.freeze(["tsc", "tsgo"]);
export const DEFAULT_TYPECHECK_ENGINE = "tsc";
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

export function resolveDefaultTypecheckEngine(
  parsed,
  { env = process.env, localBin, isExecutable = isExecutableFile } = {},
) {
  const effectiveLocalBin = localBin !== undefined
    ? localBin
    : (env?.TOONSTUDIO_TSGO_BIN !== undefined ? env.TOONSTUDIO_TSGO_BIN : DEFAULT_TSGO_BIN);
  if (
    parsed?.changedOnly
    && !parsed.list
    && !parsed.runnerShard
    && !parsed.mergeRunnerShards
    && !parsed.printCacheKey
    && effectiveLocalBin
    && isExecutable(effectiveLocalBin)
  ) {
    return "tsgo";
  }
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

export function runTsgoTypecheck(
  options,
  { executable = resolveTsgoExecutable(), spawnSyncFn = spawnSync, cwd = dirname(options.project) } = {},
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
    scope: options.scope ?? "full",
    project: options.project,
    complete: result.status === 0,
    diagnostics,
    elapsedMs,
  };
}
