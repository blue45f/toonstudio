import { suiteSource } from "./lib/ci-suite-source.mjs";
import assert from "node:assert/strict";
import {
  evaluateWorkerMemoryHeadroom,
  resolveAdaptiveTypecheckLimits,
  resolveRuntimeExecutionBudget,
} from "./lib/typecheck-memory-budget.mjs";
import { parseArguments } from "./lib/typecheck-shards-args.mjs";
import { createPersistentWorkerPool, createPersistentWorkerSession, readMemoryResources } from "./typecheck-shards-worker.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");
const MiB = 1024 ** 2;
const GiB = 1024 ** 3;

function budget(nodeOptions) {
  return resolveRuntimeExecutionBudget(
    { heapMb: 1024, maxBytes: 4 * MiB, explicitHeap: false, workerConcurrency: 1 },
    { env: { NODE_OPTIONS: nodeOptions }, totalMemoryBytes: 32 * GiB, freeMemoryBytes: 24 * GiB, isCi: false },
  );
}

test("NODE_OPTIONS 힙 플래그는 최대값이 아니라 Node와 같은 마지막 값으로 해석한다", () => {
  assert.equal(budget("--max-old-space-size=16384 --max-old-space-size=8192").heapMb, 8192);
  assert.equal(budget("--max-old-space-size=8192 --max-old-space-size=16384").heapMb, 16384);
  assert.equal(budget("--max_old_space_size 16384 --max-old-space-size 8192").heapMb, 8192);
  assert.equal(budget("--max-old-space-size=16384 --max-old-space-size=512").heapMb, 1024);
  assert.equal(budget("--max-old-space-size=16384 --max-old-space-size=0").heapMb, 1024);
});

test("명시 힙 실행 경로는 가용 메모리 경고를 남기면서 검사 예산을 그대로 전달한다", () => {
  const result = resolveRuntimeExecutionBudget(
    { heapMb: 16384, maxBytes: 12 * MiB, explicitHeap: true, autoTune: false, workerConcurrency: 1 },
    { env: {}, totalMemoryBytes: 32 * GiB, freeMemoryBytes: 10.5 * GiB, isCi: false },
  );
  assert.equal(result.heapMb, 16384);
  assert.equal(result.maxBytes, 12 * MiB);
  assert.equal(result.workerConcurrency, 1);
  assert.match(result.memoryWarning, /가용 메모리/u);
});

const coreEnv = {
  CI: "1",
  NODE_OPTIONS: "--max-old-space-size=12288",
  TOONSTUDIO_TYPECHECK_HIGH_MEMORY_HEAP_MB: "12800",
  TOONSTUDIO_TYPECHECK_HIGH_MEMORY_MAX_SOURCE_BYTES: String(12 * MiB),
};
const smallShards = { heapMb: 8192, maxBytes: 3 * MiB, explicitMaxBytes: true, workerConcurrency: 1 };

function coreBudget(memory, env = coreEnv) {
  return resolveRuntimeExecutionBudget(smallShards, {
    env, isCi: true, totalMemoryBytes: 16 * GiB, freeMemoryBytes: 15 * GiB,
    processLimitBytes: Number((1n << 64n) - 1n), processAvailableBytes: 15 * GiB, ...memory,
  });
}

test("Core는 호스트와 프로세스 모두에 여유가 있을 때만 큰 단일 워커 예산을 사용한다", () => {
  for (const processLimitBytes of [Number((1n << 64n) - 1n), 16 * GiB]) {
    const result = coreBudget({ processLimitBytes });
    assert.equal(result.tuningTier, "core-high-memory");
    assert.equal(result.heapMb, 12800);
    assert.equal(result.maxBytes, 12 * MiB);
    assert.equal(result.workerConcurrency, 1);
  }
  const ordinary = coreBudget({}, { CI: "1", NODE_OPTIONS: coreEnv.NODE_OPTIONS });
  assert.equal(ordinary.maxBytes, 3 * MiB);
  assert.equal(ordinary.heapMb, Math.floor(16 * 1024 * 0.72));
  const local = resolveRuntimeExecutionBudget(smallShards, {
    isCi: false, env: { ...coreEnv, NODE_OPTIONS: "" }, totalMemoryBytes: 32 * GiB, freeMemoryBytes: 24 * GiB,
  });
  assert.deepEqual(local, smallShards);
  assert.throws(() => coreBudget({}, { ...coreEnv, TOONSTUDIO_TYPECHECK_HIGH_MEMORY_HEAP_MB: "large" }), /고메모리/u);
});

test("Core는 실측 상한을 64MiB 단위로 내리고 힙 12GiB부터 큰 샤드를 사용한다", () => {
  const bytes = (gib) => Math.floor(gib * GiB);
  const hosted = { totalMemoryBytes: bytes(15.6), processLimitBytes: Number((1n << 64n) - 1n) };
  const byFree = coreBudget({ ...hosted, freeMemoryBytes: bytes(14.2), processAvailableBytes: bytes(14.2) });
  assert.equal(byFree.heapMb, 12480);
  assert.equal(byFree.maxBytes, 12 * MiB);
  assert.deepEqual(byFree.coreMemory, { capacityMb: 15974, availableMb: 14540 });
  const byCapacity = coreBudget({ ...hosted, freeMemoryBytes: 15 * GiB });
  assert.equal(byCapacity.heapMb, 12736);
  assert.equal(byCapacity.maxBytes, 12 * MiB);
  for (const memory of [{ freeMemoryBytes: 14 * GiB }, { processAvailableBytes: 14 * GiB },
    { processLimitBytes: 15 * GiB }]) {
    const floor = coreBudget(memory);
    assert.equal(floor.heapMb, 12288);
    assert.equal(floor.maxBytes, 12 * MiB);
  }
});

test("Core는 12GiB에 조금 못 미치는 실행기에서 검증된 힙을 유지하고 샤드만 작게 둔다", () => {
  const available = 14269 * MiB;
  const actualRunner = coreBudget({ totalMemoryBytes: 15701 * MiB, freeMemoryBytes: available,
    processAvailableBytes: available });
  assert.equal(actualRunner.tuningTier, "core-standard");
  assert.equal(actualRunner.heapMb, 12160);
  assert(actualRunner.heapMb * MiB + 2 * GiB <= available);
  assert.equal(actualRunner.maxBytes, 3 * MiB);
  assert.equal(actualRunner.workerConcurrency, 1);
});

test("Core는 실측 12GiB 경계의 마지막 64MiB 구간에서만 중간 샤드를 사용하며 메모리 여유를 유지한다", () => {
  for (const [memory, heapMb, maxBytes] of [
    [{ totalMemoryBytes: 15701 * MiB, freeMemoryBytes: 14383 * MiB, processAvailableBytes: 14383 * MiB }, 12288, 12 * MiB],
    [{ totalMemoryBytes: 15701 * MiB, freeMemoryBytes: 14323 * MiB, processAvailableBytes: 14323 * MiB }, 12224, 6 * MiB],
    [{ freeMemoryBytes: 14 * GiB - 1 }, 12224, 6 * MiB],
    [{ processAvailableBytes: 14 * GiB - 1 }, 12224, 6 * MiB],
    [{ processLimitBytes: 15 * GiB - 1, processAvailableBytes: 14 * GiB }, 12224, 6 * MiB],
    [{ freeMemoryBytes: 14272 * MiB }, 12224, 6 * MiB],
    [{ freeMemoryBytes: 14272 * MiB - 1 }, 12160, 3 * MiB],
    [{ freeMemoryBytes: 14 * GiB }, 12288, 12 * MiB],
  ]) {
    const result = coreBudget(memory);
    const capacity = Math.min(memory.totalMemoryBytes ?? 16 * GiB, memory.processLimitBytes ?? 16 * GiB);
    const available = Math.min(memory.freeMemoryBytes ?? 15 * GiB, memory.processAvailableBytes ?? 15 * GiB);
    assert.equal(result.heapMb, heapMb);
    assert.equal(result.maxBytes, maxBytes);
    assert.equal(result.tuningTier, heapMb === 12288 ? "core-high-memory" : "core-standard");
    assert.equal(result.workerConcurrency, 1);
    assert(result.heapMb * MiB <= capacity * 0.8);
    assert(result.heapMb * MiB + 2 * GiB <= available);
  }
});

test("Core 경계의 새 샤드 승격은 설정 상한과 6MiB를 지키고 더 큰 기존 명시 예산은 바꾸지 않는다", () => {
  const memory = { totalMemoryBytes: 15701 * MiB, freeMemoryBytes: 14323 * MiB, processAvailableBytes: 14323 * MiB };
  for (const [configuredMiB, expectedMiB] of [[2, 3], [4, 4], [24, 6]]) {
    const result = coreBudget(memory, { ...coreEnv, TOONSTUDIO_TYPECHECK_HIGH_MEMORY_MAX_SOURCE_BYTES: String(configuredMiB * MiB) });
    assert.equal(result.maxBytes, expectedMiB * MiB);
    assert.equal(result.heapMb, 12224);
  }
  const wider = resolveRuntimeExecutionBudget({ ...smallShards, maxBytes: 8 * MiB }, {
    env: { ...coreEnv, TOONSTUDIO_TYPECHECK_HIGH_MEMORY_MAX_SOURCE_BYTES: String(4 * MiB) },
    isCi: true, processLimitBytes: Number((1n << 64n) - 1n), ...memory,
  });
  assert.equal(wider.maxBytes, 8 * MiB);
  assert.equal(wider.heapMb, 12224);
});

test("Core는 작은 cgroup과 메모리 경합·불완전한 계측에서 기존 샤드 크기와 가용 힙 한도를 지킨다", () => {
  const restricted = coreBudget({ totalMemoryBytes: 64 * GiB, freeMemoryBytes: 60 * GiB,
    processLimitBytes: 8 * GiB, processAvailableBytes: 6 * GiB });
  assert.equal(restricted.maxBytes, 3 * MiB);
  assert(restricted.heapMb <= 6 * 1024 * 0.8);
  for (const memory of [
    { processLimitBytes: 0 }, { processLimitBytes: undefined }, { processLimitBytes: Number.MAX_SAFE_INTEGER + 1 },
    { processAvailableBytes: Number.NaN }, { processAvailableBytes: 17 * GiB },
  ]) {
    const result = coreBudget(memory);
    assert.equal(result.tuningTier, "core-standard");
    assert.equal(result.maxBytes, 3 * MiB);
    assert(result.heapMb < 12800);
  }
  assert.throws(() => coreBudget({ processAvailableBytes: 256 * MiB }), /최소 힙/u);
});

test("창작자 홈·자료·연결·의견·마무리 화면 검사는 기존 명령을 유지하고 측정한 메모리만 사용한다", () => {
  for (const [name, command, count = 1] of [
    ["creator-promotion-validation", "pnpm run typecheck"],
    ["creator-resources", "pnpm typecheck"],
    ["integration-runtime-connectors", "pnpm run typecheck:web"],
    ["feedback-community-validation", "node scripts/ci-shared-typecheck.mjs reuse-or-run"],
    ["studio-finishing-quality", "node scripts/ci-shared-typecheck.mjs reuse-or-run", 2],
  ]) {
    const file = name;
    const steps = suiteSource(file).split(/\n {6}- /u);
    const checks = steps.filter((block) => block.includes(command));
    assert.equal(checks.length, count, `${name} 타입 검사 수`);
    for (const step of checks) {
      const flags = Object.fromEntries([...step.matchAll(/(TOONSTUDIO_TYPECHECK_HIGH_MEMORY_\w+): '(\d+)'/gu)]
        .map(([, key, value]) => [key, value]));
      assert.equal(flags.TOONSTUDIO_TYPECHECK_HIGH_MEMORY_HEAP_MB, coreEnv.TOONSTUDIO_TYPECHECK_HIGH_MEMORY_HEAP_MB);
      assert.equal(flags.TOONSTUDIO_TYPECHECK_HIGH_MEMORY_MAX_SOURCE_BYTES, coreEnv.TOONSTUDIO_TYPECHECK_HIGH_MEMORY_MAX_SOURCE_BYTES);
      assert.equal(coreBudget({}, flags).workerConcurrency, 1);
      assert.equal(coreBudget({ processAvailableBytes: 10 * GiB }, flags).tuningTier, "core-standard");
    }
  }
});

// 실제 메모리를 점유하지 않는 계측 fixture다. production reader와 기존 vm_stat 파서를 그대로 호출한다.
function measuredResourceOptions(overrides = {}) {
  const sample = {
    physicalFreeBytes: 128 * MiB, inactiveBytes: 4 * GiB, speculativeBytes: 64 * MiB,
    purgeableBytes: GiB, processAvailableBytes: 5 * GiB, processLimitBytes: 0,
    heapAvailableBytes: 896 * MiB, heapUsedBytes: 11 * GiB, ...overrides,
  };
  const pageSize = 16384;
  const vmStat = [
    `Mach Virtual Memory Statistics: (page size of ${pageSize} bytes)`,
    // Apple vm_stat의 표시 free는 kernel free_count에서 speculative_count를 뺀 값이다.
    `Pages free: ${(sample.physicalFreeBytes - sample.speculativeBytes) / pageSize}.`,
    `Pages inactive: ${sample.inactiveBytes / pageSize}.`,
    `Pages speculative: ${sample.speculativeBytes / pageSize}.`,
    `Pages purgeable: ${sample.purgeableBytes / pageSize}.`,
  ].join("\n");
  return {
    getHeapStatisticsFn: () => ({ heap_size_limit: 12 * GiB,
      total_available_size: sample.heapAvailableBytes, used_heap_size: sample.heapUsedBytes }),
    processMemory: { availableMemory: () => sample.processAvailableBytes,
      constrainedMemory: () => sample.processLimitBytes },
    hostMemoryOptions: { platform: "darwin", freememFn: () => sample.physicalFreeBytes, execFileFn: () => vmStat },
    totalmemFn: () => 32 * GiB,
  };
}

const measuredJob = { project: "/fixture/tsconfig.json", cwd: "/fixture", phase: "verify-snapshot",
  recycleThresholds: { maxRssBytes: 10 * GiB, maxHeapUsedBytes: 10 * GiB } };

function measuredSession(nextOptions, overrides = {}) {
  const events = [];
  let collected = false;
  const session = createPersistentWorkerSession({
    verifySnapshot() { collected = false; return { matched: true }; },
    getMemoryUsage() {
      events.push(collected ? "usage-after-gc" : "usage-before-gc");
      return { rss: 4 * GiB, heapUsed: collected ? 11 * GiB : 11.25 * GiB };
    },
    getPeakRssBytes: () => 4 * GiB,
    collectGarbage() { events.push("gc"); collected = true; },
    getMemoryResources() { events.push("resources"); return readMemoryResources(nextOptions()); },
    ...overrides,
  });
  return { session, events };
}

function measuredHeadroom(result, overrides = {}) {
  return evaluateWorkerMemoryHeadroom({ memoryUsage: result.memoryUsage, resources: result.memoryResources,
    collection: result.memoryCollection, ...overrides });
}

test("워커 resource reader는 낮은 macOS physical free와 회수 가능한 host available을 구분한다", () => {
  const options = measuredResourceOptions();
  const resources = readMemoryResources(options);
  assert.equal(options.hostMemoryOptions.freememFn(), 128 * MiB);
  assert.deepEqual(resources, {
    heapSizeLimitBytes: 12 * GiB, heapAvailableBytes: 896 * MiB, heapUsedBytes: 11 * GiB,
    processAvailableBytes: 5 * GiB, hostAvailableBytes: 5 * GiB + 128 * MiB,
    hostTotalBytes: 32 * GiB, processLimitBytes: 0,
  });
  options.hostMemoryOptions.platform = "linux";
  options.hostMemoryOptions.execFileFn = () => assert.fail("Linux는 vm_stat을 실행하지 않는다");
  assert.equal(readMemoryResources(options).hostAvailableBytes, 128 * MiB);
});

test("동기 GC 뒤 충분한 process·host 가용량을 재측정한 단일 워커는 같은 임계치에서 재사용된다", async () => {
  const meter = measuredSession(() => measuredResourceOptions());
  let spawned = 0;
  let closed = 0;
  const pool = createPersistentWorkerPool({ project: measuredJob.project, heapMb: 12288, workerConcurrency: 1 }, "/fixture", {
    recycleThresholds: measuredJob.recycleThresholds,
    spawnClient() {
      spawned += 1;
      return { jobsCompleted: 0, run: (job) => meter.session.runJob({ ...measuredJob, ...job }),
        close: async () => { closed += 1; }, kill: async () => {} };
    },
  });
  try {
    for (let index = 0; index < 2; index += 1) {
      const result = await pool.run(measuredJob);
      assert.equal(result.memoryHeadroom.reuse, true);
      assert.equal(result.memoryHeadroom.availableMemoryBytes, 5 * GiB);
      assert.equal(result.memoryHeadroom.availableReserveBytes, 2 * GiB);
      assert.equal(result.memoryHeadroom.heapReserveBytes, 768 * MiB);
      assert.deepEqual(result.memoryCollection.after, result.memoryUsage);
    }
    assert.equal(spawned, 1);
    assert.equal(closed, 0);
    assert.deepEqual(meter.events, Array.from({ length: 2 }, () => ["usage-before-gc", "gc", "usage-after-gc", "resources"]).flat());
  } finally { await pool.closeAll(); }
});

test("다음 GC에서 host 또는 process 가용량이 줄면 초기 측정값을 재사용하지 않고 워커를 교체한다", async () => {
  for (const shortage of [{ inactiveBytes: 512 * MiB, purgeableBytes: 0 }, { processAvailableBytes: 2 * GiB - 1 }]) {
    const samples = [measuredResourceOptions(), measuredResourceOptions(shortage), measuredResourceOptions()];
    let sampled = 0;
    let spawned = 0;
    let closed = 0;
    const pool = createPersistentWorkerPool({ project: measuredJob.project, heapMb: 12288, workerConcurrency: 1 }, "/fixture", {
      recycleThresholds: measuredJob.recycleThresholds,
      spawnClient() {
        spawned += 1;
        const meter = measuredSession(() => samples[sampled++]);
        return { jobsCompleted: 0, run: (job) => meter.session.runJob({ ...measuredJob, ...job }),
          close: async () => { closed += 1; }, kill: async () => {} };
      },
    });
    try {
      assert.equal((await pool.run(measuredJob)).memoryHeadroom.reuse, true);
      const lower = await pool.run(measuredJob);
      assert.equal(lower.memoryHeadroom.reuse, false);
      assert.equal(lower.memoryHeadroom.reason, "프로세스·호스트 여유 부족");
      assert.equal(lower.memoryHeadroom.availableMemoryBytes, Math.min(
        lower.memoryResources.hostAvailableBytes, lower.memoryResources.processAvailableBytes));
      assert.equal(closed, 1);
      assert.equal((await pool.run(measuredJob)).memoryHeadroom.reuse, true);
      assert.equal(sampled, 3);
      assert.equal(spawned, 2);
    } finally { await pool.closeAll(); }
  }
});

test("vm_stat 실패·해석 불가는 낮은 raw free로 돌아가며 다른 계측 실패도 재사용 근거가 되지 않는다", () => {
  const cases = [
    ["vm_stat 실패", (options) => { options.hostMemoryOptions.execFileFn = () => { throw new Error("vm_stat timeout"); }; }, true],
    ["vm_stat 해석 불가", (options) => { options.hostMemoryOptions.execFileFn = () => "unrecognized output"; }, true],
    ["host free 실패", (options) => { options.hostMemoryOptions.freememFn = () => { throw new Error("free unavailable"); }; }],
    ["host free 비정상", (options) => { options.hostMemoryOptions.freememFn = () => Number.NaN; }],
    ["process available 누락", (options) => { options.processMemory.availableMemory = undefined; }],
    ["process available 실패", (options) => { options.processMemory.availableMemory = () => { throw new Error("process unavailable"); }; }],
    ["V8 계측 실패", (options) => { options.getHeapStatisticsFn = () => { throw new Error("heap unavailable"); }; }],
  ];
  for (const [label, alter, rawFallback] of cases) {
    const options = measuredResourceOptions();
    alter(options);
    const meter = measuredSession(() => options);
    const result = meter.session.runJob(measuredJob);
    assert.equal(measuredHeadroom(result).reuse, false, label);
    assert.equal(result.memoryCollection.status, "collected", label);
    assert.deepEqual(meter.events, ["usage-before-gc", "gc", "usage-after-gc", "resources"], label);
    if (rawFallback) {
      assert.equal(result.memoryResources.hostAvailableBytes, 128 * MiB, label);
      assert.equal(measuredHeadroom(result).reason, "프로세스·호스트 여유 부족", label);
    }
  }
});

test("새 host 측정도 동기 GC 증거 없이 읽거나 워커 재사용에 쓰지 않는다", () => {
  for (const collectGarbage of [null, () => { throw new Error("gc failed"); }, () => Promise.resolve()]) {
    const meter = measuredSession(() => assert.fail("완료된 동기 GC 없이 resource를 읽을 수 없다"), { collectGarbage });
    const result = meter.session.runJob(measuredJob);
    assert.equal(measuredHeadroom(result).reuse, false);
    assert.equal(measuredHeadroom(result).reason, "동기 GC 후 측정 확인 불가");
    assert.equal(meter.events.includes("resources"), false);
  }
});

test("회수 가능한 host 가용량이 커도 기존 V8·RSS·프로세스 상한·GC 일치·단일 워커 보호를 유지한다", () => {
  for (const [sample, reason] of [
    [{ heapAvailableBytes: 768 * MiB - 1 }, "V8 힙 여유 부족"],
    [{ processLimitBytes: 4 * GiB, processAvailableBytes: 3 * GiB }, "RSS 상한 초과"],
    [{ processLimitBytes: undefined }, "메모리 통계 누락·비정상"],
  ]) {
    const result = measuredSession(() => measuredResourceOptions(sample)).session.runJob(measuredJob);
    const headroom = measuredHeadroom(result);
    assert.equal(headroom.reuse, false);
    assert.ok(headroom.reason.startsWith(reason), headroom.reason);
  }
  const result = measuredSession(() => measuredResourceOptions()).session.runJob(measuredJob);
  assert.equal(measuredHeadroom(result, { workerConcurrency: 2 }).reason, "단일 워커 아님");
  assert.equal(measuredHeadroom(result, { collection: { ...result.memoryCollection,
    after: { ...result.memoryUsage, heapUsed: result.memoryUsage.heapUsed - 1 } } }).reason, "동기 GC 후 측정 확인 불가");
});

test("로컬 호스트 메모리 계층(local-24g/local-32g/local-48g+)은 과메모리 방지 상한을 사용하고 CI는 8192MiB 기본 계약을 유지한다", () => {
  assert.deepEqual(resolveAdaptiveTypecheckLimits({ totalMemoryBytes: 24 * GiB, isCi: false }), {
    heapMb: 6144,
    maxBytes: 4 * MiB,
    tier: "local-24g",
    totalMemoryGiB: 24,
  });
  assert.deepEqual(resolveAdaptiveTypecheckLimits({ totalMemoryBytes: 32 * GiB, isCi: false }), {
    heapMb: 8192,
    maxBytes: 8 * MiB,
    tier: "local-32g",
    totalMemoryGiB: 32,
  });
  assert.deepEqual(resolveAdaptiveTypecheckLimits({ totalMemoryBytes: 64 * GiB, isCi: false }), {
    heapMb: 12288,
    maxBytes: 16 * MiB,
    tier: "local-48g+",
    totalMemoryGiB: 64,
  });
  for (const totalGiB of [7, 16, 32, 64]) {
    assert.deepEqual(resolveAdaptiveTypecheckLimits({ totalMemoryBytes: totalGiB * GiB, isCi: true }), {
      heapMb: 8192,
      maxBytes: 4 * MiB,
      tier: "ci-safe",
      totalMemoryGiB: totalGiB,
    });
  }
});

test("분산 --runner-shard 모드는 러너별 여유 메모리 편차와 무관하게 동일한 maxBytes 분할 예산을 유지한다", () => {
  const runnerInputs = [
    { totalMemoryBytes: 15701 * MiB, freeMemoryBytes: 13855 * MiB, processAvailableBytes: 13855 * MiB },
    { totalMemoryBytes: 15983 * MiB, freeMemoryBytes: 14276 * MiB, processAvailableBytes: 14276 * MiB },
    { totalMemoryBytes: 15983 * MiB, freeMemoryBytes: 15100 * MiB, processAvailableBytes: 15100 * MiB },
  ];
  for (let idx = 0; idx < runnerInputs.length; idx += 1) {
    const result = resolveRuntimeExecutionBudget(
      { ...smallShards, runnerShard: { index: idx + 1, count: 12 } },
      { env: coreEnv, isCi: true, processLimitBytes: Number((1n << 64n) - 1n), ...runnerInputs[idx] },
    );
    assert.equal(result.maxBytes, 3 * MiB, `러너 ${idx + 1}의 분할 크기가 달라지면 병합 메타데이터가 어긋납니다.`);
  }
});

function distributedCoreBudget(memory = {}, env = coreEnv) {
  return resolveRuntimeExecutionBudget(
    { ...smallShards, maxActiveFiles: 180, runnerShard: { index: 7, count: 12 } },
    {
      env, isCi: true, totalMemoryBytes: 15983 * MiB, freeMemoryBytes: 13909 * MiB,
      processLimitBytes: Number((1n << 64n) - 1n), processAvailableBytes: 13909 * MiB, ...memory,
    },
  );
}

test("Core 분산 검사만 15GiB 이상에서 가용량에 따라 시작 힙을 64MiB씩 조정한다", () => {
  for (const [memory, expected] of [
    [{ totalMemoryBytes: 15701 * MiB, freeMemoryBytes: 13838 * MiB }, 12288],
    [{}, 12352],
    [{ totalMemoryBytes: 15 * GiB, freeMemoryBytes: 13.5 * GiB }, 12288],
    [{ processLimitBytes: 15 * GiB }, 12288],
    [{ totalMemoryBytes: 15 * GiB - 1 }, 11840],
    [{ processLimitBytes: 15 * GiB - 1 }, 11840],
    [{ freeMemoryBytes: 12.75 * GiB }, 11008],
    [{ processAvailableBytes: 13 * GiB }, 11520],
    [{ freeMemoryBytes: 13.25 * GiB }, 12032],
    [{ processAvailableBytes: Math.floor(13.49 * GiB) }, 12224],
    [{ freeMemoryBytes: 13.5 * GiB - 1 }, 12224],
    [{ processAvailableBytes: 13.5 * GiB - 1 }, 12224],
    [{ processAvailableBytes: 13888 * MiB - 1 }, 12288],
    [{ processAvailableBytes: 13888 * MiB }, 12352],
    [{ freeMemoryBytes: 14 * GiB, processAvailableBytes: 14 * GiB }, 12352],
    [{ freeMemoryBytes: 15 * GiB, processAvailableBytes: 15 * GiB }, 12736],
  ]) {
    const result = distributedCoreBudget(memory);
    assert.equal(result.heapMb, expected, JSON.stringify(memory));
    assert.equal(result.workerConcurrency, 1);
    assert.equal(result.maxBytes, 3 * MiB);
    assert.equal(result.maxActiveFiles, 180);
    assert(result.heapMb <= result.coreMemory.capacityMb * 0.8);
    assert(result.heapMb + 1536 <= result.coreMemory.availableMb);
  }
  assert.equal(coreBudget({ totalMemoryBytes: 15983 * MiB, freeMemoryBytes: 13909 * MiB }).heapMb, 11840);
  for (const [configured, expected] of [[12224, 11840], [12288, 12288]]) {
    assert.equal(distributedCoreBudget({}, {
      ...coreEnv, TOONSTUDIO_TYPECHECK_HIGH_MEMORY_HEAP_MB: String(configured),
    }).heapMb, expected);
  }
  for (const memory of [{ processLimitBytes: 0 }, { processAvailableBytes: NaN }, { freeMemoryBytes: 16 * GiB }]) {
    assert(distributedCoreBudget(memory).heapMb < 12288);
  }
});

test("분산 워커의 시작 힙은 가용량 경계에서 한 번에 64MiB 넘게 뛰지 않는다", () => {
  let previous = 11008;
  for (let free = 12.75 * 1024; free <= 14.25 * 1024; free += 1) {
    const result = distributedCoreBudget({ freeMemoryBytes: free * MiB, processAvailableBytes: free * MiB });
    assert([0, 64].includes(result.heapMb - previous), `${free}MiB에서 ${previous} → ${result.heapMb}`);
    assert(result.heapMb + 1536 <= free);
    previous = result.heapMb;
  }
});

test("시간 초과된 분산 러너 세 곳에서 시작 힙을 확보해도 GC 후 실측 V8 여유가 부족하면 교체한다", () => {
  for (const [capacity, free, expected, rss, used, headroom, afterGc] of [
    [15701, 13818, 12224, 11.87, 11.36, 0.20, 2.21],
    [15983, 13909, 12352, 12.01, 11.45, 0.23, 2.23],
    [15983, 14043, 12352, 12.08, 11.53, 0.27, 2.19],
  ]) {
    const memory = { totalMemoryBytes: capacity * MiB, freeMemoryBytes: free * MiB, processAvailableBytes: free * MiB };
    const budget = distributedCoreBudget(memory);
    assert.equal(budget.heapMb, expected);
    const usage = { rss: Math.ceil(rss * GiB), heapUsed: Math.ceil(used * GiB) };
    const available = Math.floor(afterGc * GiB);
    const decision = evaluateWorkerMemoryHeadroom({
      memoryUsage: usage, collection: { attempted: true, status: "collected", after: usage },
      resources: {
        heapSizeLimitBytes: (budget.heapMb + 192) * MiB, heapUsedBytes: usage.heapUsed,
        heapAvailableBytes: Math.floor(headroom * GiB), hostTotalBytes: memory.totalMemoryBytes,
        hostAvailableBytes: available, processAvailableBytes: available, processLimitBytes: Number((1n << 64n) - 1n),
      },
    });
    assert.equal(decision.reason, "V8 힙 여유 부족");
    assert.equal(decision.reuse, false);
  }
});

test("분산 워커는 시작 힙을 조정해도 GC 후 V8 768MiB·호스트와 프로세스 2GiB 여유를 각각 요구한다", () => {
  const usage = { rss: Math.ceil(11.97 * GiB), heapUsed: Math.ceil(11.47 * GiB) };
  const budget = distributedCoreBudget();
  // 이 러너의 실측 V8 한도에는 old space 외의 192MiB가 포함됐다.
  const heapSizeLimitBytes = (budget.heapMb + 192) * MiB;
  const available = Math.floor(2.45 * GiB);
  const decision = (overrides) => evaluateWorkerMemoryHeadroom({
    memoryUsage: usage, collection: { attempted: true, status: "collected", after: usage },
    resources: {
      heapSizeLimitBytes, heapUsedBytes: usage.heapUsed, heapAvailableBytes: heapSizeLimitBytes - usage.heapUsed,
      hostTotalBytes: budget.coreMemory.capacityMb * MiB, hostAvailableBytes: available,
      processAvailableBytes: available, processLimitBytes: Number((1n << 64n) - 1n), ...overrides,
    },
  });
  assert.equal(decision().reuse, true);
  assert.equal(decision({ heapSizeLimitBytes: heapSizeLimitBytes - 64 * MiB }).reuse, false);
  assert.equal(decision({ heapAvailableBytes: 768 * MiB - 1 }).reuse, false);
  assert.equal(decision({ hostAvailableBytes: 2 * GiB - 1 }).reuse, false);
  assert.equal(decision({ processAvailableBytes: 2 * GiB - 1 }).reuse, false);
});

test("가용 메모리 부족으로 free-clamped된 워커 힙은 NODE_OPTIONS host-heap 승격으로 덮어쓰지 않는다", () => {
  // 32GiB 로컬 머신에서 가용 메모리가 9.6GiB(또는 9.65GiB -> 7872MB)일 때
  // agent-harness가 전달하는 NODE_OPTIONS=--max-old-space-size=12288이 힙을 다시 올리면 안 된다.
  for (const [freeGiB, expectedHeapMb] of [[9.6, 7808], [9.65, 7872]]) {
    const parsed = parseArguments(["--changed-only"], {
      totalMemoryBytes: 32 * GiB,
      freeMemoryBytes: freeGiB * GiB,
      isCi: false,
      env: { NODE_OPTIONS: "--max-old-space-size=12288" },
    });
    assert.equal(parsed.heapMb, expectedHeapMb);
    assert.equal(parsed.tuningTier, "local-32g+free-clamped");
    assert.equal(parsed.memoryGuard?.clamped, true);
    const resolved = resolveRuntimeExecutionBudget(parsed, {
      env: { NODE_OPTIONS: "--max-old-space-size=12288" },
      totalMemoryBytes: 32 * GiB,
      freeMemoryBytes: freeGiB * GiB,
      isCi: false,
    });
    assert.equal(resolved.heapMb, expectedHeapMb);
    assert.equal(resolved.tuningTier, "local-32g+free-clamped");
    assert.equal(resolved.memoryGuard?.effectiveHeapMb, expectedHeapMb);
  }
  // parseArguments와 resolveRuntimeExecutionBudget 사이 가용 메모리가 소폭 반등해도
  // 이미 free-clamped된 예산은 host-heap으로 다시 올리지 않는다.
  const clampedAtParse = parseArguments(["--changed-only"], {
    totalMemoryBytes: 32 * GiB,
    freeMemoryBytes: 9.65 * GiB,
    isCi: false,
    env: {},
  });
  const afterBounce = resolveRuntimeExecutionBudget(clampedAtParse, {
    env: { NODE_OPTIONS: "--max-old-space-size=12288" },
    totalMemoryBytes: 32 * GiB,
    freeMemoryBytes: 10.2 * GiB,
    isCi: false,
  });
  assert.equal(afterBounce.heapMb, 7872);
  assert.equal(afterBounce.tuningTier, "local-32g+free-clamped");
});
