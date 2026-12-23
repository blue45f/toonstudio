#!/usr/bin/env node
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  POSTGRES_INTEGRATION_SUITES,
  createPostgresIntegrationEnvironment,
  createVitestArguments,
  resolvePostgresIntegrationTarget,
  runPostgresIntegrationTests,
} from "./run-postgres-integration-tests.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** "2/4"처럼 적은 묶음 번호를 읽는다. 값이 없으면 나누지 않고 전부 실행한다. */
export function parseFullTestShard(value) {
  if (value === undefined || value === "") return null;
  const match = /^([1-9]\d?)\/([1-9]\d?)$/u.exec(value);
  const index = Number(match?.[1]), count = Number(match?.[2]);
  if (!match || index > count) throw new Error(`Full test shard must look like 1/4 (received ${value}).`);
  return { index, count };
}

/** The root collection is unchanged; only the already executed DB files move to the serial phase. */
export function fullTestRemainderArguments(shard = null) {
  return [createVitestArguments()[0], "run",
    ...POSTGRES_INTEGRATION_SUITES.flatMap((suite) => ["--exclude", suite]),
    ...(shard ? [`--shard=${shard.index}/${shard.count}`] : [])];
}

export function runFullTestChild(command, args, environment, spawnChild = spawn) {
  return new Promise((resolveRun, rejectRun) => {
    const child = spawnChild(command, args, { cwd: ROOT, env: environment, stdio: "inherit" });
    child.once("error", () => rejectRun(new Error("Full test process could not start.")));
    child.once("exit", (code, signal) => {
      if (signal || code !== 0) rejectRun(new Error(`Full test process failed (${signal ?? code ?? "unknown"}).`));
      else resolveRun();
    });
  });
}

/**
 * 나눠 돌릴 때는 DB·엣지 검사를 첫 묶음이, 성능 검사를 마지막 묶음이 한 번만 맡는다.
 * 한 단계가 실패해도 그 묶음의 나머지를 끝까지 돌려 실패를 모두 남기고, 끝에서 실패로 마친다.
 */
async function runFullTestShard({ shard, environment, childEnvironment, runDatabase, runChild }) {
  const phases = [
    ...(shard.index === 1 ? [
      () => runDatabase({ arguments_: [], environment }),
      () => runChild("pnpm", ["run", "test:cloudflare-static-edge"], childEnvironment),
    ] : []),
    () => runChild(process.execPath, fullTestRemainderArguments(shard), childEnvironment),
    ...(shard.index === shard.count ? [
      () => runChild("pnpm", ["run", "test:perf"], childEnvironment),
    ] : []),
  ];
  const failures = [];
  for (const phase of phases) {
    try {
      await phase();
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length === 1) throw failures[0];
  if (failures.length > 1) {
    throw new AggregateError(failures, failures.map((error) => error?.message ?? String(error)).join(" / "));
  }
}

/** pnpm test의 선행 검사와 실행 범위를 유지하고, 실제 DB 변경을 Vitest 본 실행에서 분리한다. */
export async function runFullTestCi({
  environment = process.env,
  runDatabase = runPostgresIntegrationTests,
  runChild = runFullTestChild,
} = {}) {
  const shard = parseFullTestShard(environment.TOONSTUDIO_FULL_TEST_SHARD);
  const target = resolvePostgresIntegrationTarget({ environment });
  const childEnvironment = createPostgresIntegrationEnvironment(target.databaseUrl, environment, {
    runtimeDatabaseRole: target.runtimeDatabaseRole,
    validatedRemoteDatabase: !target.loopback,
  });
  await runChild(process.execPath, ["scripts/verify-workspace-package-links.mjs"], environment);
  if (shard) {
    await runFullTestShard({ shard, environment, childEnvironment, runDatabase, runChild });
    return;
  }
  // This retains the PG preflight, every required DB suite, and the marketplace verifier.
  await runDatabase({ arguments_: [], environment });
  await runChild("pnpm", ["run", "test:cloudflare-static-edge"], childEnvironment);
  await runChild(process.execPath, fullTestRemainderArguments(), childEnvironment);
  await runChild("pnpm", ["run", "test:perf"], childEnvironment);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  runFullTestCi().catch((error) => {
    console.error(error instanceof Error ? error.message : "Full test suite failed.");
    process.exitCode = 1;
  });
}
