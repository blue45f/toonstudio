import { describe, expect, it, vi } from "vitest";

import {
  STUDIO_WEBGPU_BUFFER_USAGE,
  acquirePooledBuffer,
  disposeStudioWebGpuComputeDevicePool,
} from "./studio-webgpu-compute-device-pool";
import {
  computeStudioWebGpuSoakLatencyStats,
  createDefaultStudioWebGpuSoakSteps,
  createPathtraceSoakStep,
  runStudioWebGpuComputeSoakHarness,
  type StudioWebGpuSoakBufferLike,
  type StudioWebGpuSoakDeviceLike,
} from "./studio-webgpu-soak-and-loss-harness";

interface MockSoakBufferRecord {
  readonly label?: string;
  readonly size: number;
  readonly usage: number;
  readonly data: Uint8Array;
  destroyed: boolean;
}

interface MockSoakGpuDeviceHarness {
  readonly device: StudioWebGpuSoakDeviceLike;
  readonly buffers: MockSoakBufferRecord[];
  readonly getCreateBufferCount: () => number;
  readonly getPipelineCompileCount: () => number;
  readonly getSubmitCount: () => number;
  readonly liveBufferCount: () => number;
  readonly allBuffersDestroyed: () => boolean;
  readonly triggerLostResolve: (reason?: unknown) => void;
  readonly triggerLostReject: (error: Error) => void;
}

function createMockSoakGpuDevice(): MockSoakGpuDeviceHarness {
  const buffers: MockSoakBufferRecord[] = [];
  const bufferRecords = new WeakMap<StudioWebGpuSoakBufferLike, MockSoakBufferRecord>();
  let resolveLost: ((value: unknown) => void) | null = null;
  let rejectLost: ((reason: unknown) => void) | null = null;
  let lostSettled = false;
  const lost = new Promise<unknown>((resolve, reject) => {
    resolveLost = (value) => { if (!lostSettled) { lostSettled = true; resolve(value); } };
    rejectLost = (reason) => { if (!lostSettled) { lostSettled = true; reject(reason); } };
  });

  let createBufferCount = 0;
  let pipelineCompileCount = 0;
  let submitCount = 0;

  const device: StudioWebGpuSoakDeviceLike = {
    lost,
    limits: {
      maxStorageBuffersPerShaderStage: 8,
      maxStorageBufferBindingSize: 128 * 1024 * 1024,
      maxBufferSize: 256 * 1024 * 1024,
      maxComputeWorkgroupSizeX: 256,
      maxComputeWorkgroupSizeY: 256,
      maxComputeInvocationsPerWorkgroup: 256,
      maxComputeWorkgroupsPerDimension: 65_535,
    },
    queue: {
      writeBuffer(buffer, bufferOffset, data, dataOffset = 0, size) {
        const rec = bufferRecords.get(buffer);
        if (!rec) return;
        const bytes = data instanceof ArrayBuffer
          ? new Uint8Array(data, dataOffset, size ?? data.byteLength - dataOffset)
          : ArrayBuffer.isView(data)
            ? new Uint8Array(data.buffer, data.byteOffset + dataOffset, size ?? data.byteLength - dataOffset)
            : new Uint8Array(0);
        rec.data.set(bytes.subarray(0, Math.min(bytes.byteLength, rec.size - bufferOffset)), bufferOffset);
      },
      submit() { submitCount += 1; },
      async onSubmittedWorkDone() { /* 즉시 완료되는 모의 GPU 큐 동기화 */ },
    },
    createShaderModule(descriptor) { return { label: descriptor.label }; },
    createBuffer(descriptor) {
      createBufferCount += 1;
      const rec: MockSoakBufferRecord = {
        label: descriptor.label, size: descriptor.size, usage: descriptor.usage,
        data: new Uint8Array(descriptor.size), destroyed: false,
      };
      buffers.push(rec);
      const handle: StudioWebGpuSoakBufferLike = {
        size: descriptor.size,
        usage: descriptor.usage,
        async mapAsync() { /* 모의 스테이징 맵 */ },
        getMappedRange(offset = 0, size = rec.size - offset) { return rec.data.slice(offset, offset + size).buffer; },
        unmap() { /* 모의 언맵 */ },
        destroy() { rec.destroyed = true; },
      };
      bufferRecords.set(handle, rec);
      return handle;
    },
    async createComputePipelineAsync(descriptor) {
      pipelineCompileCount += 1;
      return { label: descriptor.label, getBindGroupLayout: (index: number) => ({ label: `bgl-${index}` }) };
    },
    createBindGroup(descriptor) { return { label: descriptor.label }; },
    createCommandEncoder(descriptor) {
      return {
        beginComputePass() {
          return {
            setPipeline() {},
            setBindGroup() {},
            dispatchWorkgroups() {},
            end() {},
          };
        },
        copyBufferToBuffer(source, sourceOffset, destination, destinationOffset, size) {
          const srcRec = bufferRecords.get(source);
          const dstRec = bufferRecords.get(destination);
          if (!srcRec || !dstRec) return;
          const clamped = Math.min(size, srcRec.size - sourceOffset, dstRec.size - destinationOffset);
          if (clamped > 0) dstRec.data.set(srcRec.data.subarray(sourceOffset, sourceOffset + clamped), destinationOffset);
        },
        finish() { return { label: descriptor?.label }; },
      };
    },
    destroy() { resolveLost?.({ reason: "destroyed", message: "device.destroy()" }); },
  };

  return {
    device,
    buffers,
    getCreateBufferCount: () => createBufferCount,
    getPipelineCompileCount: () => pipelineCompileCount,
    getSubmitCount: () => submitCount,
    liveBufferCount: () => buffers.filter((b) => !b.destroyed).length,
    allBuffersDestroyed: () => buffers.length > 0 && buffers.every((b) => b.destroyed),
    triggerLostResolve: (reason = { reason: "unknown", message: "injected-loss" }) => { resolveLost?.(reason); },
    triggerLostReject: (error: Error) => { rejectLost?.(error); },
  };
}

describe("Studio WebGPU Compute Soak · VRAM 무누수 · device.lost 자동 복구 하네스", () => {
  it("사용자 지정 스텝을 우선하고 기본 연산과 패스 트레이싱은 각각 요청할 때 불러온다", async () => {
    const loaded: string[] = [];
    vi.doMock("./studio-webgpu-default-soak-steps", (importOriginal) => {
      loaded.push("default");
      return importOriginal<typeof import("./studio-webgpu-default-soak-steps")>();
    });
    vi.doMock("./studio-webgpu-pathtrace-soak-step", (importOriginal) => {
      loaded.push("pathtrace");
      return importOriginal<typeof import("./studio-webgpu-pathtrace-soak-step")>();
    });
    try {
      const { device } = createMockSoakGpuDevice();
      const report = await runStudioWebGpuComputeSoakHarness({
        device, frameCount: 1, disposePoolOnComplete: true, includePathtraceStep: true,
        frameSteps: [{ name: "custom", run: () => undefined }],
      });
      expect(report.stepNames).toEqual(["custom"]);
      expect(loaded).toEqual([]);

      const steps = await createDefaultStudioWebGpuSoakSteps();
      expect(Object.isFrozen(steps)).toBe(true);
      expect(loaded).toEqual(["default"]);

      const pathtrace = await createPathtraceSoakStep({ width: 8, height: 4, samplesPerPixel: 3, samplesPerBatch: 1 });
      expect(pathtrace.name).toBe("pathtrace-8x4-3spp");
      expect(loaded).toEqual(["default", "pathtrace"]);
    } finally {
      vi.doUnmock("./studio-webgpu-default-soak-steps");
      vi.doUnmock("./studio-webgpu-pathtrace-soak-step");
    }
  });

  it("600프레임 연속 4대 @compute 파이프라인 Soak에서 웜 버퍼 할당 0·누수 0·VRAM 상한·백분위 단조성을 검증한다", async () => {
    const mock = createMockSoakGpuDevice();
    const maxPooledBytes = 512 * 1024;
    const report = await runStudioWebGpuComputeSoakHarness({
      device: mock.device,
      frameCount: 600,
      maxPooledBytes,
      awaitGpuWorkDone: true,
    });

    expect(report.frameCount).toBe(600);
    expect(report.completedFrames).toBe(600);
    expect(report.failedFrames).toBe(0);
    expect(report.stepNames).toEqual([
      "prefix-sum-compaction",
      "hiz-visibility-cull",
      "live-ink-gbuffer",
      "vrm-morph-dqs",
    ]);
    expect(report.warmupBufferAllocations).toBeGreaterThan(0);
    expect(report.warmBufferAllocations).toBe(0);
    expect(report.warmPipelineCompilations).toBe(0);
    expect(report.leakedActiveBuffers).toBe(0);
    expect(report.peakPooledBytes).toBeGreaterThan(0);
    expect(report.peakPooledBytes).toBeLessThanOrEqual(maxPooledBytes);
    expect(report.peakIdleBytes).toBeLessThanOrEqual(maxPooledBytes);
    expect(report.p50Ms).toBeGreaterThanOrEqual(0);
    expect(report.p50Ms).toBeLessThanOrEqual(report.p95Ms);
    expect(report.p95Ms).toBeLessThanOrEqual(report.p99Ms);
    expect(report.p99Ms).toBeLessThanOrEqual(report.maxMs);
    expect(report.totalMs).toBeGreaterThanOrEqual(report.maxMs);
    expect(report.meanMs).toBeGreaterThanOrEqual(0);
    expect(report.unhandledRejections).toBe(0);
    expect(report.recoveredCleanly).toBe(true);
    expect(report.errors).toEqual([]);

    // 모의 GPU 디바이스 기준 프레임 1 워밍업 이후 신규 버퍼 생성 0건 및 파이프라인 재컴파일 0건 교차 검증
    expect(mock.getCreateBufferCount()).toBe(report.warmupBufferAllocations);
    expect(mock.getPipelineCompileCount()).toBe(5); // prefix-sum(2) + hiz(1) + live-ink(1) + vrm(1)
    expect(mock.getSubmitCount()).toBe(600 * 4);

    disposeStudioWebGpuComputeDevicePool(mock.device);
    expect(mock.allBuffersDestroyed()).toBe(true);
  });

  it("예산 초과 시 LRU 퇴거와 유휴 바이트 상한 불변식, 백분위 통계 정확도를 검증한다", async () => {
    const exact = computeStudioWebGpuSoakLatencyStats(Array.from({ length: 100 }, (_, i) => i + 1));
    expect(exact.p50Ms).toBe(50);
    expect(exact.p95Ms).toBe(95);
    expect(exact.p99Ms).toBe(99);
    expect(exact.maxMs).toBe(100);
    expect(exact.meanMs).toBeCloseTo(50.5, 6);
    expect(exact.totalMs).toBe(5050);

    const mock = createMockSoakGpuDevice();
    const U = STUDIO_WEBGPU_BUFFER_USAGE;
    const budgetBytes = 1024;
    const report = await runStudioWebGpuComputeSoakHarness({
      device: mock.device,
      frameCount: 40,
      maxPooledBytes: budgetBytes,
      maxBuffersPerBucket: 2,
      frameSteps: [
        {
          name: "lru-budget-pressure",
          run({ device }) {
            const b1 = acquirePooledBuffer(device, U.UNIFORM | U.COPY_DST, 512, "u-512-a");
            b1.release();
            const b2 = acquirePooledBuffer(device, U.STORAGE | U.COPY_DST, 512, "s-512-b");
            b2.release();
            const b3 = acquirePooledBuffer(device, U.STORAGE | U.COPY_SRC, 512, "s-512-c");
            b3.release();
            const b4 = acquirePooledBuffer(device, U.MAP_READ | U.COPY_DST, 1024, "rb-1024");
            b4.release();
          },
        },
      ],
    });

    expect(report.completedFrames).toBe(40);
    expect(report.failedFrames).toBe(0);
    expect(report.leakedActiveBuffers).toBe(0);
    expect(report.evictedBuffers).toBeGreaterThanOrEqual(40 * 2);
    expect(report.peakIdleBytes).toBeLessThanOrEqual(budgetBytes);
    expect(report.settledIdleBytes).toBeLessThanOrEqual(budgetBytes);
    expect(mock.liveBufferCount()).toBe(report.settledIdleBuffers);
    expect(report.recoveredCleanly).toBe(true);

    disposeStudioWebGpuComputeDevicePool(mock.device);
    expect(mock.allBuffersDestroyed()).toBe(true);
  });

  it("250프레임에서 device.lost 발동 시 이전 풀 버퍼 전량 destroy() 회수 후 교체 디바이스로 251..500프레임을 무누수 완주한다", async () => {
    const primary = createMockSoakGpuDevice();
    const replacement = createMockSoakGpuDevice();

    const report = await runStudioWebGpuComputeSoakHarness({
      device: primary.device,
      frameCount: 500,
      maxPooledBytes: 512 * 1024,
      injectDeviceLossAtFrame: 250,
      triggerDeviceLoss: () => { primary.triggerLostResolve({ reason: "destroyed", message: "frame-250-gpu-reset" }); },
      createReplacementDevice: async () => replacement.device,
      verifyLostDeviceBuffersDestroyed: () => primary.allBuffersDestroyed(),
    });

    expect(report.frameCount).toBe(500);
    expect(report.completedFrames).toBe(500);
    expect(report.failedFrames).toBe(0);
    expect(report.deviceLossInjectedAtFrame).toBe(250);
    expect(report.deviceLostDisposalCount).toBeGreaterThanOrEqual(1);
    expect(report.lostDevicePoolCleared).toBe(true);
    expect(report.lostDeviceRejectedReuse).toBe(true);
    expect(report.postRecoveryFrames).toBe(250);
    expect(report.recoveredCleanly).toBe(true);
    expect(report.leakedActiveBuffers).toBe(0);
    expect(report.warmBufferAllocations).toBe(0);
    expect(report.warmPipelineCompilations).toBe(0);
    expect(report.unhandledRejections).toBe(0);
    expect(report.errors).toEqual([]);

    // 이전 디바이스 버퍼는 100% destroy() 회수, 교체 디바이스 풀은 독립 활성 상태
    expect(primary.buffers.length).toBeGreaterThan(0);
    expect(primary.allBuffersDestroyed()).toBe(true);
    expect(primary.liveBufferCount()).toBe(0);
    expect(replacement.buffers.length).toBeGreaterThan(0);
    expect(replacement.liveBufferCount()).toBeGreaterThan(0);

    disposeStudioWebGpuComputeDevicePool(replacement.device);
    expect(replacement.allBuffersDestroyed()).toBe(true);
  });

  it("device.lost Promise reject와 readback 스테이징 경로에서도 미처리 rejection 0건으로 안전 복구한다", async () => {
    const primary = createMockSoakGpuDevice();
    const replacement = createMockSoakGpuDevice();

    const report = await runStudioWebGpuComputeSoakHarness({
      device: primary.device,
      frameCount: 30,
      readback: true,
      injectDeviceLossAtFrame: 15,
      triggerDeviceLoss: () => { primary.triggerLostReject(new Error("mock-driver-hang-rejected-lost")); },
      createReplacementDevice: async () => replacement.device,
      verifyLostDeviceBuffersDestroyed: () => primary.allBuffersDestroyed(),
      disposePoolOnComplete: true,
    });

    expect(report.completedFrames).toBe(30);
    expect(report.postRecoveryFrames).toBe(15);
    expect(report.recoveredCleanly).toBe(true);
    expect(report.leakedActiveBuffers).toBe(0);
    expect(report.warmBufferAllocations).toBe(0);
    expect(report.unhandledRejections).toBe(0);
    expect(primary.allBuffersDestroyed()).toBe(true);
    expect(replacement.allBuffersDestroyed()).toBe(true);
  });

  it("패스트레이서(16×16@2spp)와 VRM XPBD 의상 베이크 확장 멀티커널 Soak 및 device.lost 복구를 검증한다", async () => {
    const primary = createMockSoakGpuDevice();
    const replacement = createMockSoakGpuDevice();

    const report = await runStudioWebGpuComputeSoakHarness({
      device: primary.device,
      frameCount: 20,
      readback: true,
      includePathtraceStep: true,
      includeVrmXpbdGarmentStep: true,
      maxPooledBytes: 1024 * 1024,
      injectDeviceLossAtFrame: 10,
      triggerDeviceLoss: () => { primary.triggerLostResolve({ reason: "destroyed", message: "multi-kernel-loss" }); },
      createReplacementDevice: async () => replacement.device,
      verifyLostDeviceBuffersDestroyed: () => primary.allBuffersDestroyed(),
      disposePoolOnComplete: true,
    });

    expect(report.stepNames).toEqual([
      "prefix-sum-compaction",
      "hiz-visibility-cull",
      "live-ink-gbuffer",
      "vrm-morph-dqs",
      "pathtrace-16x16-2spp",
      "vrm-xpbd-garment",
    ]);
    expect(report.completedFrames).toBe(20);
    expect(report.failedFrames).toBe(0);
    expect(report.postRecoveryFrames).toBe(10);
    expect(report.warmBufferAllocations).toBe(0);
    expect(report.warmPipelineCompilations).toBe(0);
    expect(report.leakedActiveBuffers).toBe(0);
    expect(report.recoveredCleanly).toBe(true);
    expect(report.unhandledRejections).toBe(0);
    expect(primary.allBuffersDestroyed()).toBe(true);
    expect(replacement.allBuffersDestroyed()).toBe(true);
  });
});
