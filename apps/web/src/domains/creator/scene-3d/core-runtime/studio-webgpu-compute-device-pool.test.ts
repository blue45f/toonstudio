import { describe, expect, it, vi } from "vitest";

import {
  STUDIO_WEBGPU_BUFFER_USAGE,
  STUDIO_WEBGPU_MAP_MODE,
  STUDIO_WEBGPU_POOL_MIN_BUCKET_BYTES,
  acquireCachedComputePipeline,
  acquirePersistentOutputBuffer,
  acquirePooledBuffer,
  alignWebGpuBufferBytes,
  computePowerOfTwoBucketBytes,
  configureStudioWebGpuDevicePool,
  disposeStudioWebGpuComputeDevicePool,
  disposeStudioWebGpuDevicePool,
  getOrCreateStudioWebGpuComputeDevicePool,
  getStudioWebGpuDeviceLostDisposalCount,
  getStudioWebGpuDevicePoolStats,
  invalidatePersistentOutputSlot,
  isStudioWebGpuDeviceLost,
  readbackWebGpuBufferBytes,
  releasePooledBuffer,
  resolveStudioWebGpuBufferUsage,
  writeAlignedWebGpuBuffer,
  type StudioWebGpuBufferDeviceLike,
  type StudioWebGpuComputePipelineDeviceLike,
  type StudioWebGpuPoolBufferLike,
  type StudioWebGpuPoolPipelineLike,
} from "./studio-webgpu-compute-device-pool";

interface MockTrackedBuffer {
  readonly label: string;
  readonly size: number;
  readonly usage: number;
  readonly data: Uint8Array;
  destroyed: boolean;
  mappedCount: number;
  unmappedCount: number;
}

function createMockPoolDevice(options: {
  readonly asyncPipeline?: boolean;
  readonly failPipeline?: boolean;
  readonly maxBufferSize?: number;
  readonly failGetMappedRange?: boolean;
} = {}) {
  const buffers: MockTrackedBuffer[] = [];
  const bufferMap = new WeakMap<StudioWebGpuPoolBufferLike, MockTrackedBuffer>();
  let resolveLost: (() => void) | null = null;
  const lost = new Promise<void>((resolve) => { resolveLost = resolve; });
  const writeSizes: number[] = [];

  const createShaderModule = vi.fn((desc: { readonly label?: string; readonly code: string }) => ({ label: desc.label, code: desc.code }));
  const buildPipeline = (desc: { readonly label: string; readonly layout: "auto"; readonly compute: { readonly module: unknown; readonly entryPoint: string } }): StudioWebGpuPoolPipelineLike => {
    if (options.failPipeline) throw new Error("mock pipeline compile failed");
    return { label: desc.label, getBindGroupLayout: (idx: number) => ({ idx }) };
  };
  const createComputePipeline = vi.fn(buildPipeline);
  const createComputePipelineAsync = vi.fn(async (desc: { readonly label: string; readonly layout: "auto"; readonly compute: { readonly module: unknown; readonly entryPoint: string } }) => {
    await Promise.resolve();
    return buildPipeline(desc);
  });
  const createBuffer = vi.fn((desc: { readonly label: string; readonly size: number; readonly usage: number }): StudioWebGpuPoolBufferLike => {
    const rec: MockTrackedBuffer = {
      label: desc.label, size: desc.size, usage: desc.usage, data: new Uint8Array(desc.size),
      destroyed: false, mappedCount: 0, unmappedCount: 0,
    };
    buffers.push(rec);
    const handle: StudioWebGpuPoolBufferLike = {
      size: desc.size,
      usage: desc.usage,
      async mapAsync() { rec.mappedCount += 1; },
      getMappedRange(offset = 0, size = rec.size - offset) {
        if (options.failGetMappedRange) throw new Error("mock mapped range failure");
        return rec.data.slice(offset, offset + size).buffer;
      },
      unmap() { rec.unmappedCount += 1; },
      destroy() { rec.destroyed = true; },
    };
    bufferMap.set(handle, rec);
    return handle;
  });

  const device: StudioWebGpuComputePipelineDeviceLike & StudioWebGpuBufferDeviceLike & {
    readonly queue: { writeBuffer: (buf: StudioWebGpuPoolBufferLike, offset: number, data: ArrayBuffer | ArrayBufferView) => void };
  } = {
    lost,
    limits: options.maxBufferSize !== undefined ? { maxBufferSize: options.maxBufferSize } : undefined,
    queue: {
      writeBuffer(buf, offset, data) {
        const rec = bufferMap.get(buf);
        const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
        writeSizes.push(bytes.byteLength);
        if (rec) rec.data.set(bytes.subarray(0, Math.min(bytes.byteLength, rec.size - offset)), offset);
      },
    },
    createShaderModule,
    ...(options.asyncPipeline ? { createComputePipelineAsync } : { createComputePipeline }),
    createBuffer,
  };

  return {
    device, buffers, bufferMap, writeSizes,
    createShaderModule, createComputePipeline, createComputePipelineAsync, createBuffer,
    triggerDeviceLost: () => { resolveLost?.(); },
  };
}

describe("StudioWebGpuDeviceComputePool (영속 파이프라인 캐시 · 2의 거듭제곱 버퍼 풀 · device.lost 정리)", () => {
  it("표준 WebGPU 비트마스크, 4B 정렬, 2의 거듭제곱 버킷 크기(최소 256B)를 정확히 계산한다", () => {
    const usage = resolveStudioWebGpuBufferUsage();
    expect(usage.MAP_READ).toBe(0x0001);
    expect(usage.COPY_SRC).toBe(0x0004);
    expect(usage.COPY_DST).toBe(0x0008);
    expect(usage.UNIFORM).toBe(0x0040);
    expect(usage.STORAGE).toBe(0x0080);
    expect(usage.INDIRECT).toBe(0x0100);
    expect(usage.MAP_MODE_READ).toBe(STUDIO_WEBGPU_MAP_MODE.READ);

    expect(alignWebGpuBufferBytes(1)).toBe(4);
    expect(alignWebGpuBufferBytes(5)).toBe(8);
    expect(alignWebGpuBufferBytes(144)).toBe(144);
    expect(computePowerOfTwoBucketBytes(1)).toBe(STUDIO_WEBGPU_POOL_MIN_BUCKET_BYTES);
    expect(computePowerOfTwoBucketBytes(144)).toBe(256);
    expect(computePowerOfTwoBucketBytes(256)).toBe(256);
    expect(computePowerOfTwoBucketBytes(257)).toBe(512);
    expect(computePowerOfTwoBucketBytes(988)).toBe(1024);
  });

  it("동일 GPUDevice의 셰이더 모듈·컴퓨트 파이프라인을 영속 캐싱하고 다중 엔트리포인트 간 셰이더를 공유한다", async () => {
    const mock = createMockPoolDevice({ asyncPipeline: true });
    const wgsl = "@compute @workgroup_size(64) fn main() {} @compute @workgroup_size(64) fn pass2() {}";

    const cold = await acquireCachedComputePipeline(mock.device, "k-main", { wgsl, entryPoint: "main", shaderKey: "shared-wgsl" });
    expect(cold.warmPipelineHit).toBe(false);
    expect(cold.shaderModuleHit).toBe(false);
    expect(mock.createShaderModule).toHaveBeenCalledTimes(1);
    expect(mock.createComputePipelineAsync).toHaveBeenCalledTimes(1);

    // 동일 키 웜 재호출: createShaderModule=0, createComputePipelineAsync=0
    const warm = await acquireCachedComputePipeline(mock.device, "k-main", { wgsl, entryPoint: "main", shaderKey: "shared-wgsl" });
    expect(warm.warmPipelineHit).toBe(true);
    expect(warm.pipeline).toBe(cold.pipeline);
    expect(mock.createShaderModule).toHaveBeenCalledTimes(1);
    expect(mock.createComputePipelineAsync).toHaveBeenCalledTimes(1);

    // 동일 WGSL 모듈의 두 번째 엔트리포인트: shaderModule 재사용
    const second = await acquireCachedComputePipeline(mock.device, "k-pass2", { wgsl, entryPoint: "pass2", shaderKey: "shared-wgsl" });
    expect(second.warmPipelineHit).toBe(false);
    expect(second.shaderModuleHit).toBe(true);
    expect(second.shaderModule).toBe(cold.shaderModule);
    expect(mock.createShaderModule).toHaveBeenCalledTimes(1);
    expect(mock.createComputePipelineAsync).toHaveBeenCalledTimes(2);

    // 서로 다른 GPUDevice는 WeakMap으로 완전 격리된다
    const other = createMockPoolDevice({ asyncPipeline: false });
    const otherCold = await acquireCachedComputePipeline(other.device, "k-main", { wgsl, entryPoint: "main", shaderKey: "shared-wgsl" });
    expect(otherCold.warmPipelineHit).toBe(false);
    expect(other.createComputePipeline).toHaveBeenCalledTimes(1);

    // 실패한 파이프라인 컴파일은 캐시에 오염시키지 않는다
    const failing = createMockPoolDevice({ failPipeline: true });
    await expect(acquireCachedComputePipeline(failing.device, "k-fail", { wgsl, entryPoint: "main" })).rejects.toThrow("mock pipeline compile failed");
    expect(getStudioWebGpuDevicePoolStats(failing.device)?.pipelineHits).toBe(0);

    disposeStudioWebGpuDevicePool(mock.device);
    disposeStudioWebGpuDevicePool(other.device);
    disposeStudioWebGpuDevicePool(failing.device);
  });

  it("2의 거듭제곱 버킷 버퍼·더블버퍼링 스테이징·영속 출력 슬롯으로 웜 프레임 createBuffer=0을 달성한다", () => {
    const mock = createMockPoolDevice();
    const U = STUDIO_WEBGPU_BUFFER_USAGE;

    // 프레임 1 (콜드)
    const u1 = acquirePooledBuffer(mock.device, U.UNIFORM | U.COPY_DST, 144, "u");
    const s1 = acquirePooledBuffer(mock.device, U.STORAGE | U.COPY_DST | U.COPY_SRC, 900, "s");
    const r1 = acquirePooledBuffer(mock.device, U.MAP_READ | U.COPY_DST, 900, "rb-a");
    const out1 = acquirePersistentOutputBuffer(mock.device, "slot-indirect", U.STORAGE | U.INDIRECT | U.COPY_DST | U.COPY_SRC, 80, "ind");
    expect(u1.bucketBytes).toBe(256);
    expect(s1.bucketBytes).toBe(1024);
    expect(r1.bucketBytes).toBe(1024);
    expect(out1.bucketBytes).toBe(256);
    expect(mock.createBuffer).toHaveBeenCalledTimes(4);

    // 동시 더블버퍼링: r1이 아직 매핑 중(active)일 때 r2는 새 스테이징 버퍼를 대여
    const r2 = acquirePooledBuffer(mock.device, U.MAP_READ | U.COPY_DST, 900, "rb-b");
    expect(r2.reused).toBe(false);
    expect(r2.buffer).not.toBe(r1.buffer);
    expect(mock.createBuffer).toHaveBeenCalledTimes(5);

    releasePooledBuffer(mock.device, u1.buffer);
    s1.release();
    r1.release();
    r2.release();

    // 프레임 2 (웜): 모든 버퍼 + 더블 스테이징 + 영속 슬롯 재사용 -> createBuffer 호출 0회!
    const createdBeforeWarm = mock.createBuffer.mock.calls.length;
    const u2 = acquirePooledBuffer(mock.device, U.UNIFORM | U.COPY_DST, 200, "u");
    const s2 = acquirePooledBuffer(mock.device, U.STORAGE | U.COPY_DST | U.COPY_SRC, 1000, "s");
    const rbA = acquirePooledBuffer(mock.device, U.MAP_READ | U.COPY_DST, 1000, "rb-a");
    const rbB = acquirePooledBuffer(mock.device, U.MAP_READ | U.COPY_DST, 1000, "rb-b");
    const out2 = acquirePersistentOutputBuffer(mock.device, "slot-indirect", U.STORAGE | U.INDIRECT | U.COPY_DST | U.COPY_SRC, 80, "ind");

    expect(u2.reused).toBe(true);
    expect(s2.reused).toBe(true);
    expect(rbA.reused).toBe(true);
    expect(rbB.reused).toBe(true);
    expect(out2.reused).toBe(true);
    expect(out2.buffer).toBe(out1.buffer);
    expect(mock.createBuffer.mock.calls.length - createdBeforeWarm).toBe(0);

    u2.release();
    s2.release();
    rbA.release();
    rbB.release();

    expect(invalidatePersistentOutputSlot(mock.device, "slot-indirect", true)).toBe(true);
    expect(mock.bufferMap.get(out1.buffer)?.destroyed).toBe(true);

    disposeStudioWebGpuDevicePool(mock.device);
    expect(mock.buffers.every((b) => b.destroyed)).toBe(true);
    expect(getStudioWebGpuDevicePoolStats(mock.device)).toBeNull();
  });

  it("버킷 상한·총 유휴 VRAM 상한 LRU 퇴거, device.limits 클램핑, device.lost 자동 정리 및 안전 readback을 검증한다", async () => {
    const mock = createMockPoolDevice({ maxBufferSize: 1000 });
    configureStudioWebGpuDevicePool(mock.device, { maxBuffersPerBucket: 2, maxIdleBytes: 1024 });
    const U = STUDIO_WEBGPU_BUFFER_USAGE;

    // maxBufferSize=1000에 대해 minBytes=980은 1024 대신 1000으로 클램프된다
    const clamped = acquirePooledBuffer(mock.device, U.STORAGE | U.COPY_DST, 980, "clamped");
    expect(clamped.bucketBytes).toBe(1000);
    clamped.release();

    // 512B 3개 할당 후 반납: 버킷 상한(2개)과 총 VRAM 상한(1024B) 강제로 초과분 즉시 destroy
    const a = acquirePooledBuffer(mock.device, U.UNIFORM | U.COPY_DST, 512, "a");
    const b = acquirePooledBuffer(mock.device, U.UNIFORM | U.COPY_DST, 512, "b");
    const c = acquirePooledBuffer(mock.device, U.UNIFORM | U.COPY_DST, 512, "c");
    a.release();
    b.release();
    c.release();
    const stats = getStudioWebGpuDevicePoolStats(mock.device)!;
    expect(stats.idleBytes).toBeLessThanOrEqual(1024);
    expect(stats.bufferEvictions).toBeGreaterThanOrEqual(2);

    // 4바이트 미정렬 writeBuffer 패딩 & mapAsync/unmap 안전 보장
    const unaligned = new Uint8Array([11, 22, 33, 44, 55]);
    const written = writeAlignedWebGpuBuffer(mock.device.queue, c.buffer, unaligned);
    expect(written).toBe(8);
    expect(mock.writeSizes.at(-1)).toBe(8);

    const staging = acquirePooledBuffer(mock.device, U.MAP_READ | U.COPY_DST, 16, "rb");
    writeAlignedWebGpuBuffer(mock.device.queue, staging.buffer, new Uint8Array([1, 2, 3, 4, 5]));
    const read = await readbackWebGpuBufferBytes(staging.buffer, 5);
    expect(Array.from(read)).toEqual([1, 2, 3, 4, 5]);
    const stRec = mock.bufferMap.get(staging.buffer)!;
    expect(stRec.mappedCount).toBe(1);
    expect(stRec.unmappedCount).toBe(1);
    staging.release();

    // getMappedRange 오류 시에도 반드시 unmap() 호출
    const badMock = createMockPoolDevice({ failGetMappedRange: true });
    const badStaging = acquirePooledBuffer(badMock.device, U.MAP_READ | U.COPY_DST, 16, "bad-rb");
    await expect(readbackWebGpuBufferBytes(badStaging.buffer, 8)).rejects.toThrow("mock mapped range failure");
    expect(badMock.bufferMap.get(badStaging.buffer)?.unmappedCount).toBe(1);
    badStaging.release(true);
    disposeStudioWebGpuDevicePool(badMock.device);

    // device.lost 해결 시 풀 자동 정리 및 모든 유휴 버퍼 destroy
    mock.triggerDeviceLost();
    await Promise.resolve();
    await Promise.resolve();
    expect(getStudioWebGpuDevicePoolStats(mock.device)).toBeNull();
    expect(mock.buffers.every((buf) => buf.destroyed)).toBe(true);
  });

  it("device.lost reject·단일 부착·활성 대여 중 버퍼 회수·폐기 풀 fail-closed 및 새 디바이스 격리를 검증한다", async () => {
    const U = STUDIO_WEBGPU_BUFFER_USAGE;
    const deferred: { reject?: (reason: Error) => void } = {};
    const lostPromise = new Promise<void>((_, reject) => { deferred.reject = reject; });
    const thenSpy = vi.spyOn(lostPromise, "then");

    const base = createMockPoolDevice();
    const deviceWithRejectedLost = { ...base.device, lost: lostPromise };
    const onLost = vi.fn(() => { throw new Error("callback failure must be isolated"); });
    const disposalBefore = getStudioWebGpuDeviceLostDisposalCount();

    const poolA = getOrCreateStudioWebGpuComputeDevicePool(deviceWithRejectedLost, { onDeviceLost: onLost });
    const poolB = getOrCreateStudioWebGpuComputeDevicePool(deviceWithRejectedLost, { maxBuffersPerBucket: 4 });
    expect(poolB).toBe(poolA);
    expect(thenSpy).toHaveBeenCalledTimes(1);

    // 대여 중인(active) 버퍼 + 유휴 버퍼 + 영속 슬롯 버퍼가 모두 존재하는 상태에서 device.lost reject 발동
    const activeLease = acquirePooledBuffer(deviceWithRejectedLost, U.STORAGE | U.COPY_DST, 512, "in-flight");
    const idleLease = acquirePooledBuffer(deviceWithRejectedLost, U.UNIFORM | U.COPY_DST, 256, "idle-buf");
    idleLease.release();
    acquirePersistentOutputBuffer(deviceWithRejectedLost, "persist-slot", U.STORAGE | U.COPY_SRC, 512, "persist");
    expect(getStudioWebGpuDevicePoolStats(deviceWithRejectedLost)?.peakPooledBytes).toBeGreaterThanOrEqual(1280);

    let unhandledCount = 0;
    const onUnhandled = () => { unhandledCount += 1; };
    process.on("unhandledRejection", onUnhandled);
    try {
      deferred.reject?.(new Error("gpu-device-lost-rejected"));
      await Promise.resolve();
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }

    expect(unhandledCount).toBe(0);
    expect(onLost).toHaveBeenCalledTimes(1);
    expect(isStudioWebGpuDeviceLost(deviceWithRejectedLost)).toBe(true);
    expect(getStudioWebGpuDeviceLostDisposalCount()).toBe(disposalBefore + 1);
    expect(getStudioWebGpuDevicePoolStats(deviceWithRejectedLost)).toBeNull();
    expect(poolA.getStats().disposed).toBe(true);
    expect(poolA.getStats().activeBuffers).toBe(0);
    expect(poolA.getStats().deviceLostDisposals).toBe(1);
    expect(base.buffers.every((buf) => buf.destroyed)).toBe(true);

    // 대여 중이던 버퍼를 뒤늦게 release해도 안전하게 무시된다
    expect(() => activeLease.release()).not.toThrow();

    // 손실된 디바이스·폐기된 풀에 대한 추가 acquire 시도는 fail-closed 에러를 던진다
    expect(() => getOrCreateStudioWebGpuComputeDevicePool(deviceWithRejectedLost)).toThrow(/device\.lost/u);
    expect(() => acquirePooledBuffer(deviceWithRejectedLost, U.STORAGE, 256)).toThrow(/device\.lost/u);
    expect(() => poolA.acquireBuffer(deviceWithRejectedLost, U.STORAGE, 256)).toThrow(/해제된 WebGPU 디바이스 풀/u);

    // 교체 디바이스는 독립된 신규 풀로 정상 동작한다
    const replacement = createMockPoolDevice();
    const freshLease = acquirePooledBuffer(replacement.device, U.STORAGE | U.COPY_DST, 512, "fresh");
    expect(freshLease.reused).toBe(false);
    expect(isStudioWebGpuDeviceLost(replacement.device)).toBe(false);
    freshLease.release();
    disposeStudioWebGpuComputeDevicePool(replacement.device);
    expect(replacement.buffers.every((buf) => buf.destroyed)).toBe(true);
  });
});
