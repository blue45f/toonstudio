import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import {
  clampHeapToFreeMemory, createPersistentWorkerPool, parseArguments,
  resolveRuntimeExecutionBudget, resolveWorkerConcurrency, resolveWorkerRecycleThresholds,
  verifyInShardsAsync,
} from "./typecheck-shards.mjs";
import { createPersistentWorkerSession, loadFullProgram } from "./typecheck-shards-worker.mjs";
import "./typecheck-shards-jsdoc.test.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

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

  assert.equal(resolveWorkerConcurrency(2, false, 32 * GiB), 1);
  assert.equal(resolveWorkerConcurrency(2, true, 24 * GiB), 2);
  assert.equal(resolveWorkerConcurrency(3, true, 24 * GiB), 2);
  assert.equal(resolveWorkerConcurrency(2, true, 20 * GiB), 1);
  assert.equal(parseArguments(["--worker-concurrency", "2"], { totalMemoryBytes: 32 * GiB, freeMemoryBytes: 24 * GiB, isCi: false, env: {} }).workerConcurrency, 2);
  assert.equal(parseArguments(["--worker-concurrency", "2"], { totalMemoryBytes: 32 * GiB, freeMemoryBytes: 16 * GiB, isCi: false, env: {} }).workerConcurrency, 1);
});

const MEMORY_LIMITS = Object.freeze({ maxRssBytes: 100, maxHeapUsedBytes: 80 });
const INVENTORY_JOB = Object.freeze({ project: "/repo/tsconfig.json", cwd: "/repo", phase: "inventory" });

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
    getPeakRssBytes: () => 999,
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
  test("조건부 GC: 수거 후 " + name + "이면 기존 한도로 폐기한다", async () => {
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
  const pool = createPersistentWorkerPool({ project: context.project, cwd: context.root, heapMb: 1024 }, context.root, {
    // 검사 fixture에서만 강제로 경계에 도달시킨다. 실제 제품의 threshold와 spawnClient는 그대로 둔다.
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
    }
  } finally {
    await pool.closeAll();
    context.dispose();
  }
});
