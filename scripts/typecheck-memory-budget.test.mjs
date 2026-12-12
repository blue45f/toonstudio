import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolveRuntimeExecutionBudget } from "./lib/typecheck-memory-budget.mjs";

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

test("Core는 작은 cgroup과 메모리 경합·불완전한 계측에서 기존 샤드 크기와 가용 힙 한도를 지킨다", () => {
  const restricted = coreBudget({ totalMemoryBytes: 64 * GiB, freeMemoryBytes: 60 * GiB,
    processLimitBytes: 8 * GiB, processAvailableBytes: 6 * GiB });
  assert.equal(restricted.maxBytes, 3 * MiB);
  assert(restricted.heapMb <= 6 * 1024 * 0.8);
  for (const memory of [
    { processAvailableBytes: 14 * GiB - 1 }, { freeMemoryBytes: 14 * GiB - 1 },
    { processLimitBytes: 15 * GiB - 1, processAvailableBytes: 14 * GiB },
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
    const file = new URL(`../.github/workflows/${name}.yml`, import.meta.url);
    const steps = readFileSync(file, "utf8").split(/\n {6}- /u);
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
