#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  appendTsgoBudgetArgs,
  applyTsgoBudgetToEnv,
  resolveTsgoExecutable,
  resolveTsgoRuntimeBudget,
  withTsgoHostLock,
} from "./lib/typecheck-tsgo-engine.mjs";

const META_FLAGS = new Set(["--help", "-h", "--version", "-v"]);

export function runGuardedTsgoCli(
  argv = process.argv.slice(2),
  {
    executable = resolveTsgoExecutable(),
    spawnSyncFn = spawnSync,
    env = process.env,
    cwd = process.cwd(),
    budget = resolveTsgoRuntimeBudget({ env, scope: "full" }),
    useLock = spawnSyncFn === spawnSync,
    lockOptions = {},
  } = {},
) {
  if (!executable) {
    throw new Error("tsgo 실행 파일을 찾을 수 없습니다. PATH 또는 node_modules/.bin/tsgo를 확인하세요.");
  }
  const isMetaQuery = argv.some((token) => META_FLAGS.has(token));
  if (isMetaQuery) {
    const metaResult = spawnSyncFn(executable, argv, { cwd, env, stdio: "inherit" });
    if (metaResult.error) throw metaResult.error;
    return metaResult.status ?? 0;
  }
  const guardedArgs = appendTsgoBudgetArgs(argv, budget);
  const guardedEnv = applyTsgoBudgetToEnv(env, budget);
  const execute = () => spawnSyncFn(executable, guardedArgs, { cwd, env: guardedEnv, stdio: "inherit" });
  const result = useLock ? withTsgoHostLock(execute, { env, ...lockOptions }) : execute();
  if (result.error) throw result.error;
  if (result.signal) {
    process.stderr.write(`[run-tsgo-guarded] tsgo 프로세스가 시그널(${result.signal})로 종료됐습니다.\n`);
    return 1;
  }
  return result.status ?? 0;
}

const isEntrypoint = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntrypoint) {
  try {
    process.exitCode = runGuardedTsgoCli(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 2;
  }
}
