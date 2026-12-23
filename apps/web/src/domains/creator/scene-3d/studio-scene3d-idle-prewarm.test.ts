import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { StudioVrmXpbdGarmentGpuDeviceLike } from "../vrm/studio-vrm-webgpu-xpbd-garment-compute";
import {
  disposeStudioWebGpuComputeDevicePool,
  getOrCreateStudioWebGpuComputeDevicePool,
  getStudioWebGpuDevicePoolStats,
  type StudioWebGpuPoolBufferLike,
} from "./core-runtime/studio-webgpu-compute-device-pool";
import {
  STUDIO_SCENE3D_IDLE_PREWARM_FALLBACK_MS,
  resetStudioScene3dIdlePrewarmState,
  scheduleStudioScene3dIdlePrewarm,
} from "./studio-scene3d-idle-prewarm";
import { prewarmStudioScene3dWebGpuPipelines } from "./studio-scene3d-webgpu-pipeline-prewarm";

interface MockPrewarmDeviceContext {
  readonly device: StudioVrmXpbdGarmentGpuDeviceLike;
  readonly createBuffer: ReturnType<typeof vi.fn>;
  readonly createShaderModule: ReturnType<typeof vi.fn>;
  readonly createComputePipeline: ReturnType<typeof vi.fn>;
  readonly createComputePipelineAsync: ReturnType<typeof vi.fn>;
  readonly loseDevice: () => void;
}

function createMockGpuDevice(options: {
  readonly alreadyLost?: boolean;
  readonly maxStorageBuffers?: number;
  readonly omitAsyncPipeline?: boolean;
  readonly failEntryPoint?: string;
} = {}): MockPrewarmDeviceContext {
  let resolveLost: ((reason: unknown) => void) | null = null;
  const lost = options.alreadyLost
    ? Promise.resolve({ reason: "destroyed" })
    : new Promise<unknown>((resolve) => { resolveLost = resolve; });
  const createBuffer = vi.fn((descriptor: { readonly size: number; readonly usage: number }): StudioWebGpuPoolBufferLike => ({
    size: descriptor.size,
    usage: descriptor.usage,
    destroy: vi.fn(),
  }));
  const createShaderModule = vi.fn((descriptor: { readonly label?: string; readonly code: string }) => ({
    label: descriptor.label,
    codeLength: descriptor.code.length,
  }));
  const createComputePipeline = vi.fn((descriptor: { readonly label: string; readonly compute: { readonly entryPoint: string } }) => {
    if (options.failEntryPoint && descriptor.compute.entryPoint === options.failEntryPoint) {
      throw new Error(`compile-failed:${descriptor.compute.entryPoint}`);
    }
    return { label: descriptor.label, getBindGroupLayout: () => ({}) };
  });
  const createComputePipelineAsync = vi.fn(async (descriptor: { readonly label: string; readonly compute: { readonly entryPoint: string } }) => {
    if (options.failEntryPoint && descriptor.compute.entryPoint === options.failEntryPoint) {
      throw new Error(`async-compile-failed:${descriptor.compute.entryPoint}`);
    }
    return { label: descriptor.label, getBindGroupLayout: () => ({}) };
  });
  const device: StudioVrmXpbdGarmentGpuDeviceLike = {
    lost,
    limits: {
      maxStorageBuffersPerShaderStage: options.maxStorageBuffers ?? 10,
      maxStorageBufferBindingSize: 128 * 1024 * 1024,
      maxBufferSize: 256 * 1024 * 1024,
      maxComputeWorkgroupSizeX: 256,
      maxComputeInvocationsPerWorkgroup: 256,
      maxComputeWorkgroupsPerDimension: 65_535,
    },
    queue: { writeBuffer: vi.fn(), submit: vi.fn() },
    createShaderModule,
    createComputePipeline,
    ...(options.omitAsyncPipeline ? {} : { createComputePipelineAsync }),
    createBuffer,
    createBindGroup: vi.fn(() => ({})),
    createCommandEncoder: vi.fn(() => ({
      beginComputePass: () => ({ setPipeline: vi.fn(), setBindGroup: vi.fn(), dispatchWorkgroups: vi.fn(), end: vi.fn() }),
      copyBufferToBuffer: vi.fn(),
      finish: () => ({}),
    })),
  };
  return {
    device,
    createBuffer,
    createShaderModule,
    createComputePipeline,
    createComputePipelineAsync,
    loseDevice: () => resolveLost?.({ reason: "destroyed" }),
  };
}

describe("studio-scene3d-idle-prewarm", () => {
  const originalRic = (globalThis as { requestIdleCallback?: unknown }).requestIdleCallback;
  const originalCic = (globalThis as { cancelIdleCallback?: unknown }).cancelIdleCallback;

  beforeEach(() => {
    vi.useFakeTimers();
    resetStudioScene3dIdlePrewarmState();
  });

  afterEach(() => {
    resetStudioScene3dIdlePrewarmState();
    if (originalRic === undefined) {
      delete (globalThis as { requestIdleCallback?: unknown }).requestIdleCallback;
    } else {
      (globalThis as { requestIdleCallback?: unknown }).requestIdleCallback = originalRic;
    }
    if (originalCic === undefined) {
      delete (globalThis as { cancelIdleCallback?: unknown }).cancelIdleCallback;
    } else {
      (globalThis as { cancelIdleCallback?: unknown }).cancelIdleCallback = originalCic;
    }
    vi.useRealTimers();
  });

  it("requestIdleCallback으로 예열하고 중복 호출 시 단 1회만 실행한다", async () => {
    const idleState: { cb: (() => void) | null } = { cb: null };
    const reqIdle = vi.fn((cb: () => void) => {
      idleState.cb = cb;
      return 7;
    });
    const cancelIdle = vi.fn();
    (globalThis as Record<string, unknown>).requestIdleCallback = reqIdle;
    (globalThis as Record<string, unknown>).cancelIdleCallback = cancelIdle;

    const preloadWasm = vi.fn(async () => null);
    const prewarmGpuPool = vi.fn(async () => null);

    const cancelA = scheduleStudioScene3dIdlePrewarm({ preloadWasm, prewarmGpuPool });
    const cancelB = scheduleStudioScene3dIdlePrewarm({ preloadWasm, prewarmGpuPool });

    expect(reqIdle).toHaveBeenCalledTimes(1);
    cancelA();
    expect(cancelIdle).not.toHaveBeenCalled();

    idleState.cb?.();
    await Promise.resolve();
    await Promise.resolve();
    expect(preloadWasm).toHaveBeenCalledTimes(1);
    expect(prewarmGpuPool).toHaveBeenCalledTimes(1);

    scheduleStudioScene3dIdlePrewarm({ preloadWasm, prewarmGpuPool });
    expect(reqIdle).toHaveBeenCalledTimes(1);
    cancelB();
    expect(cancelIdle).not.toHaveBeenCalled();
  });

  it("requestIdleCallback 미지원 시 setTimeout(200) 폴백으로 실행하고 unmount 취소를 지원한다", async () => {
    delete (globalThis as { requestIdleCallback?: unknown }).requestIdleCallback;
    delete (globalThis as { cancelIdleCallback?: unknown }).cancelIdleCallback;

    const preloadWasm = vi.fn(async () => { throw new Error("offline"); });
    const cancelFirst = scheduleStudioScene3dIdlePrewarm({ preloadWasm });
    vi.advanceTimersByTime(STUDIO_SCENE3D_IDLE_PREWARM_FALLBACK_MS - 10);
    cancelFirst();
    vi.advanceTimersByTime(50);
    expect(preloadWasm).not.toHaveBeenCalled();

    const cancelSecond = scheduleStudioScene3dIdlePrewarm({ preloadWasm });
    vi.advanceTimersByTime(STUDIO_SCENE3D_IDLE_PREWARM_FALLBACK_MS);
    await Promise.resolve();
    expect(preloadWasm).toHaveBeenCalledTimes(1);
    cancelSecond();
  });

  it("WASM 예열 후 gpuDevice 파이프라인 예열을 디바이스별 WeakSet으로 1회만 실행하고 unmount 취소를 지킨다", async () => {
    const callbacks = new Map<number, () => void>();
    let nextHandle = 1;
    const reqIdle = vi.fn((cb: () => void) => {
      const id = nextHandle++;
      callbacks.set(id, cb);
      return id;
    });
    const cancelIdle = vi.fn((id: number) => { callbacks.delete(id); });
    (globalThis as Record<string, unknown>).requestIdleCallback = reqIdle;
    (globalThis as Record<string, unknown>).cancelIdleCallback = cancelIdle;

    const preloadWasm = vi.fn(async () => null);
    const prewarmGpuPool = vi.fn(async () => null);
    const pipelineRunner = vi.fn(async () => ({ pathtraceWarm: true, vrmXpbdWarm: true }));

    // 1) 에디터 루트 마운트: gpuDevice 없이 WASM + 어댑터 프로브만 실행
    const cancelRoot = scheduleStudioScene3dIdlePrewarm({ preloadWasm, prewarmGpuPool });
    expect(reqIdle).toHaveBeenCalledTimes(1);
    callbacks.get(1)?.();
    callbacks.delete(1);
    await Promise.resolve();
    expect(preloadWasm).toHaveBeenCalledTimes(1);
    expect(prewarmGpuPool).toHaveBeenCalledTimes(1);
    expect(pipelineRunner).not.toHaveBeenCalled();

    // 2) 패널 마운트 후 유휴 실행 전 unmount 시 deviceA 파이프라인 예열 취소
    const deviceA = createMockGpuDevice().device;
    const cancelPendingA = scheduleStudioScene3dIdlePrewarm({
      preloadWasm,
      gpuDevice: deviceA,
      prewarmGpuPipelines: pipelineRunner,
    });
    expect(reqIdle).toHaveBeenCalledTimes(2);
    cancelPendingA();
    expect(cancelIdle).toHaveBeenCalledWith(2);
    expect(callbacks.size).toBe(0);
    expect(pipelineRunner).not.toHaveBeenCalled();

    // 3) 재마운트 시 deviceA 파이프라인 예열 실행 및 동일 디바이스 중복 차단
    const cancelA1 = scheduleStudioScene3dIdlePrewarm({
      preloadWasm,
      gpuDevice: deviceA,
      prewarmGpuPipelines: pipelineRunner,
    });
    const cancelA2 = scheduleStudioScene3dIdlePrewarm({
      preloadWasm,
      gpuDevice: deviceA,
      prewarmGpuPipelines: pipelineRunner,
    });
    expect(reqIdle).toHaveBeenCalledTimes(3);
    cancelA1();
    expect(cancelIdle).toHaveBeenCalledTimes(1);

    callbacks.get(3)?.();
    callbacks.delete(3);
    await Promise.resolve();
    expect(preloadWasm).toHaveBeenCalledTimes(1);
    expect(pipelineRunner).toHaveBeenCalledTimes(1);
    expect(pipelineRunner).toHaveBeenLastCalledWith(deviceA);

    // 동일 deviceA 재호출은 WeakSet 중복 제거로 스케줄링하지 않는다.
    scheduleStudioScene3dIdlePrewarm({
      preloadWasm,
      gpuDevice: deviceA,
      prewarmGpuPipelines: pipelineRunner,
    });
    expect(reqIdle).toHaveBeenCalledTimes(3);

    // 4) 다른 deviceB는 별도로 1회 파이프라인 예열을 수행한다.
    const deviceB = createMockGpuDevice().device;
    const cancelB = scheduleStudioScene3dIdlePrewarm({
      preloadWasm,
      gpuDevice: deviceB,
      prewarmGpuPipelines: pipelineRunner,
    });
    expect(reqIdle).toHaveBeenCalledTimes(4);
    callbacks.get(4)?.();
    callbacks.delete(4);
    await Promise.resolve();
    expect(pipelineRunner).toHaveBeenCalledTimes(2);
    expect(pipelineRunner).toHaveBeenLastCalledWith(deviceB);

    cancelRoot();
    cancelA2();
    cancelB();
  });

  it("손실(device.lost)된 WebGPU 디바이스는 파이프라인 유휴 예열을 건너뛴다", async () => {
    delete (globalThis as { requestIdleCallback?: unknown }).requestIdleCallback;
    delete (globalThis as { cancelIdleCallback?: unknown }).cancelIdleCallback;

    const preloadWasm = vi.fn(async () => null);
    const pipelineRunner = vi.fn(async () => null);

    // 풀에서 이미 lost로 표기된 디바이스
    const pooledLost = createMockGpuDevice();
    getOrCreateStudioWebGpuComputeDevicePool(pooledLost.device);
    pooledLost.loseDevice();
    await Promise.resolve();
    await Promise.resolve();

    // 풀을 거치지 않고 lost 프로미스가 이미 완료된 독립 디바이스
    const standaloneLost = createMockGpuDevice({ alreadyLost: true });

    const cancel1 = scheduleStudioScene3dIdlePrewarm({
      preloadWasm,
      gpuDevice: pooledLost.device,
      prewarmGpuPipelines: pipelineRunner,
    });
    const cancel2 = scheduleStudioScene3dIdlePrewarm({
      preloadWasm,
      gpuDevice: standaloneLost.device,
      prewarmGpuPipelines: pipelineRunner,
    });
    await Promise.resolve();
    vi.advanceTimersByTime(STUDIO_SCENE3D_IDLE_PREWARM_FALLBACK_MS);
    await Promise.resolve();
    await Promise.resolve();

    expect(preloadWasm).toHaveBeenCalledTimes(1);
    expect(pipelineRunner).not.toHaveBeenCalled();
    cancel1();
    cancel2();
  });
});

describe("prewarmStudioScene3dWebGpuPipelines", () => {
  it("스토리지 버퍼 할당 0건으로 VRM XPBD 2패스와 패스트레이서 파이프라인을 비동기 사전 컴파일하고 풀 캐시를 예열한다", async () => {
    const ctx = createMockGpuDevice({ maxStorageBuffers: 10 });
    try {
      const first = await prewarmStudioScene3dWebGpuPipelines(ctx.device);
      expect(first).toEqual({ pathtraceWarm: true, vrmXpbdWarm: true, autoFallbackOccurred: false });
      expect(ctx.createBuffer).not.toHaveBeenCalled();
      expect(ctx.createShaderModule).toHaveBeenCalledTimes(2);
      expect(ctx.createComputePipelineAsync).toHaveBeenCalledTimes(3);

      const statsAfterFirst = getStudioWebGpuDevicePoolStats(ctx.device);
      expect(statsAfterFirst).toMatchObject({
        shaderModuleMisses: 2,
        shaderModuleHits: 1,
        pipelineMisses: 3,
        pipelineHits: 0,
        bufferMisses: 0,
        activeBuffers: 0,
        idleBuffers: 0,
      });

      const second = await prewarmStudioScene3dWebGpuPipelines(ctx.device);
      expect(second).toEqual({ pathtraceWarm: true, vrmXpbdWarm: true, autoFallbackOccurred: false });
      expect(ctx.createComputePipelineAsync).toHaveBeenCalledTimes(3);
      expect(getStudioWebGpuDevicePoolStats(ctx.device)?.pipelineHits).toBe(3);
    } finally {
      disposeStudioWebGpuComputeDevicePool(ctx.device);
    }
  });

  it("풀 미사용·동기 폴백·손실 장치·단독 컴파일 오류를 ADR-0018 원칙으로 안전하게 격리한다", async () => {
    expect(await prewarmStudioScene3dWebGpuPipelines(null)).toEqual({
      pathtraceWarm: false,
      vrmXpbdWarm: false,
      autoFallbackOccurred: false,
    });

    const lostCtx = createMockGpuDevice({ alreadyLost: true });
    expect(await prewarmStudioScene3dWebGpuPipelines(lostCtx.device)).toEqual({
      pathtraceWarm: false,
      vrmXpbdWarm: false,
      autoFallbackOccurred: false,
    });
    expect(lostCtx.createShaderModule).not.toHaveBeenCalled();

    const syncOnlyCtx = createMockGpuDevice({ omitAsyncPipeline: true, maxStorageBuffers: 10 });
    const directRes = await prewarmStudioScene3dWebGpuPipelines(syncOnlyCtx.device, { useDevicePool: false });
    expect(directRes).toEqual({ pathtraceWarm: true, vrmXpbdWarm: true, autoFallbackOccurred: false });
    expect(syncOnlyCtx.createBuffer).not.toHaveBeenCalled();
    expect(syncOnlyCtx.createComputePipeline).toHaveBeenCalledTimes(3);

    const partialFailCtx = createMockGpuDevice({ failEntryPoint: "pt_main", maxStorageBuffers: 10 });
    try {
      const partialRes = await prewarmStudioScene3dWebGpuPipelines(partialFailCtx.device);
      expect(partialRes).toEqual({ pathtraceWarm: false, vrmXpbdWarm: true, autoFallbackOccurred: false });
      expect(partialFailCtx.createBuffer).not.toHaveBeenCalled();
    } finally {
      disposeStudioWebGpuComputeDevicePool(partialFailCtx.device);
    }
  });
});
