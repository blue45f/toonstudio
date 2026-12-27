import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import ts from "typescript";

import {
  assertCompleteCoverage, clampHeapToFreeMemory, createPersistentWorkerPool, mergeDiagnostics, parseArguments,
  resolveRuntimeExecutionBudget, resolveWorkerConcurrency, resolveWorkerRecycleThresholds,
  verifyInShardsAsync,
} from "./typecheck-shards.mjs";
import { createPersistentWorkerSession, loadFullProgram, runWorker, serializeDiagnostic, spawnPersistentWorkerClient } from "./typecheck-shards-worker.mjs";
import { evaluateWorkerMemoryHeadroom } from "./lib/typecheck-memory-budget.mjs";
import "./typecheck-shards-jsdoc.test.mjs";
import "./typecheck-worker-host-memory.test.mjs";
import "./typecheck-worker-residency.test.mjs";
const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");
const MIB = 1024 ** 2;
const GIB = 1024 ** 3;

function fixture(files, options = {}) {
  const root = mkdtempSync(join(tmpdir(), "toonstudio-full-typecheck-"));
  const config = { compilerOptions: { strict: true, noEmit: true, skipLibCheck: true, types: [], target: "ES2020", ...options }, files: ["entry.ts", "ambient.d.ts"] };
  for (const [path, text] of Object.entries({ "tsconfig.json": JSON.stringify(config), "entry.ts": "export {};", "ambient.d.ts": "export {};", ...files })) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return { root, project: join(root, "tsconfig.json"), dispose: () => rmSync(root, { recursive: true, force: true }) };
}

// 기존 진단·full coverage·OOM 재시도 회귀를 entry에서 import해 같은 CI 명령으로 계속 실행한다.
test("영속 워커 세션은 프로그램당 loadFullProgram을 1회만 호출해 다중 샤드를 재사용 검사한다", async () => {
  const context = fixture({
    "entry.ts": 'import { a } from "./a"; import { b } from "./b"; export const sum: number = a + b;',
    "a.ts": 'export const a: number = "bad-a";',
    "b.ts": 'export const b: number = "bad-b";',
  }, { skipLibCheck: true });
  try {
    let loadCalls = 0;
    const session = createPersistentWorkerSession({
      loadProgram(project, cwd) {
        loadCalls += 1;
        return loadFullProgram(project, cwd);
      },
    });
    const preflight = session.runJob({ project: context.project, cwd: context.root, phase: "inventory-preflight" });
    assert.equal(loadCalls, 1);
    assert.equal(preflight.reusedProgram, false);
    assert.equal(preflight.semanticAllowed, true);

    const shardA = session.runJob({
      project: context.project,
      cwd: context.root,
      phase: "semantic",
      fingerprint: preflight.fingerprint,
      files: [join(context.root, "a.ts")],
    });
    const shardB = session.runJob({
      project: context.project,
      cwd: context.root,
      phase: "semantic",
      fingerprint: preflight.fingerprint,
      files: [join(context.root, "b.ts")],
    });
    assert.equal(loadCalls, 1);
    assert.equal(shardA.reusedProgram, true);
    assert.equal(shardB.reusedProgram, true);
    assert.ok(shardA.diagnostics.some((item) => item.file === join(context.root, "a.ts") && item.code === 2322));
    assert.ok(shardB.diagnostics.some((item) => item.file === join(context.root, "b.ts") && item.code === 2322));

    // 실제 stdio 영속 프로세스 풀을 통해 다중 샤드를 검사해도 1개 워커로 완료·verify-snapshot을 통과한다.
    let spawned = 0;
    const pool = createPersistentWorkerPool({ project: context.project, heapMb: 1024, maxBytes: 40 }, context.root, {
      // This fixture checks reuse; the separate recycling test owns memory pressure.
      recycleThresholds: null,
      spawnClient: () => {
        spawned += 1;
        return {
          jobsCompleted: 0,
          async run(job) { return session.runJob({ project: context.project, cwd: context.root, ...job }); },
          async close() {},
          async kill() {},
        };
      },
    });
    try {
      const report = await verifyInShardsAsync(
        { project: context.project, heapMb: 1024, maxBytes: 40, fastPhases: true },
        (job) => pool.run(job),
      );
      assert.equal(spawned, 1);
      assert.equal(loadCalls, 1);
      assert.equal(report.complete, true);
      assert.equal(report.diagnostics.filter((d) => d.code === 2322).length, 2);
      assert.equal(report.phases.finalSnapshot?.fastVerified, true);
    } finally {
      await pool.closeAll();
    }
  } finally {
    context.dispose();
  }
});

test("영속 워커 풀은 RSS·heapUsed 임계치 초과 시에만 워커를 재활용하고, 재사용 워커 OOM·크래시 시 단일 샤드 재시도 및 bisect로 진단을 0건도 누락하지 않는다", async () => {
  const GiB = 1024 ** 3;
  const MiB = 1024 ** 2;
  const thresholds = resolveWorkerRecycleThresholds({ heapMb: 10240, safeFreeCapMb: 10000 });
  assert.equal(thresholds.maxRssBytes, Math.floor(Math.min(10240 * 0.9, 10000 * 0.95) * MiB));
  assert.equal(thresholds.maxHeapUsedBytes, Math.floor(10240 * 0.78 * MiB));

  // 1) RSS/heapUsed 임계치 초과 시 다음 샤드 전 깔끔하게 새 워커로 교체된다.
  let spawns = 0;
  let closes = 0;
  const pool = createPersistentWorkerPool({ project: "/repo/tsconfig.json", heapMb: 10240 }, "/tmp", {
    recycleThresholds: { maxRssBytes: 100, maxHeapUsedBytes: 80 },
    spawnClient: () => {
      spawns += 1;
      const clientId = spawns;
      return {
        jobsCompleted: 0,
        async run(job) {
          return {
            fingerprint: "fp",
            checked: job.files ?? [],
            diagnostics: [],
            elapsedMs: 1,
            peakRssBytes: 1,
            memoryUsage: clientId === 1 ? { rss: 150, heapUsed: 40 } : { rss: 50, heapUsed: 40 },
          };
        },
        async close() { closes += 1; },
        async kill() {},
      };
    },
  });
  await pool.run({ phase: "semantic", fingerprint: "fp", files: ["a.ts"] });
  assert.equal(spawns, 1);
  assert.equal(closes, 1);
  await pool.run({ phase: "semantic", fingerprint: "fp", files: ["b.ts"] });
  assert.equal(spawns, 2);
  await pool.run({ phase: "semantic", fingerprint: "fp", files: ["c.ts"] });
  assert.equal(spawns, 2);
  await pool.closeAll();

  // 2) 재사용 워커가 OOM 크래시 → 단일 샤드 재시도에서도 OOM이면 bisect로 분할해 진단을 100% 수집한다.
  const identity = {
    version: "fixture",
    options: {},
    files: ["a.ts", "b.ts", "c.ts"].map((path) => ({ path, bytes: 10 })),
  };
  let singleShotCalls = 0;
  const diagA = { code: 2322, category: 1, message: "err-a", file: "a.ts" };
  const diagB = { code: 2304, category: 1, message: "err-b", file: "b.ts" };
  const diagC = { code: 2578, category: 1, message: "err-c", file: "c.ts" };
  const byFile = { "a.ts": diagA, "b.ts": diagB, "c.ts": diagC };

  const fallbackPool = createPersistentWorkerPool({ project: "/repo/tsconfig.json", heapMb: 4096 }, "/tmp", {
    spawnClient: () => {
      return {
        jobsCompleted: 0,
        async run(job) {
          if (job.phase === "inventory-preflight") {
            return { identity, fingerprint: "fp", semanticAllowed: true, diagnostics: [], elapsedMs: 1, peakRssBytes: 1 };
          }
          if (job.phase === "verify-snapshot") {
            return { matched: true, identity, fingerprint: "fp", elapsedMs: 1, peakRssBytes: 1 };
          }
          if (job.files.length > 1) {
            return { failed: true, memoryFailure: true, exit: 134, signal: null, message: "heap out of memory" };
          }
          return {
            fingerprint: "fp",
            checked: job.files,
            diagnostics: job.files.map((f) => byFile[f]),
            elapsedMs: 1,
            peakRssBytes: 1,
            memoryUsage: { rss: 10, heapUsed: 10 },
          };
        },
        async close() {},
        async kill() {},
      };
    },
    runSingleShot: (job) => {
      singleShotCalls += 1;
      if (job.files.length > 1) {
        return { failed: true, memoryFailure: true, exit: 137, signal: null, message: "oom" };
      }
      return { fingerprint: "fp", checked: job.files, diagnostics: job.files.map((f) => byFile[f]), elapsedMs: 1, peakRssBytes: 1 };
    },
  });

  try {
    const report = await verifyInShardsAsync(
      { project: "/repo/tsconfig.json", heapMb: 4096, maxBytes: 100, fastPhases: true },
      (job) => fallbackPool.run(job),
    );
    assert.equal(report.complete, true);
    assert.equal(singleShotCalls, 1);
    assert.equal(report.phases.semantic.checkedFiles, 3);
    assert.deepEqual(report.diagnostics.map((d) => d.code).sort(), [2304, 2322, 2578]);
    assert.ok(report.workers.some((w) => w.retry === "bisect"));
  } finally {
    await fallbackPool.closeAll();
  }

  // 3) 10240~11263MB 클램프 구간은 8MiB로 안전 제한하고, 11264~12287MB는 16MiB를 허용하며,
  // --worker-concurrency > 1은 가용 >= concurrency * 12GiB일 때만 허용한다.
  const tightModerateClamp = clampHeapToFreeMemory(16384, 32 * MiB, 13 * GiB);
  assert.equal(tightModerateClamp.clamped, true);
  assert.ok(tightModerateClamp.heapMb >= 10240 && tightModerateClamp.heapMb < 11264);
  assert.equal(tightModerateClamp.maxBytes, 8 * MiB);

  const relaxedClamp = clampHeapToFreeMemory(16384, 32 * MiB, 14 * GiB);
  assert.equal(relaxedClamp.clamped, true);
  assert.ok(relaxedClamp.heapMb >= 11264 && relaxedClamp.heapMb < 12288);
  assert.equal(relaxedClamp.maxBytes, 16 * MiB);

  // 32GiB 단일 워커 환경에서 가용 메모리가 13.5GiB이고 NODE_OPTIONS=--max-old-space-size=16384이면
  // V8 10GB+ 프로그램 로딩을 위해 12288MB 이상 단일 워커 힙을 허용한다.
  const singleDenseRuntime = resolveRuntimeExecutionBudget(
    parseArguments(["--heap-mb", "8192", "--max-source-bytes", String(12 * MiB), "--auto-tune"], {
      totalMemoryBytes: 32 * GiB,
      freeMemoryBytes: 13.5 * GiB,
      isCi: false,
      env: {},
    }),
    {
      env: { NODE_OPTIONS: "--max-old-space-size=16384" },
      totalMemoryBytes: 32 * GiB,
      freeMemoryBytes: 13.5 * GiB,
      isCi: false,
    },
  );
  assert.ok(singleDenseRuntime.heapMb >= 12288, `expected >= 12288MB on 32G+NODE_OPTIONS, got ${singleDenseRuntime.heapMb}`);
  assert.ok(singleDenseRuntime.maxBytes <= 12 * MiB, `expected <= 12MiB shard cap, got ${singleDenseRuntime.maxBytes}`);

  const freeClampedMacRuntime = resolveRuntimeExecutionBudget(
    parseArguments(["--heap-mb", "8192", "--max-source-bytes", String(12 * MiB), "--auto-tune"], {
      totalMemoryBytes: 32 * GiB,
      freeMemoryBytes: 8 * GiB,
      isCi: false,
      env: {},
    }),
    {
      env: { NODE_OPTIONS: "--max-old-space-size=12288" },
      totalMemoryBytes: 32 * GiB,
      freeMemoryBytes: 8 * GiB,
      isCi: false,
    },
  );
  assert.equal(freeClampedMacRuntime.heapMb, 6528);
  assert.equal(freeClampedMacRuntime.tuningTier, "local-32g+free-clamped");

  assert.equal(resolveWorkerConcurrency(2, false, 32 * GiB), 1);
  assert.equal(resolveWorkerConcurrency(2, true, 24 * GiB), 2);
  assert.equal(resolveWorkerConcurrency(3, true, 24 * GiB), 2);
  assert.equal(resolveWorkerConcurrency(2, true, 20 * GiB), 1);
  assert.equal(parseArguments(["--worker-concurrency", "2"], { totalMemoryBytes: 32 * GiB, freeMemoryBytes: 24 * GiB, isCi: false, env: {} }).workerConcurrency, 2);
  assert.equal(parseArguments(["--worker-concurrency", "2"], { totalMemoryBytes: 32 * GiB, freeMemoryBytes: 16 * GiB, isCi: false, env: {} }).workerConcurrency, 1);
});

const MEMORY_LIMITS = Object.freeze({ maxRssBytes: 100, maxHeapUsedBytes: 80 });
const INVENTORY_JOB = Object.freeze({ project: "/repo/tsconfig.json", cwd: "/repo", phase: "inventory" });
const BOUND_USAGE = Object.freeze({ rss: Math.floor(11.5 * GIB), heapUsed: Math.floor(10.9 * GIB) });
const BOUND_RESOURCES = Object.freeze({
  heapSizeLimitBytes: 11988 * MIB, heapAvailableBytes: 850 * MIB, heapUsedBytes: BOUND_USAGE.heapUsed,
  processAvailableBytes: 3 * GIB, hostAvailableBytes: 4 * GIB, hostTotalBytes: 16 * GIB, processLimitBytes: 0,
});

function headroomDecision({ usage = BOUND_USAGE, resources = BOUND_RESOURCES, collection, workerConcurrency = 1 } = {}) {
  return evaluateWorkerMemoryHeadroom({ memoryUsage: usage, resources, workerConcurrency,
    collection: collection ?? { attempted: true, status: "collected", before: usage, after: usage } });
}

test("GC 후 실제 여유: 관측 baseline과 경계는 허용하되 V8·process·host·RSS의 각 한도를 독립 적용한다", () => {
  const healthy = headroomDecision();
  assert.equal(healthy.reuse, true);
  assert.equal(healthy.heapReserveBytes, 768 * MIB);
  assert.equal(healthy.availableReserveBytes, 2 * GIB);
  const edgeUsage = { rss: 12 * GIB, heapUsed: BOUND_RESOURCES.heapSizeLimitBytes - healthy.heapReserveBytes };
  const edgeResources = { ...BOUND_RESOURCES, heapUsedBytes: edgeUsage.heapUsed,
    heapAvailableBytes: healthy.heapReserveBytes, processAvailableBytes: 2 * GIB, hostAvailableBytes: 2 * GIB };
  assert.equal(headroomDecision({ usage: edgeUsage, resources: edgeResources }).reuse, true);
  for (const field of ["heapAvailableBytes", "processAvailableBytes", "hostAvailableBytes"]) {
    assert.equal(headroomDecision({ usage: edgeUsage, resources: { ...edgeResources, [field]: edgeResources[field] - 1 } }).reuse, false, field);
  }
  assert.equal(headroomDecision({ usage: { ...edgeUsage, heapUsed: edgeUsage.heapUsed + 1 }, resources: edgeResources }).reuse, false);
  assert.equal(headroomDecision({ usage: edgeUsage, resources: { ...edgeResources, heapUsedBytes: edgeUsage.heapUsed + 1 } }).reuse, false);
  assert.equal(headroomDecision({ usage: { ...BOUND_USAGE, rss: healthy.rssLimitBytes } }).reuse, true);
  assert.equal(headroomDecision({ usage: { ...BOUND_USAGE, rss: healthy.rssLimitBytes + 1 } }).reason, "RSS 상한 초과");
  const constrained = { ...BOUND_RESOURCES, processLimitBytes: 15 * GIB };
  assert.equal(headroomDecision({ usage: { ...BOUND_USAGE, rss: 12 * GIB }, resources: constrained }).reuse, true);
  assert.equal(headroomDecision({ usage: { ...BOUND_USAGE, rss: 12 * GIB + 1 }, resources: constrained }).reuse, false);
  assert.equal(headroomDecision({ resources: { ...BOUND_RESOURCES, hostTotalBytes: 14 * GIB } }).reuse, false);
  assert.equal(headroomDecision({ usage: { ...BOUND_USAGE, rss: healthy.rssLimitBytes + 1 }, resources: { ...BOUND_RESOURCES, hostTotalBytes: 128 * GIB } }).reuse, false);
  const large = { ...BOUND_RESOURCES, heapSizeLimitBytes: 32 * GIB, hostTotalBytes: 128 * GIB, heapAvailableBytes: 8 * GIB,
    processAvailableBytes: 8 * GIB, hostAvailableBytes: 8 * GIB };
  const largeDecision = headroomDecision({ resources: large });
  assert.equal(largeDecision.heapReserveBytes, Math.ceil(large.heapSizeLimitBytes * 0.06));
  assert.equal(largeDecision.availableReserveBytes, 2 * largeDecision.heapReserveBytes);
  assert.equal(headroomDecision({ resources: { ...large, processAvailableBytes: largeDecision.availableReserveBytes - 1 } }).reuse, false);
});

test("GC 후 실제 여유: 누락·비정상·모순·GC 미완료·다중 워커는 예외 재사용을 거부한다", () => {
  for (const key of Object.keys(BOUND_RESOURCES)) {
    for (const value of [undefined, null, Number.NaN, Infinity, -1, 0.5, Number.MAX_SAFE_INTEGER + 1]) {
      assert.equal(headroomDecision({ resources: { ...BOUND_RESOURCES, [key]: value } }).reuse, false, `${key}:${value}`);
    }
  }
  for (const key of ["rss", "heapUsed"]) {
    for (const value of [undefined, Number.NaN, Infinity, -1, 0.5]) {
      assert.equal(headroomDecision({ usage: { ...BOUND_USAGE, [key]: value } }).reuse, false, key);
    }
  }
  for (const patch of [
    { heapSizeLimitBytes: 0 }, { hostTotalBytes: 0 }, { heapUsedBytes: BOUND_RESOURCES.heapSizeLimitBytes + 1 },
    { heapAvailableBytes: BOUND_RESOURCES.heapSizeLimitBytes + 1 }, { hostAvailableBytes: BOUND_RESOURCES.hostTotalBytes + 1 },
    { processAvailableBytes: 16 * GIB + 1 }, { processLimitBytes: 2 * GIB },
  ]) assert.equal(headroomDecision({ resources: { ...BOUND_RESOURCES, ...patch } }).reuse, false);
  assert.equal(headroomDecision({ resources: null }).reuse, false);
  assert.equal(headroomDecision({ usage: { ...BOUND_USAGE, rss: 0 } }).reuse, false);
  for (const status of [undefined, "failed", "unsupported-async", "invalid-measurement"]) {
    assert.equal(headroomDecision({ collection: { attempted: true, status, after: BOUND_USAGE } }).reuse, false);
  }
  assert.equal(headroomDecision({ collection: { attempted: false, status: "collected", after: BOUND_USAGE } }).reuse, false);
  assert.equal(headroomDecision({ collection: { attempted: true, status: "collected", after: { ...BOUND_USAGE, rss: 1 } } }).reuse, false);
  for (const workerConcurrency of [0, 2, Number.NaN]) assert.equal(headroomDecision({ workerConcurrency }).reuse, false);
});

function assertWorkerMemoryResources(resources, headroom) {
  assert.deepEqual(Object.keys(resources).sort(), Object.keys(BOUND_RESOURCES).sort());
  const raw = resources.processLimitBytes;
  const unlimited = raw === Number((1n << 64n) - 1n);
  assert.equal(headroom.processLimitType, "number");
  assert.equal(headroom.processLimitValue, String(raw));
  assert.equal(headroom.processLimitKind, unlimited ? "libuv-unlimited" : raw === 0 ? "zero" : "reported");
  assert.equal(headroom.processLimitBytes, unlimited ? 0 : raw);
  // 프로세스 한도만 정규화한 뒤 검사한다. 나머지 실측값에는 무제한 표현이 없다.
  for (const [field, value] of Object.entries({ ...resources, processLimitBytes: headroom.processLimitBytes })) {
    assert.ok(Number.isSafeInteger(value) && value >= 0, field + " 측정값이 올바르지 않습니다.");
  }
  assert.ok(resources.heapSizeLimitBytes > resources.heapUsedBytes);
}

test("libuv UINT64_MAX 무제한 표현은 물리 상한을 적용하고 나머지 메모리 경계를 보존한다", () => {
  const unlimited = Number((1n << 64n) - 1n);
  assert.equal(Number.isSafeInteger(unlimited), false);
  const resources = { ...BOUND_RESOURCES, processLimitBytes: unlimited };
  const decision = headroomDecision({ resources });
  assertWorkerMemoryResources(resources, headroomDecision({ resources, workerConcurrency: 2 }));
  assert.throws(() => assertWorkerMemoryResources({ ...resources, hostTotalBytes: unlimited }, decision), /hostTotalBytes/u);
  assert.equal(decision.reuse, true);
  assert.equal(decision.processLimitKind, "libuv-unlimited");
  assert.equal(decision.processLimitType, "number");
  assert.equal(decision.processLimitValue, "18446744073709552000");
  assert.equal(decision.processLimitBytes, 0);
  assert.equal(decision.memoryLimitBytes, BOUND_RESOURCES.hostTotalBytes);
  assert.equal(decision.rssLimitBytes, headroomDecision().rssLimitBytes);
  for (const patch of [
    { processAvailableBytes: GIB }, { hostAvailableBytes: GIB }, { heapAvailableBytes: MIB },
    { hostTotalBytes: 14 * GIB }, { hostTotalBytes: unlimited },
  ]) assert.equal(headroomDecision({ resources: { ...resources, ...patch } }).reuse, false);
  assert.equal(headroomDecision({ resources, usage: { ...BOUND_USAGE, rss: decision.rssLimitBytes + 1 } }).reuse, false);
  assert.equal(headroomDecision({ resources, workerConcurrency: 2 }).reuse, false);
  assert.equal(headroomDecision({ resources, collection: { attempted: false, status: "collected", after: BOUND_USAGE } }).reuse, false);
  assert.equal(headroomDecision({ resources: { ...resources, processLimitBytes: 12 * GIB } }).reuse, false);
  for (const processLimitBytes of [2 ** 63, unlimited - 4096, unlimited + 4096]) {
    const invalid = headroomDecision({ resources: { ...resources, processLimitBytes } });
    assert.throws(() => assertWorkerMemoryResources({ ...resources, processLimitBytes }, invalid), /processLimitBytes/u);
    assert.equal(invalid.reuse, false);
    assert.match(invalid.reason, /processLimitBytes/u);
    assert.equal(invalid.processLimitValue, String(processLimitBytes));
  }
  const missing = headroomDecision({ resources: { ...resources, processLimitBytes: undefined } });
  assert.equal(missing.processLimitType, "undefined");
  assert.equal(missing.processLimitValue, "undefined");
  assert.equal(headroomDecision({ resources: { ...resources, processLimitBytes: Number.NaN } }).processLimitValue, "NaN");
});

function boundedCompilerPool(context, { readResources = () => BOUND_RESOURCES, beforeJob = () => null, runSingleShot = null, collect = () => {} } = {}) {
  const counts = { loads: 0, spawns: 0, closes: 0, kills: 0, collections: 0 };
  const results = [];
  const messages = [];
  const options = { project: context.project, cwd: context.root, heapMb: 11796, maxBytes: 40, workerConcurrency: 1, fastPhases: true };
  const pool = createPersistentWorkerPool(options, context.root, {
    runSingleShot, onProgress: (message) => messages.push(message),
    spawnClient: () => {
      counts.spawns += 1;
      const session = createPersistentWorkerSession({
        loadProgram: (project, cwd) => { counts.loads += 1; return loadFullProgram(project, cwd); },
        // 메모리 압력만 주입하고 실제 전체 Program·진단·snapshot 구현을 실행한다.
        getMemoryUsage: () => BOUND_USAGE, getMemoryResources: readResources,
        getPeakRssBytes: () => BOUND_USAGE.rss, collectGarbage: () => { counts.collections += 1; return collect(); },
      });
      return { jobsCompleted: 0,
        async run(job) {
          const result = beforeJob(job) ?? session.runJob({ project: context.project, cwd: context.root, ...job });
          results.push(result);
          return result;
        },
        async close() { counts.closes += 1; session.dispose(); },
        async kill() { counts.kills += 1; session.dispose(); },
      };
    },
  });
  return { pool, options, counts, results, messages };
}

const BOUND_COMPILER_FILES = {
  "entry.ts": 'import { a } from "./a"; import { b } from "./b"; export const sum: number = a + b;',
  "a.ts": 'export const a: number = "bad-a";', "b.ts": 'export const b: number = "bad-b";',
};

test("libuv 무제한 영수증도 실제 Program 한 개로 전체 진단·coverage·최종 snapshot을 검증한다", async () => {
  const context = fixture(BOUND_COMPILER_FILES);
  const engine = boundedCompilerPool(context, {
    readResources: () => ({ ...BOUND_RESOURCES, processLimitBytes: Number((1n << 64n) - 1n) }),
  });
  try {
    const expected = mergeDiagnostics([ts.getPreEmitDiagnostics(loadFullProgram(context.project, context.root).program).map(serializeDiagnostic)]);
    const report = await verifyInShardsAsync(engine.options, (job) => engine.pool.run(job));
    assert.equal(report.complete, true);
    assert.deepEqual(report.diagnostics, expected);
    assertCompleteCoverage(report.identity.files.map((file) => file.path), report.workers.map((worker) => worker.files));
    assert.equal(report.phases.finalSnapshot.fastVerified, true);
    assert.equal(engine.counts.loads, 1);
    assert.equal(engine.counts.spawns, 1);
    assert.equal(engine.counts.closes, 0);
    assert(engine.messages.some((message) => /재사용.*프로세스 한도 원시 number:18446744073709552000 \(libuv-unlimited\)/u.test(message)));
  } finally { await engine.pool.closeAll(); context.dispose(); }
});

test("GC 후 실제 여유가 있으면 실제 Program 1개로 전체 진단·coverage를 보존하고 압력·API 실패에는 재생성한다", async () => {
  const context = fixture(BOUND_COMPILER_FILES);
  let resources = BOUND_RESOURCES;
  let collect = () => {};
  const engine = boundedCompilerPool(context, { readResources: () => {
    if (resources instanceof Error) throw resources;
    return resources;
  }, collect: () => collect() });
  try {
    const expected = mergeDiagnostics([ts.getPreEmitDiagnostics(loadFullProgram(context.project, context.root).program).map(serializeDiagnostic)]);
    const report = await verifyInShardsAsync(engine.options, (job) => engine.pool.run(job));
    assert.equal(report.complete, true);
    assert.deepEqual(report.diagnostics, expected);
    assertCompleteCoverage(report.identity.files.map((file) => file.path), report.workers.map((worker) => worker.files));
    assert.equal(report.phases.finalSnapshot.fastVerified, true);
    assert.equal(engine.counts.loads, 1);
    assert.equal(engine.counts.spawns, 1);
    assert(engine.results.filter((result) => result.checked).every((result) => result.reusedProgram));
    assert(engine.messages.some((message) => /여유 판단: 재사용.*V8 여유.*실제 힙 한도.*process.*host.*RSS/u.test(message)));
    const job = { phase: "semantic", fingerprint: report.fingerprint, files: [join(context.root, "a.ts")] };
    resources = { ...BOUND_RESOURCES, processAvailableBytes: GIB };
    const pressure = await engine.pool.run(job);
    assert.equal(pressure.memoryHeadroom.reuse, false);
    assert.equal(engine.counts.closes, 1);
    resources = BOUND_RESOURCES;
    const fresh = await engine.pool.run(job);
    assert.equal(fresh.reusedProgram, false);
    assert.deepEqual(fresh.diagnostics, pressure.diagnostics);
    assert.equal(engine.counts.loads, 2);
    resources = new Error("실측 API 실패");
    const failedMeasurement = await engine.pool.run(job);
    assert.equal(failedMeasurement.memoryHeadroom.reuse, false);
    assert.deepEqual(failedMeasurement.diagnostics, fresh.diagnostics);
    assert.equal(engine.counts.closes, 2);
    resources = BOUND_RESOURCES;
    for (const [status, collection] of [
      ["failed", () => { throw new Error("동기 GC 실패"); }],
      ["unsupported-async", () => Promise.resolve()],
      ["unsupported-async", () => Promise.reject(new Error("비동기 GC 실패"))],
    ]) {
      collect = collection;
      const failedCollection = await engine.pool.run(job);
      assert.equal(failedCollection.memoryCollection.status, status);
      assert.equal(failedCollection.memoryHeadroom.reuse, false);
      assert.deepEqual(failedCollection.diagnostics, fresh.diagnostics);
    }
    assert.equal(engine.counts.closes, 5);
  } finally { await engine.pool.closeAll(); context.dispose(); }
});

test("GC 후 재사용 중 입력 변경은 실제 최종 snapshot에서 complete 없이 차단한다", async () => {
  const context = fixture(BOUND_COMPILER_FILES);
  const checkpoints = [];
  const engine = boundedCompilerPool(context, { beforeJob: (job) => {
    if (job.phase === "verify-snapshot") writeFileSync(join(context.root, "a.ts"), 'export const a: number = 1;');
  } });
  try {
    await assert.rejects(verifyInShardsAsync(engine.options, (job) => engine.pool.run(job), () => {}, (report) => checkpoints.push({ complete: report.complete })), /입력|snapshot/u);
    assert.equal(engine.counts.loads, 1);
    assert(checkpoints.length > 0);
    assert(checkpoints.every((report) => !report.complete));
  } finally { await engine.pool.closeAll(); context.dispose(); }
});

test("GC 후 재사용 워커 OOM은 기존 새 워커 재시도·이분할로 전체 실제 진단과 coverage를 보존한다", async () => {
  const context = fixture(BOUND_COMPILER_FILES);
  let failed = false;
  let coldRetries = 0;
  const engine = boundedCompilerPool(context, {
    beforeJob: (job) => {
      if (job.phase !== "semantic" || failed) return null;
      failed = true;
      return { failed: true, memoryFailure: true, exit: 134, message: "heap out of memory" };
    },
    runSingleShot: (job) => {
      coldRetries += 1;
      if (job.files.length > 1) return { failed: true, memoryFailure: true, exit: 134 };
      return runWorker({ project: context.project, cwd: context.root, ...job });
    },
  });
  try {
    const expected = mergeDiagnostics([ts.getPreEmitDiagnostics(loadFullProgram(context.project, context.root).program).map(serializeDiagnostic)]);
    const report = await verifyInShardsAsync({ ...engine.options, maxBytes: 200 }, (job) => engine.pool.run(job));
    assert.equal(report.complete, true);
    assert.deepEqual(report.diagnostics, expected);
    assert(coldRetries > 0);
    assert(report.workers.some((worker) => worker.retry === "bisect"));
    assert.equal(engine.counts.kills, 1);
    assertCompleteCoverage(report.identity.files.map((file) => file.path), report.workers.filter((worker) => !worker.retry).map((worker) => worker.files));
  } finally { await engine.pool.closeAll(); context.dispose(); }
});

test("설정이 단일 워커여도 실제 동시·종료 대기 워커가 있으면 여유 예외를 거부한다", async () => {
  const releases = [];
  let releaseClose;
  let notifyClosing;
  const closing = new Promise((resolve) => { notifyClosing = resolve; });
  const closePermit = new Promise((resolve) => { releaseClose = resolve; });
  let spawned = 0;
  const pool = createPersistentWorkerPool({ heapMb: 11796, workerConcurrency: 1 }, "/tmp", {
    spawnClient: () => {
      const id = ++spawned;
      return { jobsCompleted: 0,
        run: () => new Promise((resolve) => releases.push(resolve)),
        async close() { if (id === 1) { notifyClosing(); await closePermit; } },
        async kill() {},
      };
    },
  });
  const result = { memoryUsage: BOUND_USAGE, memoryResources: BOUND_RESOURCES,
    memoryCollection: { attempted: true, status: "collected", before: BOUND_USAGE, after: BOUND_USAGE } };
  try {
    const first = pool.run(INVENTORY_JOB);
    const second = pool.run(INVENTORY_JOB);
    releases[0](result);
    await closing;
    releases[1](result);
    assert.equal((await second).memoryHeadroom.reason, "단일 워커 아님");
    releaseClose();
    assert.equal((await first).memoryHeadroom.reason, "단일 워커 아님");
  } finally { releaseClose(); await pool.closeAll(); }
});

test("closeAll 종료 대기 중인 워커도 새 작업의 단일 워커 예외에서 제외하지 않는다", async () => {
  let releaseClose;
  let notifyClosing;
  const closing = new Promise((resolve) => { notifyClosing = resolve; });
  const closePermit = new Promise((resolve) => { releaseClose = resolve; });
  let spawned = 0;
  const pool = createPersistentWorkerPool({ heapMb: 11796, workerConcurrency: 1 }, "/tmp", {
    spawnClient: () => {
      const id = ++spawned;
      return { jobsCompleted: 0,
        async run() { return { memoryUsage: BOUND_USAGE, memoryResources: BOUND_RESOURCES,
          memoryCollection: { attempted: true, status: "collected", before: BOUND_USAGE, after: BOUND_USAGE } }; },
        async close() { if (id === 1) { notifyClosing(); await closePermit; } },
        async kill() {},
      };
    },
  });
  try {
    assert.equal((await pool.run(INVENTORY_JOB)).memoryHeadroom.reuse, true);
    const shutdown = pool.closeAll();
    await closing;
    assert.equal((await pool.run(INVENTORY_JOB)).memoryHeadroom.reason, "단일 워커 아님");
    releaseClose();
    await shutdown;
  } finally { releaseClose(); await pool.closeAll(); }
});

for (const emitError of [false, true]) {
  test(`실제 child client는 ${emitError ? "live error 이후에도" : "500ms kill 요청 뒤에도"} close 확인 전 종료로 처리하지 않는다`, { timeout: 5000 }, async () => {
    let child;
    let nativeKill;
    let notifyKill;
    const killRequested = new Promise((resolve) => { notifyKill = resolve; });
    const client = spawnPersistentWorkerClient({ heapMb: 1024 }, { spawnProcess: () => {
      child = spawn(process.execPath, ["-e", "process.stdin.resume(); setInterval(() => {}, 1000);"], { stdio: ["pipe", "pipe", "pipe"] });
      nativeKill = child.kill.bind(child);
      // 실제 child의 kill 전달만 지연해 kill 요청과 OS close 수신을 분리한다.
      child.kill = (signal) => { assert.equal(signal, "SIGKILL"); notifyKill(); return true; };
      return child;
    } });
    const closed = new Promise((resolve) => child.once("close", resolve));
    try {
      await once(child, "spawn");
      if (emitError) child.emit("error", new Error("살아 있는 child의 제어 오류"));
      let settled = false;
      const closing = client.close().then(() => { settled = true; });
      assert.equal(await Promise.race([killRequested.then(() => "kill-request"), closing.then(() => "closed")]), "kill-request");
      await new Promise((resolve) => setImmediate(resolve));
      assert.equal(settled, false);
      const killing = client.kill();
      nativeKill("SIGKILL");
      await closed;
      await Promise.all([closing, killing]);
      assert.equal(settled, true);
      await client.close();
      await client.kill();
    } finally { nativeKill("SIGKILL"); await closed; }
  });
}

test("실제 child spawn 실패도 close 확인 후 정리하며 실행 실패를 보존한다", { timeout: 5000 }, async () => {
  let child;
  const client = spawnPersistentWorkerClient({ heapMb: 1024 }, { spawnProcess: () => {
    child = spawn("/toonstudio-missing-executable", [], { stdio: ["pipe", "pipe", "pipe"] });
    return child;
  } });
  let closed = false;
  child.once("close", () => { closed = true; });
  const failure = await client.run(INVENTORY_JOB);
  assert.equal(failure.failed, true);
  assert.equal(child.pid, undefined);
  await client.kill();
  assert.equal(closed, true);
  await client.close();
});

function memoryFixture({ before, after = before, collect, failRead = false }) {
  let current = before;
  let reads = 0;
  let loads = 0;
  let collections = 0;
  let spawns = 0;
  let closes = 0;
  let kills = 0;
  const progress = [];
  const identity = { roots: ["entry.ts"], files: [{ path: "entry.ts", bytes: 1 }] };
  const session = createPersistentWorkerSession({
    loadProgram: () => {
      loads += 1;
      return { identity, fingerprint: "unchanged-inputs", program: { getCompilerOptions: () => ({ noEmit: true }) } };
    },
    getMemoryUsage: () => {
      reads += 1;
      if (failRead && reads > 1) throw new Error("재측정 실패");
      return current;
    },
    getPeakRssBytes: () => 999, getMemoryResources: () => null,
    collectGarbage: collect === null ? null : () => {
      collections += 1;
      current = after;
      return collect?.();
    },
  });
  const pool = createPersistentWorkerPool({ project: INVENTORY_JOB.project, heapMb: 1024 }, "/tmp", {
    recycleThresholds: MEMORY_LIMITS,
    onProgress: (message) => progress.push(message),
    spawnClient: () => {
      spawns += 1;
      return {
        jobsCompleted: 0,
        run: async (job) => session.runJob({ cwd: "/repo", project: INVENTORY_JOB.project, ...job }),
        close: async () => { closes += 1; },
        kill: async () => { kills += 1; },
      };
    },
  });
  return { pool, session, identity, progress, counts: () => ({ reads, loads, collections, spawns, closes, kills }) };
}

for (const [name, usage] of [
  ["한도 아래", { rss: 99, heapUsed: 79 }],
  ["정확한 양쪽 경계", { rss: 100, heapUsed: 80 }],
]) {
  test("조건부 GC: " + name + "에서는 수거 없이 프로그램을 재사용한다", async () => {
    const context = memoryFixture({ before: usage });
    try {
      const first = await context.pool.run(INVENTORY_JOB);
      const second = await context.pool.run(INVENTORY_JOB);
      assert.deepEqual(first.memoryUsage, usage);
      assert.equal(first.peakRssBytes, 999);
      assert.equal(second.reusedProgram, true);
      assert.equal(first.memoryCollection, undefined);
      assert.deepEqual(context.progress, []);
      assert.deepEqual(context.counts(), { reads: 2, loads: 1, collections: 0, spawns: 1, closes: 0, kills: 0 });
    } finally { await context.pool.closeAll(); }
  });
}

for (const [name, before] of [
  ["RSS만 초과", { rss: 101, heapUsed: 40 }],
  ["heap만 초과", { rss: 50, heapUsed: 81 }],
  ["양쪽 초과", { rss: 101, heapUsed: 81 }],
]) {
  test("조건부 GC: " + name + "를 1회 수거하고 같은 경계 이하면 프로그램을 재사용한다", async () => {
    const after = { rss: 100, heapUsed: 80 };
    const context = memoryFixture({ before, after });
    try {
      const first = await context.pool.run(INVENTORY_JOB);
      const second = await context.pool.run(INVENTORY_JOB);
      assert.deepEqual(first.memoryUsage, after);
      assert.strictEqual(first.identity, context.identity);
      assert.equal(first.fingerprint, "unchanged-inputs");
      assert.equal(first.peakRssBytes, 999);
      assert.equal(first.reusedProgram, false);
      assert.equal(second.reusedProgram, true);
      assert.deepEqual(first.memoryCollection, { attempted: true, status: "collected", before, after });
      assert.equal(context.progress.length, 1);
      assert.match(context.progress[0], /워커 GC\(collected\).*같은 한도로 재사용/u);
      assert.deepEqual(context.counts(), { reads: 3, loads: 1, collections: 1, spawns: 1, closes: 0, kills: 0 });
    } finally { await context.pool.closeAll(); }
  });
}

for (const [name, after] of [
  ["RSS만 남음", { rss: 101, heapUsed: 40 }],
  ["heap만 남음", { rss: 50, heapUsed: 81 }],
  ["양쪽 남음", { rss: 101, heapUsed: 81 }],
]) {
  test("조건부 GC: 수거 후 " + name + "이며 추가 여유 증빙이 없으면 기존 한도로 폐기한다", async () => {
    const context = memoryFixture({ before: { rss: 150, heapUsed: 90 }, after });
    try {
      const result = await context.pool.run(INVENTORY_JOB);
      assert.deepEqual(result.memoryUsage, after);
      assert.equal(result.fingerprint, "unchanged-inputs");
      assert.match(context.progress[0], /워커 GC\(collected\).*같은 한도로 재활용/u);
      assert.deepEqual(context.counts(), { reads: 2, loads: 1, collections: 1, spawns: 1, closes: 1, kills: 0 });
    } finally { await context.pool.closeAll(); }
  });
}

for (const [name, collect, expectedCollections] of [
  ["미지원", null, 0],
  ["예외", () => { throw new Error("GC 실패"); }, 1],
  ["비동기 완료", () => Promise.resolve(), 1],
  ["비동기 실패", () => Promise.reject(new Error("비동기 GC 실패")), 1],
]) {
  test("조건부 GC: " + name + " 상태는 처음 초과 값을 유지해 폐기한다", async () => {
    const before = { rss: 150, heapUsed: 90 };
    const context = memoryFixture({ before, after: { rss: 50, heapUsed: 40 }, collect });
    try {
      const result = await context.pool.run(INVENTORY_JOB);
      assert.deepEqual(result.memoryUsage, before);
      assert.strictEqual(result.identity, context.identity);
      assert.equal(result.fingerprint, "unchanged-inputs");
      if (collect === null) assert.equal(result.memoryCollection, undefined);
      else {
        assert.equal(result.memoryCollection.attempted, true);
        assert.equal(result.memoryCollection.after, null);
        assert.equal(result.memoryCollection.status, name.startsWith("비동기") ? "unsupported-async" : "failed");
        assert.match(context.progress[0], /같은 한도로 재활용/u);
      }
      assert.deepEqual(context.counts(), { reads: 1, loads: 1, collections: expectedCollections, spawns: 1, closes: 1, kills: 0 });
    } finally { await context.pool.closeAll(); }
  });
}

for (const [name, after, failRead] of [
  ["재측정 예외", { rss: 50, heapUsed: 40 }, true],
  ["유효하지 않은 RSS", { rss: Number.NaN, heapUsed: 40 }, false],
  ["유효하지 않은 heap", { rss: 50, heapUsed: -1 }, false],
]) {
  test("조건부 GC: " + name + " 결과는 처음 초과 값을 유지해 폐기한다", async () => {
    const before = { rss: 150, heapUsed: 90 };
    const context = memoryFixture({ before, after, failRead });
    try {
      const result = await context.pool.run(INVENTORY_JOB);
      assert.deepEqual(result.memoryUsage, before);
      assert.equal(result.fingerprint, "unchanged-inputs");
      assert.equal(context.counts().collections, 1);
      assert.equal(context.counts().closes, 1);
    } finally { await context.pool.closeAll(); }
  });
}

test("실제 영속 Worker는 기본 실행 인자로 동기 GC를 노출하고 진단을 보존한다", async () => {
  const context = fixture({ "entry.ts": 'export const value: number = "type-error";' });
  const pool = createPersistentWorkerPool({ project: context.project, cwd: context.root, heapMb: 1024, workerConcurrency: 2 }, context.root, {
    // 검사 fixture에서만 강제로 경계에 도달시킨다. 실제 제품의 threshold와 spawnClient는 그대로 둔다.
    // GC·진단 검증은 단일 워커의 추가 여유 예외와 독립적으로 재활용을 확인한다.
    recycleThresholds: { maxRssBytes: 1, maxHeapUsedBytes: 1 },
  });
  try {
    const preflight = await pool.run({ phase: "inventory-preflight" });
    assert.equal(preflight.semanticAllowed, true);
    assert.deepEqual(preflight.diagnostics, []);
    assert.match(preflight.fingerprint, /^[a-f0-9]{64}$/u);
    const file = join(context.root, "entry.ts");
    const semantic = await pool.run({ phase: "semantic", fingerprint: preflight.fingerprint, files: [file] });
    assert.equal(semantic.fingerprint, preflight.fingerprint);
    assert.deepEqual(semantic.checked, [file]);
    assert.ok(semantic.diagnostics.some((diagnostic) => diagnostic.file === file && diagnostic.code === 2322));
    for (const result of [preflight, semantic]) {
      assert.equal(result.memoryCollection?.attempted, true);
      assert.equal(result.memoryCollection.status, "collected");
      const { before, after } = result.memoryCollection;
      for (const usage of [before, after]) {
        assert.ok(usage && Number.isFinite(usage.rss) && usage.rss > 1);
        assert.ok(Number.isFinite(usage.heapUsed) && usage.heapUsed > 1);
      }
      assert.deepEqual(result.memoryUsage, after);
      assert.equal(result.reusedProgram, false);
      assert.equal(result.memoryHeadroom.reason, "단일 워커 아님");
      assertWorkerMemoryResources(result.memoryResources, result.memoryHeadroom);
    }
  } finally {
    await pool.closeAll();
    context.dispose();
  }
});
