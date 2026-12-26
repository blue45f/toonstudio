import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  evaluateWorkerMemoryHeadroom, readHostAvailableMemoryBytes, resolveRuntimeExecutionBudget, resolveWorkerRecycleThresholds,
} from "./lib/typecheck-memory-budget.mjs";
import { createPersistentWorkerPool } from "./typecheck-shards-worker.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");
const MIB = 1024 ** 2;
const GIB = 1024 ** 3;
const RAW_FREE_BYTES = 256 * MIB;
const DARWIN_VM_STAT = [
  "Mach Virtual Memory Statistics: (page size of 16384 bytes)",
  "Pages free: 16384.",
  "Pages inactive: 131072.",
  "Pages speculative: 32768.",
  "Pages purgeable: 16384.",
].join("\n");

test("Core 분산 워커가 종료되면 최신 가용량과 힙 상한만 반영하고 검사 배정은 유지한다", async () => {
  const input = { heapMb: 8192, maxBytes: 3 * MIB, maxActiveFiles: 180, runnerShard: { index: 2, count: 12 } };
  const env = { CI: "1", TOONSTUDIO_TYPECHECK_HIGH_MEMORY_HEAP_MB: "12288",
    TOONSTUDIO_TYPECHECK_HIGH_MEMORY_MAX_SOURCE_BYTES: String(12 * MIB) };
  const samples = [
    { freeMemoryBytes: 13846 * MIB, processAvailableBytes: 13846 * MIB },
    { freeMemoryBytes: 14500 * MIB, processAvailableBytes: 14500 * MIB },
    { freeMemoryBytes: 14500 * MIB, processAvailableBytes: 14269 * MIB },
    { freeMemoryBytes: 14500 * MIB, processAvailableBytes: undefined },
    { freeMemoryBytes: 14500 * MIB, processLimitBytes: 8 * GIB, processAvailableBytes: 6 * GIB },
    { freeMemoryBytes: 14500 * MIB, processAvailableBytes: undefined },
  ];
  let live = 0;
  const refreshBudget = () => {
    assert.equal(live, 0, "이전 워커의 close가 완료되어야 합니다.");
    assert(samples.length > 0);
    return resolveRuntimeExecutionBudget(input, { env, isCi: true, totalMemoryBytes: 15701 * MIB,
      processLimitBytes: Number((1n << 64n) - 1n), ...samples.shift() });
  };
  const initial = refreshBudget();
  const heaps = [];
  const pool = createPersistentWorkerPool(initial, "/fixture", {
    refreshBudget,
    spawnClient({ heapMb, maxBytes, maxActiveFiles, runnerShard, workerConcurrency }) {
      live += 1;
      heaps.push(heapMb);
      assert.deepEqual({ maxBytes, maxActiveFiles, runnerShard, workerConcurrency },
        { maxBytes: input.maxBytes, maxActiveFiles: 180, runnerShard: input.runnerShard, workerConcurrency: 1 });
      return { jobsCompleted: 0,
        async run({ recycleThresholds }) {
          assert.deepEqual(recycleThresholds, resolveWorkerRecycleThresholds({ heapMb }));
          return { memoryUsage: { rss: heapMb * MIB, heapUsed: Math.floor(heapMb * MIB * 0.9) } };
        },
        async close() { await Promise.resolve(); live -= 1; },
      };
    },
  });
  try {
    await pool.run({ phase: "inventory-preflight" });
    assert.equal(samples.length, 5, "다음 작업 요청 전에는 예산을 미리 정하지 않습니다.");
    for (let i = 0; i < 4; i += 1) await pool.run({ phase: "semantic" });
    await pool.run({ phase: "verify-snapshot" });
    const restrictedHeap = Math.floor(6 * 1024 * 0.8);
    // 같은 실행기에서는 종료 직후의 낮은 측정이나 측정 불가로 힙을 줄이지 않고, 프로세스 한도가 바뀐 경우만 줄인다.
    assert.deepEqual(heaps, [initial.heapMb, 12288, 12288, 12288, restrictedHeap, restrictedHeap]);
    assert.equal(initial.heapMb, 12288);
    assert.equal(samples.length, 0);
  } finally { await pool.closeAll(); }
});

test("분산 워커 종료 직후 회수되지 않은 메모리는 재측정하고 마지막 실측 상한을 쓴다", async () => {
  const sample = (availableMb, heapMb, capacityMb = 15983) => ({ heapMb, coreMemory: { capacityMb, availableMb } });
  const low = sample(1953, 1562);
  const recovered = sample(14678, 12608);
  for (const [readings, expected, delays] of [
    [[low, low, recovered], 12672, [100, 400]],
    // 재측정 뒤에도 낮으면 같은 실행기의 직전 힙을 유지한다.
    [[low, low, low, sample(1830, 1464)], 12672, [100, 400, 1000]],
    [[sample(6080, 4864, 8192)], 4864, []],
    [[sample(null, 12800)], 12672, []],
    [[sample(14601, 12544)], 12672, []],
  ]) {
    const options = { ...sample(14745, 12672), workerConcurrency: 1 };
    const observed = [];
    let open = false;
    const heaps = [];
    const pool = createPersistentWorkerPool(options, "/fixture", {
      refreshBudget() {
        assert.equal(open, false);
        assert.ok(readings.length);
        return readings.shift();
      },
      async waitForRelease(ms) {
        assert.equal(open, false);
        observed.push(ms);
      },
      spawnClient({ heapMb }) {
        assert.equal(open, false);
        open = true;
        heaps.push(heapMb);
        return {
          jobsCompleted: 0,
          async run() { return { memoryUsage: { rss: heapMb * MIB, heapUsed: heapMb * MIB } }; },
          async close() { open = false; },
        };
      },
    });
    try {
      await pool.run({ phase: "inventory-preflight" });
      await pool.run({ phase: "semantic" });
      assert.deepEqual(heaps, [12672, expected]);
      assert.deepEqual(observed, delays);
      assert.equal(readings.length, 0);
      assert.equal(options.heapMb, 12672);
    } finally { await pool.closeAll(); }
  }
});

test("Core 최소 힙 확보 실패도 종료 후 제한된 메모리 회수 재측정을 거친다", async () => {
  const input = { heapMb: 8192, maxBytes: 3 * MIB, maxActiveFiles: 180, runnerShard: { index: 2, count: 12 } };
  const env = { CI: "1", TOONSTUDIO_TYPECHECK_HIGH_MEMORY_HEAP_MB: "12288",
    TOONSTUDIO_TYPECHECK_HIGH_MEMORY_MAX_SOURCE_BYTES: String(12 * MIB) };
  const budget = (available) => resolveRuntimeExecutionBudget(input, { env, isCi: true, totalMemoryBytes: 15701 * MIB,
    processLimitBytes: Number((1n << 64n) - 1n), freeMemoryBytes: available * MIB, processAvailableBytes: available * MIB });
  for (const [samples, expectedDelays, success] of [
    [[1024, 14500], [100], true],
    [[1024, 1024, 1024, 1024], [100, 400, 1000], false],
  ]) {
    const observed = [];
    let live = false;
    let spawned = 0;
    const pool = createPersistentWorkerPool(budget(14500), "/fixture", {
      refreshBudget() { assert.equal(live, false); assert.ok(samples.length); return budget(samples.shift()); },
      async waitForRelease(ms) { assert.equal(live, false); observed.push(ms); },
      spawnClient({ heapMb }) {
        assert.equal(live, false); live = true; spawned += 1;
        return { jobsCompleted: 0, async run() { return { memoryUsage: { rss: heapMb * MIB, heapUsed: heapMb * MIB } }; },
          async close() { live = false; } };
      },
    });
    try {
      await pool.run({ phase: "inventory-preflight" });
      if (success) await pool.run({ phase: "semantic" });
      else await assert.rejects(pool.run({ phase: "semantic" }), /최소 힙/);
      assert.deepEqual(observed, expectedDelays);
      assert.equal(samples.length, 0);
      assert.equal(spawned, success ? 2 : 1);
    } finally { await pool.closeAll(); }
  }
});

test("호스트 가용량은 Darwin의 회수 가능 페이지를 반영하고 raw free보다 작아지지 않는다", () => {
  const options = { platform: "darwin", freememFn: () => RAW_FREE_BYTES, execFileFn: () => DARWIN_VM_STAT };
  assert.equal(readHostAvailableMemoryBytes(options), 3 * GIB);
  assert.equal(readHostAvailableMemoryBytes({ ...options, freememFn: () => 4 * GIB }), 4 * GIB);
});

test("호스트 조회 실패·파싱 불가와 다른 운영체제에서는 raw free를 유지한다", () => {
  const options = { platform: "darwin", freememFn: () => RAW_FREE_BYTES };
  for (const execFileFn of [
    () => { throw new Error("vm_stat 실행 실패"); },
    () => "지원하지 않는 출력",
    () => "Mach Virtual Memory Statistics: (page size of 0 bytes)\nPages free: 123.",
  ]) assert.equal(readHostAvailableMemoryBytes({ ...options, execFileFn }), RAW_FREE_BYTES);
  let calls = 0;
  for (const platform of ["linux", "win32"]) {
    assert.equal(readHostAvailableMemoryBytes({ ...options, platform, execFileFn: () => { calls += 1; return DARWIN_VM_STAT; } }), RAW_FREE_BYTES);
  }
  assert.equal(calls, 0);
});

function sampleWorkerHostMemory({ failVmStat = false, processAvailableBytes = 4 * GIB } = {}) {
  // OS 경계만 별도 프로세스에서 제어한다. 워커의 기본 GC·메모리 조회·재사용 판정은 그대로 실행한다.
  const source = `
    import os from "node:os";
    import childProcess from "node:child_process";
    import { syncBuiltinESMExports } from "node:module";
    Object.defineProperty(process, "platform", { value: "darwin" });
    os.freemem = () => ${RAW_FREE_BYTES};
    os.totalmem = () => ${16 * GIB};
    process.availableMemory = () => ${processAvailableBytes};
    process.constrainedMemory = () => 0;
    const originalExecFileSync = childProcess.execFileSync;
    let vmStatCalls = 0;
    childProcess.execFileSync = (command, args, options) => {
      if (command !== "vm_stat") return originalExecFileSync(command, args, options);
      vmStatCalls += 1;
      if (${failVmStat}) throw new Error("vm_stat 실행 실패");
      return ${JSON.stringify(DARWIN_VM_STAT)};
    };
    syncBuiltinESMExports();
    const { createPersistentWorkerSession } = await import(${JSON.stringify(new URL("./typecheck-shards-worker.mjs", import.meta.url).href)});
    const session = createPersistentWorkerSession({ verifySnapshot: () => ({ matched: true }) });
    const result = session.runJob({ phase: "verify-snapshot", project: "/fixture/tsconfig.json", cwd: "/fixture",
      recycleThresholds: { maxRssBytes: 1, maxHeapUsedBytes: 1 } });
    process.stdout.write(JSON.stringify({ vmStatCalls, result }));
  `;
  const child = spawnSync(process.execPath, ["--max-old-space-size=2048", "--expose-gc", "--input-type=module", "-e", source], {
    encoding: "utf8", timeout: 10000,
  });
  assert.equal(child.status, 0, `${child.error?.message ?? ""}\n${child.stderr}`);
  return JSON.parse(child.stdout);
}

for (const [name, options, expectedHostBytes, expectedReuse] of [
  ["회수 가능한 호스트 여유", {}, 3 * GIB, true],
  ["호스트 조회 실패", { failVmStat: true }, RAW_FREE_BYTES, false],
  ["프로세스 여유 부족", { processAvailableBytes: GIB }, 3 * GIB, false],
]) {
  test("실제 워커의 기본 조회: " + name, () => {
    const { vmStatCalls, result } = sampleWorkerHostMemory(options);
    assert.equal(vmStatCalls, 1);
    assert.equal(result.memoryCollection.status, "collected");
    assert.deepEqual(result.memoryUsage, result.memoryCollection.after);
    assert.equal(result.memoryResources.hostAvailableBytes, expectedHostBytes);
    const decision = evaluateWorkerMemoryHeadroom({ memoryUsage: result.memoryUsage,
      resources: result.memoryResources, collection: result.memoryCollection });
    assert.equal(decision.reuse, expectedReuse, decision.reason);
    if (!expectedReuse) assert.equal(decision.reason, "프로세스·호스트 여유 부족");
  });
}
