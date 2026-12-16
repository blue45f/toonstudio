import { describe, expect, it } from "vitest";
import { readWorkerBinary } from "./zero-copy-transport-buffers";

import {
  SabByteRingBuffer,
  WorkerPoolAbortedError,
  WorkerPoolBackpressureError,
  ZeroCopyWorkerPool,
  collectUniqueTransferableBuffers,
  resolveOptimalWorkerPoolSize,
  type ZeroCopyPoolInboundMessage,
  type ZeroCopyPoolOutboundMessage,
  type ZeroCopyPoolWorkerLike,
} from "./zero-copy-worker-pool";

function createMockWorkerSlot(
  latencyMsBySlot: number[],
  dispatchedMessages: Array<{ slot: number; msg: ZeroCopyPoolOutboundMessage<unknown>; transferCount: number }>,
) {
  let currentNow = 0;
  const workers = new Map<number, ZeroCopyPoolWorkerLike & { emitResult: (taskId: number, result: unknown) => void }>();

  const workerFactory = (slotIndex: number): ZeroCopyPoolWorkerLike => {
    const worker: ZeroCopyPoolWorkerLike & { emitResult: (taskId: number, result: unknown) => void } = {
      onmessage: null,
      onerror: null,
      postMessage(message, transfer = []) {
        const msg = message as ZeroCopyPoolOutboundMessage<unknown>;
        dispatchedMessages.push({ slot: slotIndex, msg, transferCount: transfer.length });
        const simDelay = latencyMsBySlot[slotIndex] ?? 2;
        setTimeout(() => {
          currentNow += simDelay;
          worker.emitResult(msg.taskId, { slotIndex, payload: msg.payload });
        }, simDelay);
      },
      terminate() {
        // no-op
      },
      emitResult(taskId, result) {
        const response: ZeroCopyPoolInboundMessage<unknown> = {
          kind: "task-result",
          taskId,
          result,
        };
        worker.onmessage?.({ data: response });
      },
    };
    workers.set(slotIndex, worker);
    return worker;
  };

  return {
    workerFactory,
    nowMs: () => currentNow,
    advanceNow: (ms: number) => {
      currentNow += ms;
    },
  };
}

describe("ZeroCopyWorkerPool", () => {
  it("computes worker count from hardwareConcurrency while reserving main-thread cores", () => {
    expect(resolveOptimalWorkerPoolSize({ hardwareConcurrency: 1 })).toBe(1);
    expect(resolveOptimalWorkerPoolSize({ hardwareConcurrency: 4 })).toBe(3);
    expect(resolveOptimalWorkerPoolSize({ hardwareConcurrency: 12 })).toBe(8);
    expect(resolveOptimalWorkerPoolSize({ hardwareConcurrency: 16, maxWorkers: 6 })).toBe(6);
  });

  it("extracts unique Transferable ArrayBuffers and excludes SharedArrayBuffer", () => {
    const bufA = new ArrayBuffer(128);
    const view1 = new Uint8Array(bufA, 0, 64);
    const view2 = new Uint8Array(bufA, 64, 64);
    const bufB = new ArrayBuffer(256);
    const sab = new SharedArrayBuffer(64);

    const transferables = collectUniqueTransferableBuffers({
      view1,
      view2,
      bufB,
      sabView: new Uint8Array(sab),
    });

    expect(transferables).toHaveLength(2);
    expect(transferables).toContain(bufA);
    expect(transferables).toContain(bufB);
    expect(transferables).not.toContain(sab);
  });

  it("uses Transferable ArrayBuffer mode when not crossOriginIsolated and routes by weighted least load", async () => {
    const dispatched: Array<{ slot: number; msg: ZeroCopyPoolOutboundMessage<unknown>; transferCount: number }> = [];
    // Slot 0 is artificially slow (35ms), Slot 1 & 2 are fast (2ms)
    const mock = createMockWorkerSlot([35, 2, 2], dispatched);

    const pool = new ZeroCopyWorkerPool({
      hardwareConcurrency: 4,
      crossOriginIsolatedOverride: false,
      workerFactory: mock.workerFactory,
      nowMs: mock.nowMs,
    });

    expect(pool.workerCount).toBe(3);
    expect(pool.transportMode).toBe("transferable-array-buffer");

    // Warm up slot 0 so its EWMA latency becomes high while slots 1 & 2 stay fast
    await Promise.all([
      pool.submit({
        payload: { bytes: new Uint8Array(1024) },
        fallbackExecute: (p) => p,
      }),
      pool.submit({
        payload: { bytes: new Uint8Array(1024) },
        fallbackExecute: (p) => p,
      }),
      pool.submit({
        payload: { bytes: new Uint8Array(1024) },
        fallbackExecute: (p) => p,
      }),
    ]);

    const beforeSlot0Calls = dispatched.filter((d) => d.slot === 0).length;

    // Submit 4 new quick tasks — dynamic least-load should strongly favor fast slots 1 and 2
    await Promise.all(
      Array.from({ length: 4 }, (_, idx) =>
        pool.submit({
          payload: { id: idx, buf: new Uint8Array(512) },
          fallbackExecute: (p) => p,
        }),
      ),
    );

    const afterSlot0Calls = dispatched.filter((d) => d.slot === 0).length;
    expect(afterSlot0Calls - beforeSlot0Calls).toBeLessThanOrEqual(1);

    const telemetry = pool.getTelemetry();
    expect(telemetry.completedTasks).toBe(7);
    expect(telemetry.zeroCopyBytesTransferred).toBe(3 * 1024 + 4 * 512);
    expect(dispatched.every((item) => item.transferCount === 1)).toBe(true);
    pool.dispose();
  });

  it("uses SharedArrayBuffer ring buffer when crossOriginIsolated is enabled", async () => {
    const dispatched: Array<{ slot: number; msg: ZeroCopyPoolOutboundMessage<unknown>; transferCount: number }> = [];
    const mock = createMockWorkerSlot([1, 1], dispatched);

    const pool = new ZeroCopyWorkerPool({
      maxWorkers: 2,
      crossOriginIsolatedOverride: true,
      sabRingCapacityBytes: 8192,
      workerFactory: mock.workerFactory,
      nowMs: mock.nowMs,
    });

    expect(pool.transportMode).toBe("shared-array-buffer-ring");

    const bytes = new Uint8Array([10, 20, 30, 40, 50]);
    await pool.submit({
      payload: { width: 5 },
      binaryBytes: bytes,
      fallbackExecute: (p) => p,
    });

    expect(dispatched[0]?.msg.sabHeader?.byteLength).toBe(5);
    expect(dispatched[0]?.transferCount).toBe(0);
    expect(pool.getTelemetry().sabRingWrites).toBe(1);
    expect(pool.getTelemetry().sabRingUsedBytes).toBe(0);

    // Direct ring wrap-around read/write verification
    const ring = new SabByteRingBuffer(1024);
    const first = ring.write(new Uint8Array(800).fill(7));
    expect(first.ok).toBe(true);
    ring.release(800);
    const wrappedPayload = new Uint8Array(400).fill(42);
    const second = ring.write(wrappedPayload);
    expect(second.ok).toBe(true);
    expect(ring.read(second.offset, 400)).toEqual(wrappedPayload);
    pool.dispose();
  });

  it("enforces backpressure reject and drop-lowest modes and supports AbortSignal cancellation", async () => {
    const pool = new ZeroCopyWorkerPool({
      maxWorkers: 1,
      maxQueueDepth: 2,
      backpressureMode: "reject",
      forceMainThreadFallback: true,
    });

    const slowTask = (n: number) =>
      pool.submit({
        payload: n,
        fallbackExecute: async (val) => {
          await new Promise((resolve) => setTimeout(resolve, 15));
          return val;
        },
      });

    // Task 1 starts running immediately; Tasks 2 and 3 fill the queue (depth 2)
    const activeAndQueued = [slowTask(1), slowTask(2), slowTask(3)];

    await expect(slowTask(4)).rejects.toBeInstanceOf(WorkerPoolBackpressureError);
    expect(pool.getTelemetry().backpressureEvents).toBe(1);
    await Promise.all(activeAndQueued);

    // drop-lowest evicts queued low-priority work when a high-priority task arrives at full queue
    const dropPool = new ZeroCopyWorkerPool({
      maxWorkers: 1,
      maxQueueDepth: 1,
      backpressureMode: "drop-lowest",
      forceMainThreadFallback: true,
    });
    const d1 = dropPool.submit({
      payload: "active",
      fallbackExecute: async (v) => {
        await new Promise((resolve) => setTimeout(resolve, 15));
        return v;
      },
    });
    const dLow = dropPool.submit({
      payload: "low",
      priority: "low",
      fallbackExecute: (v) => v,
    });
    const dHigh = dropPool.submit({
      payload: "high",
      priority: "high",
      fallbackExecute: (v) => v,
    });

    await expect(dLow).rejects.toBeInstanceOf(WorkerPoolBackpressureError);
    await expect(d1).resolves.toBe("active");
    await expect(dHigh).resolves.toBe("high");
    dropPool.dispose();

    const ac = new AbortController();
    ac.abort();
    await expect(
      pool.submit({ payload: 5, signal: ac.signal, fallbackExecute: (n) => n }),
    ).rejects.toBeInstanceOf(WorkerPoolAbortedError);

    pool.dispose();
  });

  it("falls back to non-blocking chunked main-thread execution when Worker is unavailable", async () => {
    const pool = new ZeroCopyWorkerPool({
      maxWorkers: 2,
      forceMainThreadFallback: true,
    });

    expect(pool.transportMode).toBe("main-thread-chunked");

    const results = await pool.mapChunks(
      [1, 2, 3, 4, 5, 6],
      2,
      (chunk) => chunk.reduce((acc, v) => acc + v, 0),
    );

    expect(results).toEqual([3, 7, 11]);
    const telemetry = pool.getTelemetry();
    expect(telemetry.chunkedFallbackSlices).toBe(3);
    expect(telemetry.completedTasks).toBe(3);
    pool.dispose();
  });
});

describe("워커 바이너리 대여 계약", () => {
  function setup(isolated: boolean, maxWorkers = 1) {
    const sent: ZeroCopyPoolOutboundMessage<number>[] = [];
    const workers: ZeroCopyPoolWorkerLike[] = [];
    const pool = new ZeroCopyWorkerPool({
      crossOriginIsolatedOverride: isolated, hardwareConcurrency: 4, maxWorkers, sabRingCapacityBytes: 1024,
      workerFactory(slot) {
        const worker: ZeroCopyPoolWorkerLike = {
          onmessage: null, onerror: null,
          postMessage(value, transfer) { sent.push(structuredClone(value, { transfer }) as ZeroCopyPoolOutboundMessage<number>); },
          terminate() { workers.splice(slot, 1); },
        };
        workers[slot] = worker;
        return worker;
      },
    });
    function receive(index: number) {
      const msg = sent[index];
      if (!msg?.binaryBytes) throw new Error("missing-binary");
      return readWorkerBinary({ binaryBytes: msg.binaryBytes, sabHeader: msg.sabHeader });
    }
    function ack(index: number) {
      const msg = sent[index];
      if (!msg) throw new Error("missing-task");
      workers[msg.slotIndex]?.onmessage?.({ data: { kind: "task-result", taskId: msg.taskId, result: receive(index)[0] } });
    }
    return { pool, sent, receive, ack };
  }

  it("늦게 끝나는 취소 작업은 응답 전까지 다른 슬롯이 덮어쓰지 않는다", async () => {
    const { pool, receive, ack } = setup(true, 2);
    const stop = new AbortController();
    const submit = (n: number, signal?: AbortSignal) => pool.submit({
      payload: n, signal, binaryBytes: { byteLength: 900, writeInto: (out) => out.fill(n) }, fallbackExecute: () => n,
    });
    const first = submit(1, stop.signal);
    const second = submit(2);
    stop.abort();
    await expect(first).rejects.toBeInstanceOf(WorkerPoolAbortedError);
    expect(pool.getTelemetry().sabRingUsedBytes).toBe(1800);
    ack(1);
    const third = submit(3);
    expect(receive(0)[899]).toBe(1);
    expect(receive(2)[899]).toBe(3);
    expect(() => receive(1)).toThrow("stale-worker-binary");
    ack(0);
    ack(2);
    expect(await Promise.all([second, third])).toEqual([2, 3]);
    expect(pool.getTelemetry().sabRingUsedBytes).toBe(0);
    pool.dispose();
  });

  it.each([false, true])("비격리 또는 용량 초과 전송도 같은 뷰와 실제 모드를 전달한다 (격리=%s)", async (isolated) => {
    const { pool, receive, sent, ack } = setup(isolated);
    const bytes = new Uint8Array(1100).fill(33);
    const result = pool.submit({ payload: 1, binaryBytes: bytes, fallbackExecute: () => 0 });
    expect(bytes.byteLength).toBe(0);
    expect(sent[0]?.transportMode).toBe("transferable-array-buffer");
    expect(receive(0).byteLength).toBe(1100);
    ack(0);
    expect(await result).toBe(33);
    pool.dispose();
  });

  it("전송 실패와 인코더 예외 뒤에도 링을 재사용하고 별도 전송 객체를 보존한다", async () => {
    const { pool, sent, ack } = setup(true);
    await expect(pool.submit({ payload: () => 1, binaryBytes: new Uint8Array(800), fallbackExecute: () => 0 })).rejects.toThrow();
    await expect(pool.submit({ payload: 1, binaryBytes: { byteLength: 4, writeInto() { throw new Error("encode"); } },
      fallbackExecute: () => 0 })).rejects.toThrow("encode");
    const side = new ArrayBuffer(32);
    const next = pool.submit({ payload: { side }, binaryBytes: new Uint8Array(900).fill(4), fallbackExecute: () => 0 });
    expect(side.byteLength).toBe(0);
    expect(sent[0]?.binaryBytes?.buffer).toBeInstanceOf(SharedArrayBuffer);
    ack(0);
    expect(await next).toBe(4);
    pool.dispose();
  });

  it("부분 ArrayBuffer 뷰를 Transferable 경로로 넘겨도 원본 전체 버퍼는 분리하지 않는다", async () => {
    const { pool, receive, ack } = setup(false);
    const backing = new Uint8Array(64).fill(9);
    const subview = backing.subarray(16, 48).fill(77);
    const pending = pool.submit({ payload: 1, binaryBytes: subview, fallbackExecute: () => 0 });
    expect(backing.buffer.byteLength).toBe(64);
    expect(backing[0]).toBe(9);
    expect(receive(0).byteLength).toBe(32);
    expect(receive(0)[0]).toBe(77);
    ack(0);
    expect(await pending).toBe(77);
    pool.dispose();
  });
});
