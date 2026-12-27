import { describe, expect, it, vi } from "vitest";

import {
  DEFAULT_GPU_NEXT_WARMUP_TASKS,
  GPU_NEXT_BUFFER_USAGE,
  GpuBufferPool,
  GpuPipelineWarmupQueue,
  computePowerOfTwoBucket,
  type GpuNextBufferDeviceLike,
  type GpuNextBufferLike,
  type GpuNextComputePipelineLike,
  type GpuNextPipelineDeviceLike,
  type GpuWarmupIdleDeadline,
  type GpuWarmupIdleScheduler,
} from "./gpu-buffer-pool-and-warmup";

interface FakeGpuBuffer extends GpuNextBufferLike {
  readonly id: number;
  destroyed: boolean;
}

function createFakeBufferDevice(): {
  readonly device: GpuNextBufferDeviceLike;
  readonly created: FakeGpuBuffer[];
} {
  const created: FakeGpuBuffer[] = [];
  let nextId = 1;
  const device: GpuNextBufferDeviceLike = {
    createBuffer(descriptor) {
      const buf: FakeGpuBuffer = {
        id: nextId++,
        size: descriptor.size,
        usage: descriptor.usage,
        label: descriptor.label,
        destroyed: false,
        destroy() {
          buf.destroyed = true;
        },
      };
      created.push(buf);
      return buf;
    },
  };
  return { device, created };
}

function createManualIdleScheduler() {
  let nextHandle = 1;
  const queue = new Map<number, (deadline: GpuWarmupIdleDeadline) => void>();
  const cancelled: number[] = [];

  const scheduler: GpuWarmupIdleScheduler = {
    requestIdle(callback) {
      const handle = nextHandle++;
      queue.set(handle, callback);
      return handle;
    },
    cancelIdle(handle) {
      cancelled.push(handle);
      queue.delete(handle);
    },
  };

  const runNext = async (remainingMs: number, didTimeout = false): Promise<boolean> => {
    const first = queue.entries().next();
    if (first.done) return false;
    const [handle, cb] = first.value;
    queue.delete(handle);
    cb({
      didTimeout,
      timeRemaining: () => remainingMs,
    });
    // 비동기 createComputePipelineAsync 후속 마이크로태스크 해소.
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    return true;
  };

  return { scheduler, queue, cancelled, runNext };
}

describe("computePowerOfTwoBucket", () => {
  it("최소 4바이트 정렬과 2의 거듭제곱 버킷 올림을 보장한다", () => {
    expect(computePowerOfTwoBucket(1, 256)).toBe(256);
    expect(computePowerOfTwoBucket(256, 256)).toBe(256);
    expect(computePowerOfTwoBucket(257, 256)).toBe(512);
    expect(computePowerOfTwoBucket(1000, 256)).toBe(1024);
    expect(computePowerOfTwoBucket(16, 4)).toBe(16);
    expect(computePowerOfTwoBucket(17, 4)).toBe(32);
    expect(computePowerOfTwoBucket(Number.NaN, 256)).toBe(256);
    expect(computePowerOfTwoBucket(4, 4)).toBe(4);
    expect(computePowerOfTwoBucket(-50, 4)).toBe(4);
    expect(computePowerOfTwoBucket(1 << 29, 256)).toBe(1 << 29);
    expect(computePowerOfTwoBucket((1 << 29) + 1, 256)).toBe(1 << 30);
  });
});

describe("GpuBufferPool", () => {
  it("반복 대여·반납 시 2의 거듭제곱 버킷 재사용률(hitRate)을 높이고 usage 플래그를 격리한다", () => {
    const { device, created } = createFakeBufferDevice();
    const pool = new GpuBufferPool<FakeGpuBuffer>({ minGpuBucketBytes: 256 });

    const usageStorage = GPU_NEXT_BUFFER_USAGE.STORAGE | GPU_NEXT_BUFFER_USAGE.COPY_DST;
    const usageUniform = GPU_NEXT_BUFFER_USAGE.UNIFORM | GPU_NEXT_BUFFER_USAGE.COPY_DST;

    // 첫 1회만 생성하고 이후 19회 반복 대여는 모두 100% 캐시 히트.
    for (let i = 0; i < 20; i += 1) {
      const h = pool.acquireGpuBuffer(device, 300 + (i % 100), usageStorage);
      expect(h.bucketBytes).toBe(512);
      expect(h.reused).toBe(i > 0);
      h.release();
    }

    // 동일 크기라도 usage 플래그가 다르면 별도 버킷으로 생성한다.
    const u = pool.acquireGpuBuffer(device, 300, usageUniform);
    expect(u.reused).toBe(false);
    u.release();

    expect(created).toHaveLength(2);
    const metrics = pool.getMetrics();
    expect(metrics.gpuAcquires).toBe(21);
    expect(metrics.gpuHits).toBe(19);
    expect(metrics.gpuHitRate).toBeGreaterThan(0.9);
    expect(metrics.gpuActiveCount).toBe(0);
    expect(metrics.gpuIdleCount).toBe(2);

    pool.dispose();
    expect(pool.getMetrics().leakedGpuBuffers).toBe(0);
    expect(created.every((b) => b.destroyed)).toBe(true);
  });

  it("메모리 상한 초과 시 전역 LRU 순서로 유휴 버퍼를 회수하고 즉시 destroy한다", () => {
    let clock = 1000;
    const { device } = createFakeBufferDevice();
    const pool = new GpuBufferPool<FakeGpuBuffer>({
      maxPooledGpuBytes: 1024,
      minGpuBucketBytes: 256,
      now: () => clock,
    });
    const usage = GPU_NEXT_BUFFER_USAGE.STORAGE;

    const a = pool.acquireGpuBuffer(device, 512, usage, "a");
    const b = pool.acquireGpuBuffer(device, 512, usage, "b");
    const c = pool.acquireGpuBuffer(device, 512, usage, "c");

    clock = 1010;
    a.release(); // 가장 오래된 유휴 버퍼(LRU 1순위)
    clock = 1020;
    b.release(); // 총 1024B == 상한
    expect(a.buffer.destroyed).toBe(false);
    expect(b.buffer.destroyed).toBe(false);

    clock = 1030;
    c.release(); // 총 1536B > 1024B → 가장 오래된 a가 즉시 destroy되어야 한다.
    expect(a.buffer.destroyed).toBe(true);
    expect(b.buffer.destroyed).toBe(false);
    expect(c.buffer.destroyed).toBe(false);
    expect(pool.getMetrics().gpuIdleBytes).toBe(1024);
    expect(pool.getMetrics().gpuEvictions).toBe(1);

    // 이중 반납은 카운트나 상태를 오염시키지 않는다.
    expect(pool.releaseGpuBuffer(c.buffer)).toBe(false);

    // 상한보다 큰 버퍼는 반납 시 보관하지 않고 즉시 destroy한다.
    const huge = pool.acquireGpuBuffer(device, 2048, usage, "huge");
    huge.release();
    expect(huge.buffer.destroyed).toBe(true);

    // 유휴 시간 경과 회수 확인.
    clock = 5000;
    const expired = pool.evictIdleGpuBuffersOlderThan(2000, clock);
    expect(expired).toBe(2);
    expect(pool.getMetrics().gpuIdleBytes).toBe(0);

    pool.dispose();
    expect(pool.getMetrics().leakedGpuBuffers).toBe(0);
  });

  it("Float32Array 풀 재사용, zeroFill, LRU 정리 및 dispose 누수 0을 검증한다", () => {
    const { device } = createFakeBufferDevice();
    const pool = new GpuBufferPool<FakeGpuBuffer>({
      maxPooledFloat32Bytes: 1024, // 256 floats
      minFloat32BucketLength: 64,
    });

    const f1 = pool.acquireFloat32Array(100);
    expect(f1.bucketLength).toBe(128);
    expect(f1.reused).toBe(false);
    f1.array[0] = 42.5;
    f1.release();

    const f2 = pool.acquireFloat32Array(100, true);
    expect(f2.reused).toBe(true);
    expect(f2.array).toBe(f1.array);
    expect(f2.array[0]).toBe(0);
    f2.release();

    // 활성 대여 중인 GPU 버퍼가 남아 있어도 dispose 시 전부 destroy되어 누수 0.
    const activeLeakCheck = pool.acquireGpuBuffer(device, 512, GPU_NEXT_BUFFER_USAGE.UNIFORM);
    pool.dispose();
    expect(activeLeakCheck.buffer.destroyed).toBe(true);
    expect(pool.getMetrics().leakedGpuBuffers).toBe(0);
    expect(() => pool.acquireFloat32Array(64)).toThrow();
  });
});

describe("GpuPipelineWarmupQueue", () => {
  it("유휴 시간 슬라이스마다 우선순위 순으로 1개씩 비동기 컴파일하고 셰이더 모듈을 중복 생성하지 않는다", async () => {
    const compileOrder: string[] = [];
    const shaderCreateSpy = vi.fn(({ label }: { readonly code: string; readonly label?: string }) => ({
      label,
    }));
    const pipelineCreateSpy = vi.fn(
      async (descriptor: {
        readonly compute: { readonly entryPoint: string };
        readonly label?: string;
      }): Promise<GpuNextComputePipelineLike> => {
        compileOrder.push(descriptor.compute.entryPoint);
        return { label: descriptor.label };
      },
    );

    const fakeDevice: GpuNextPipelineDeviceLike = {
      createShaderModule: shaderCreateSpy,
      createComputePipelineAsync: pipelineCreateSpy,
    };

    const manual = createManualIdleScheduler();
    let clock = 0;
    const queue = new GpuPipelineWarmupQueue(fakeDevice, DEFAULT_GPU_NEXT_WARMUP_TASKS, {
      scheduler: manual.scheduler,
      minIdleBudgetMs: 4,
      now: () => {
        clock += 2;
        return clock;
      },
    });

    queue.start();

    // 유휴 예산이 1ms(< 4ms)로 부족하면 컴파일하지 않고 다음 슬라이스로 양보한다.
    await manual.runNext(1, false);
    expect(compileOrder).toHaveLength(0);

    // 충분한 유휴 슬라이스(10ms)를 6번 주면 6개 파이프라인이 우선순위 순으로 1개씩 순차 완료된다.
    for (let i = 0; i < DEFAULT_GPU_NEXT_WARMUP_TASKS.length; i += 1) {
      await manual.runNext(10, false);
      expect(compileOrder).toHaveLength(i + 1);
    }

    // 우선순위 0(HDR 2종) → 1(스크린톤) → 2(JFA 3종) 순.
    expect(compileOrder.slice(0, 2)).toEqual([
      "hdr_linear_blend_main",
      "hdr_tonemap_dither_srgb8_main",
    ]);
    expect(compileOrder[2]).toBe("screentone_and_outline_main");

    // 6개 엔트리포인트지만 고유 WGSL 소스는 3개이므로 createShaderModule은 정확히 3회만 호출된다.
    expect(shaderCreateSpy).toHaveBeenCalledTimes(3);

    const metrics = queue.getMetrics();
    expect(metrics.allReady).toBe(true);
    expect(metrics.readyCount).toBe(6);
    expect(metrics.failedCount).toBe(0);
    expect(metrics.running).toBe(false);
    expect(queue.getReadyPipeline("hdr-linear-blend")).not.toBeNull();
  });

  it("첫 붓터치 시 on-demand 요청(getOrCreatePipeline)이 진행 중 컴파일을 중복 없이 공유하고 CPU 폴백을 정직하게 보고한다", async () => {
    const resolvers: Array<(p: GpuNextComputePipelineLike) => void> = [];
    const pipelineCreateSpy = vi.fn(
      () =>
        new Promise<GpuNextComputePipelineLike>((resolve) => {
          resolvers.push(resolve);
        }),
    );

    const fakeDevice: GpuNextPipelineDeviceLike = {
      createShaderModule: () => ({ label: "mod" }),
      createComputePipelineAsync: pipelineCreateSpy,
    };

    const manual = createManualIdleScheduler();
    const queue = new GpuPipelineWarmupQueue(fakeDevice, DEFAULT_GPU_NEXT_WARMUP_TASKS.slice(0, 2), {
      scheduler: manual.scheduler,
    });

    const p1 = queue.getOrCreatePipeline("hdr-linear-blend");
    const p2 = queue.getOrCreatePipeline("hdr-linear-blend");
    expect(pipelineCreateSpy).toHaveBeenCalledTimes(1);

    resolvers[0]?.({ label: "hdr-pipeline" });
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toBe(r2);
    expect(r1?.label).toBe("hdr-pipeline");

    queue.start();
    queue.cancel();
    expect(manual.cancelled.length).toBeGreaterThanOrEqual(1);
    queue.dispose();

    // device === null 환경은 가짜 파이프라인을 만들지 않고 cpu-fallback 상태로 보고한다.
    const cpuQueue = new GpuPipelineWarmupQueue(null, DEFAULT_GPU_NEXT_WARMUP_TASKS);
    expect(cpuQueue.getMetrics().backend).toBe("cpu-fallback");
    expect(cpuQueue.getMetrics().cpuFallbackCount).toBe(DEFAULT_GPU_NEXT_WARMUP_TASKS.length);
    expect(await cpuQueue.getOrCreatePipeline("hdr-linear-blend")).toBeNull();
  });

  it("GpuBufferPool 침입형 LRU·swap-remove·device-loss 예외·Float32 다중 버킷 정리가 누수 없이 동작한다", () => {
    const { device } = createFakeBufferDevice();
    const throwingDevice: GpuNextBufferDeviceLike = {
      createBuffer(descriptor) {
        return {
          size: descriptor.size,
          usage: descriptor.usage,
          label: descriptor.label,
          destroy() {
            throw new Error("device-lost");
          },
        };
      },
    };
    const pool = new GpuBufferPool<FakeGpuBuffer>({
      maxPooledGpuBytes: 1024,
      maxPooledFloat32Bytes: 1024,
      maxBuffersPerBucket: 2,
      minGpuBucketBytes: 256,
      minFloat32BucketLength: 64,
    });
    const storage = GPU_NEXT_BUFFER_USAGE.STORAGE;
    const uniform = GPU_NEXT_BUFFER_USAGE.UNIFORM;

    // 동일 버킷(256B)에 3개를 동시에 대여해 모두 반납 -> maxBuffersPerBucket(2) 초과분(s3)은 즉시 destroy된다.
    const s1 = pool.acquireGpuBuffer(device, 256, storage, "s1");
    const s2 = pool.acquireGpuBuffer(device, 256, storage, "s2");
    const s3 = pool.acquireGpuBuffer(device, 256, storage, "s3");
    const u1 = pool.acquireGpuBuffer(device, 512, uniform, "u1");
    const u2 = pool.acquireGpuBuffer(device, 512, uniform, "u2");
    s1.release();
    s2.release();
    s3.release();
    expect(s3.buffer.destroyed).toBe(true);
    u1.release();
    // u2(512B) 반납 시 총 1536B > 1024B -> s1, s2(각 256B)가 전역 LRU 순으로 회수된다.
    u2.release();
    expect(s1.buffer.destroyed).toBe(true);
    expect(s2.buffer.destroyed).toBe(true);
    expect(pool.getMetrics().gpuIdleBytes).toBe(1024);

    // 남은 u1, u2는 swap-remove 이후에도 정상 재사용된다.
    const r1 = pool.acquireGpuBuffer(device, 512, uniform);
    const r2 = pool.acquireGpuBuffer(device, 512, uniform);
    expect(r1.reused).toBe(true);
    expect(r2.reused).toBe(true);
    r1.release();
    r2.release();

    // device-lost destroy 예외가 나도 상한 초과 버퍼(lost)는 destroyed로 집계되고 기존 유휴 2개(u1/u2)만 남는다.
    const destroyedBeforeLost = pool.getMetrics().gpuDestroyed;
    const lost = pool.acquireGpuBuffer(throwingDevice, 2048, storage);
    lost.release();
    expect(pool.getMetrics().gpuDestroyed).toBe(destroyedBeforeLost + 1);
    expect(pool.getMetrics().gpuIdleCount).toBe(2);
    expect(pool.getMetrics().gpuActiveCount).toBe(0);

    // Float32 다중 버킷 LRU 정리 검증.
    const f1 = pool.acquireFloat32Array(64); // 256B
    const f2 = pool.acquireFloat32Array(128); // 512B
    const f3 = pool.acquireFloat32Array(128); // 512B
    f1.release();
    f2.release();
    f3.release(); // 총 1280B > 1024B -> f1이 LRU로 퇴거되어야 함.
    expect(pool.getMetrics().float32IdleBytes).toBe(1024);
    expect(pool.getMetrics().float32Evictions).toBe(1);
    const f4 = pool.acquireFloat32Array(64);
    expect(f4.reused).toBe(false);
    f4.release();

    pool.dispose();
    expect(pool.getMetrics().leakedGpuBuffers).toBe(0);
  });

  it("GpuPipelineWarmupQueue는 head-index 압축·동적 우선순위 삽입·백프레셔·셰이더 캐시 메모리 상한을 강제한다", async () => {
    const compileOrder: string[] = [];
    const fakeDevice: GpuNextPipelineDeviceLike = {
      createShaderModule: ({ label }) => ({ label }),
      createComputePipelineAsync: async ({ compute, label }) => {
        compileOrder.push(compute.entryPoint);
        return { label };
      },
    };
    const manual = createManualIdleScheduler();
    const queue = new GpuPipelineWarmupQueue(fakeDevice, [], {
      scheduler: manual.scheduler,
      minIdleBudgetMs: 1,
      maxPendingTasks: 40,
      maxRetainedRecords: 42,
      maxShaderModules: 2,
      maxShaderCacheBytes: 1200,
    });

    // 역순 우선순위와 동일 우선순위를 섞어 등록 -> 안정 우선순위 정렬 검증.
    expect(queue.enqueue({ id: "low-a", label: "low-a", priority: 5, wgslCode: "/*wgsl-a*/", entryPoint: "low_a" })).toBe(true);
    expect(queue.enqueue({ id: "high-a", label: "high-a", priority: 0, wgslCode: "/*wgsl-b*/", entryPoint: "high_a" })).toBe(true);
    expect(queue.enqueue({ id: "high-b", label: "high-b", priority: 0, wgslCode: "/*wgsl-c*/", entryPoint: "high_b" })).toBe(true);
    for (let i = 0; i < 37; i += 1) {
      expect(
        queue.enqueue({ id: `fill-${i}`, label: `fill-${i}`, priority: 3, wgslCode: `/*wgsl-${i}*/`, entryPoint: `fill_${i}` }),
      ).toBe(true);
    }
    // maxPendingTasks(40) 초과 시 백프레셔로 거부하고 droppedCount 증가.
    expect(queue.enqueue({ id: "overflow", label: "overflow", priority: 0, wgslCode: "/*overflow*/", entryPoint: "overflow" })).toBe(false);
    expect(queue.getMetrics().droppedCount).toBe(1);

    queue.start();
    for (let i = 0; i < 40; i += 1) {
      await manual.runNext(10, false);
    }
    expect(compileOrder.slice(0, 2)).toEqual(["high_a", "high_b"]);
    expect(compileOrder[compileOrder.length - 1]).toBe("low_a");
    expect(queue.getMetrics().cachedShaderModules).toBeLessThanOrEqual(2);
    expect(queue.getMetrics().evictedShaderModules).toBeGreaterThan(0);

    // 완료된 레코드가 상한(42)을 넘어도 pending이 아닌 가장 오래된 완료 레코드를 정리하며 수용한다.
    for (let i = 0; i < 6; i += 1) {
      expect(queue.enqueue({ id: `post-${i}`, label: `post-${i}`, priority: 1, wgslCode: "/*post*/", entryPoint: `post_${i}` })).toBe(true);
    }
    expect(queue.getMetrics().totalTasks).toBeLessThanOrEqual(42);

    queue.dispose();
    expect(queue.getMetrics().cachedShaderModules).toBe(0);
    expect(queue.getMetrics().shaderCacheBytes).toBe(0);
  });
});
