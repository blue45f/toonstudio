import assert from "node:assert/strict";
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
