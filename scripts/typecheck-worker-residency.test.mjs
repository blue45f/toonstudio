import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ts from "typescript";

import { evaluateWorkerMemoryHeadroom } from "./lib/typecheck-memory-budget.mjs";
import { assertCompleteCoverage, mergeDiagnostics, verifyInShardsAsync } from "./typecheck-shards.mjs";
import { createPersistentWorkerPool, createPersistentWorkerSession, loadFullProgram, serializeDiagnostic } from "./typecheck-shards-worker.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");
const MIB = 1024 ** 2;
const GIB = 1024 ** 3;
// 관측한 낮은 RSS·큰 힙의 형태를 재현하는 합성 통계다. 실제 swap이나 대규모 할당을 유발하지 않는다.
const USAGE = Object.freeze({ rss: Math.floor(3.2 * GIB), heapUsed: Math.floor(11.9 * GIB) });
const RESOURCES = Object.freeze({
  heapSizeLimitBytes: 13680 * MIB, heapAvailableBytes: 1400 * MIB, heapUsedBytes: USAGE.heapUsed,
  processAvailableBytes: 4 * GIB, hostAvailableBytes: 5 * GIB, hostTotalBytes: 32 * GIB, processLimitBytes: 0,
});

function decide({ usage = USAGE, resources = RESOURCES, collection, workerConcurrency = 1 } = {}) {
  return evaluateWorkerMemoryHeadroom({ memoryUsage: usage, resources, workerConcurrency,
    collection: collection ?? { attempted: true, status: "collected", before: usage, after: usage } });
}

test("비상주 힙: V8 사용량이 RSS보다 커도 독립적인 모든 여유가 있으면 재사용한다", () => {
  const result = decide();
  assert(USAGE.heapUsed > USAGE.rss);
  assert.equal(result.reuse, true);
  assert.equal(result.reason, "측정된 여유 충족");
  assert.equal(result.heapUsedBytes, USAGE.heapUsed);
  assert(result.heapHeadroomBytes >= result.heapReserveBytes);
  assert(result.availableMemoryBytes >= result.availableReserveBytes);
  assert(result.rssBytes <= result.rssLimitBytes);
  // 실제 RAM 상주량만 달라지는 경우에도 V8 여유와 진단은 같은 의미다.
  assert.equal(decide({ usage: { ...USAGE, rss: Math.floor(12.2 * GIB) } }).heapHeadroomBytes, result.heapHeadroomBytes);
});

test("비상주 힙에서도 힙·프로세스·호스트·RSS·GC·동시성 보호는 각각 계속 거부한다", () => {
  const healthy = decide();
  assert.equal(healthy.reuse, true);
  const cases = [
    [{ resources: { ...RESOURCES, heapAvailableBytes: healthy.heapReserveBytes - 1 } }, "V8 힙 여유 부족"],
    [{ resources: { ...RESOURCES, heapUsedBytes: RESOURCES.heapSizeLimitBytes - healthy.heapReserveBytes + 1 } }, "V8 힙 여유 부족"],
    [{ usage: { ...USAGE, heapUsed: RESOURCES.heapSizeLimitBytes - healthy.heapReserveBytes + 1 } }, "V8 힙 여유 부족"],
    [{ resources: { ...RESOURCES, heapUsedBytes: RESOURCES.heapSizeLimitBytes + 1 } }, "메모리 통계 상호 모순"],
    [{ resources: { ...RESOURCES, processAvailableBytes: healthy.availableReserveBytes - 1 } }, "프로세스·호스트 여유 부족"],
    [{ resources: { ...RESOURCES, hostAvailableBytes: healthy.availableReserveBytes - 1 } }, "프로세스·호스트 여유 부족"],
    [{ resources: { ...RESOURCES, processLimitBytes: 3 * GIB, processAvailableBytes: 2 * GIB } }, "RSS 상한 초과"],
    [{ usage: { ...USAGE, rss: healthy.rssLimitBytes + 1 } }, "RSS 상한 초과"],
    [{ usage: { ...USAGE, rss: 0 } }, "메모리 통계 상호 모순"],
    [{ usage: { ...USAGE, rss: Number.NaN } }, "동기 GC 후 측정 확인 불가"],
    [{ collection: { attempted: false, status: "collected", after: USAGE } }, "동기 GC 후 측정 확인 불가"],
    [{ collection: { attempted: true, status: "failed", after: USAGE } }, "동기 GC 후 측정 확인 불가"],
    [{ collection: { attempted: true, status: "collected", after: { ...USAGE, heapUsed: USAGE.heapUsed - 1 } } }, "동기 GC 후 측정 확인 불가"],
    [{ workerConcurrency: 2 }, "단일 워커 아님"],
  ];
  for (const [input, reason] of cases) {
    const result = decide(input);
    assert.equal(result.reuse, false, reason);
    assert.equal(result.reason, reason);
  }
  const missing = decide({ resources: { ...RESOURCES, heapAvailableBytes: undefined } });
  assert.equal(missing.reuse, false);
  assert.match(missing.reason, /메모리 통계 누락·비정상: heapAvailableBytes/u);
});

test("비상주 힙 통계로 재사용해도 실제 전체 Program·진단·coverage·최종 snapshot은 보존한다", async () => {
  const root = mkdtempSync(join(tmpdir(), "toonstudio-worker-residency-"));
  const project = join(root, "tsconfig.json");
  const sources = {
    "entry.ts": 'import { a } from "./a"; import { b } from "./b"; export const sum: number = a + b;',
    "a.ts": 'export const a: number = "bad-a";', "b.ts": 'export const b: number = "bad-b";',
  };
  writeFileSync(project, JSON.stringify({ compilerOptions: {
    strict: true, noEmit: true, skipLibCheck: true, types: [], target: "ES2020", lib: ["es5"],
  }, files: ["entry.ts"] }));
  for (const [name, source] of Object.entries(sources)) writeFileSync(join(root, name), source);
  const counts = { loads: 0, spawns: 0, closes: 0, collections: 0 };
  const messages = [];
  const options = { project, cwd: root, heapMb: 13632, maxBytes: 40, workerConcurrency: 1, fastPhases: true };
  const pool = createPersistentWorkerPool(options, root, {
    onProgress: (message) => messages.push(message),
    spawnClient() {
      counts.spawns += 1;
      const session = createPersistentWorkerSession({
        loadProgram(...args) { counts.loads += 1; return loadFullProgram(...args); },
        getMemoryUsage: () => USAGE, getMemoryResources: () => RESOURCES,
        getPeakRssBytes: () => USAGE.rss, collectGarbage() { counts.collections += 1; },
      });
      return { jobsCompleted: 0,
        async run(job) { return session.runJob({ project, cwd: root, ...job }); },
        async close() { counts.closes += 1; session.dispose(); },
        async kill() { session.dispose(); },
      };
    },
  });
  try {
    const expected = mergeDiagnostics([ts.getPreEmitDiagnostics(loadFullProgram(project, root).program).map(serializeDiagnostic)]);
    assert.equal(expected.filter((diagnostic) => diagnostic.code === 2322).length, 2);
    const report = await verifyInShardsAsync(options, (job) => pool.run(job));
    assert.equal(report.complete, true);
    assert.deepEqual(report.diagnostics, expected);
    assertCompleteCoverage(report.identity.files.map((file) => file.path), report.workers.map((worker) => worker.files));
    assert.equal(report.phases.finalSnapshot.fastVerified, true);
    assert.equal(counts.loads, 1);
    assert.equal(counts.spawns, 1);
    assert.equal(counts.closes, 0);
    assert(counts.collections > 0);
    assert(messages.some((message) => message.includes("재사용(측정된 여유 충족)")));
    assert(!messages.some((message) => message.includes("메모리 통계 상호 모순")));
  } finally {
    await pool.closeAll();
    rmSync(root, { recursive: true, force: true });
  }
});
