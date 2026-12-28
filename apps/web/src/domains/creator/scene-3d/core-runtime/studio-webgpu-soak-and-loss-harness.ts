/**
 * 500+ 프레임 연속 WebGPU `@compute` Soak · VRAM 무누수 · `device.lost` 자동 복구 하네스.
 *
 * - 브라우저 실물 `GPUDevice`와 Vitest 모의 `GPUDevice` 양쪽에서 동일하게 동작하는 순수 TypeScript 하네스다.
 * - 4대 `@compute` 워크로드(Prefix-Sum Compaction, Hi-Z Visibility Cull, Live Ink 6채널 G-Buffer, VRM Morph+DQS)는
 *   동적 `import()`로 지연 로드해 Studio 진입 번들 그래프(`check:studio-eager-graph`)와 아키텍처 경계를 유지한다.
 */

import {
  STUDIO_WEBGPU_POOL_DEFAULT_MAX_IDLE_BYTES, disposeStudioWebGpuComputeDevicePool,
  getOrCreateStudioWebGpuComputeDevicePool, getStudioWebGpuDeviceLostDisposalCount,
  getStudioWebGpuDevicePoolStats, isStudioWebGpuDeviceLost,
  type StudioWebGpuDevicePoolConfig, type StudioWebGpuPoolBufferLike,
  type StudioWebGpuPoolLimitsLike, type StudioWebGpuPoolPipelineLike,
} from "./studio-webgpu-compute-device-pool";

export const STUDIO_WEBGPU_SOAK_DEFAULT_FRAME_COUNT = 500 as const;

export interface StudioWebGpuSoakHandleLike { readonly label?: string; }
export interface StudioWebGpuSoakBufferLike extends StudioWebGpuPoolBufferLike { readonly size: number; readonly usage: number; }
export interface StudioWebGpuSoakPipelineLike extends StudioWebGpuPoolPipelineLike { getBindGroupLayout: (index: number) => StudioWebGpuSoakHandleLike; }
export interface StudioWebGpuSoakComputePassEncoderLike {
  setPipeline: (pipeline: StudioWebGpuSoakPipelineLike) => void;
  setBindGroup: (index: number, bindGroup: StudioWebGpuSoakHandleLike) => void;
  dispatchWorkgroups: (x: number, y?: number, z?: number) => void;
  end: () => void;
}
export interface StudioWebGpuSoakCommandEncoderLike {
  beginComputePass: (descriptor?: { readonly label?: string }) => StudioWebGpuSoakComputePassEncoderLike;
  copyBufferToBuffer: (
    source: StudioWebGpuSoakBufferLike, sourceOffset: number,
    destination: StudioWebGpuSoakBufferLike, destinationOffset: number, size: number,
  ) => void;
  finish: (descriptor?: { readonly label?: string }) => StudioWebGpuSoakHandleLike;
}
export interface StudioWebGpuSoakDeviceLike {
  readonly lost?: Promise<unknown>; readonly limits?: StudioWebGpuPoolLimitsLike;
  readonly queue: {
    writeBuffer: (buffer: StudioWebGpuSoakBufferLike, bufferOffset: number, data: ArrayBufferLike | ArrayBufferView, dataOffset?: number, size?: number) => void;
    submit: (commandBuffers: readonly StudioWebGpuSoakHandleLike[]) => void;
    onSubmittedWorkDone?: () => Promise<void>;
  };
  createShaderModule: (descriptor: { readonly label?: string; readonly code: string }) => StudioWebGpuSoakHandleLike;
  createBuffer: (descriptor: { readonly label?: string; readonly size: number; readonly usage: number }) => StudioWebGpuSoakBufferLike;
  createComputePipeline?: (descriptor: { readonly label: string; readonly layout: "auto"; readonly compute: { readonly module: StudioWebGpuSoakHandleLike; readonly entryPoint: string } }) => StudioWebGpuSoakPipelineLike;
  createComputePipelineAsync?: (descriptor: { readonly label: string; readonly layout: "auto"; readonly compute: { readonly module: StudioWebGpuSoakHandleLike; readonly entryPoint: string } }) => Promise<StudioWebGpuSoakPipelineLike>;
  createBindGroup: (descriptor: {
    readonly label?: string; readonly layout: StudioWebGpuSoakHandleLike;
    readonly entries: readonly { readonly binding: number; readonly resource: { readonly buffer: StudioWebGpuSoakBufferLike; readonly offset?: number; readonly size?: number } }[];
  }) => StudioWebGpuSoakHandleLike;
  createCommandEncoder: (descriptor?: { readonly label?: string }) => StudioWebGpuSoakCommandEncoderLike;
  destroy?: () => void;
}

export interface StudioWebGpuSoakFrameStepContext {
  readonly device: StudioWebGpuSoakDeviceLike; readonly frameIndex: number; readonly deviceGeneration: number;
}
export interface StudioWebGpuSoakFrameStep {
  readonly name: string; readonly run: (context: StudioWebGpuSoakFrameStepContext) => Promise<void> | void;
}
export interface StudioWebGpuPathtraceSoakOptions {
  readonly width?: number;
  readonly height?: number;
  readonly samplesPerPixel?: number;
  readonly samplesPerBatch?: number;
}
export interface StudioWebGpuSoakLatencyStats {
  readonly p50Ms: number; readonly p95Ms: number; readonly p99Ms: number;
  readonly meanMs: number; readonly maxMs: number; readonly totalMs: number;
}
export interface StudioWebGpuSoakOptions {
  readonly device: StudioWebGpuSoakDeviceLike;
  readonly frameCount?: number;
  readonly frameSteps?: readonly StudioWebGpuSoakFrameStep[];
  readonly includePathtraceStep?: boolean;
  readonly includeVrmXpbdGarmentStep?: boolean;
  readonly maxPooledBytes?: number;
  readonly maxBuffersPerBucket?: number;
  readonly minBucketBytes?: number;
  readonly readback?: boolean;
  readonly awaitGpuWorkDone?: boolean;
  readonly injectDeviceLossAtFrame?: number;
  readonly triggerDeviceLoss?: (device: StudioWebGpuSoakDeviceLike) => Promise<void> | void;
  readonly createReplacementDevice?: () => Promise<StudioWebGpuSoakDeviceLike> | StudioWebGpuSoakDeviceLike;
  readonly verifyLostDeviceBuffersDestroyed?: (device: StudioWebGpuSoakDeviceLike) => boolean;
  readonly disposePoolOnComplete?: boolean;
  readonly now?: () => number;
}
export interface StudioWebGpuSoakReport extends StudioWebGpuSoakLatencyStats {
  readonly frameCount: number; readonly completedFrames: number; readonly failedFrames: number;
  readonly stepNames: readonly string[];
  readonly warmupBufferAllocations: number; readonly warmBufferAllocations: number; readonly warmPipelineCompilations: number;
  readonly leakedActiveBuffers: number; readonly settledIdleBuffers: number;
  readonly settledIdleBytes: number; readonly settledPersistentBytes: number;
  readonly peakPooledBytes: number; readonly peakIdleBytes: number; readonly maxPooledBytes: number; readonly evictedBuffers: number;
  readonly deviceLossInjectedAtFrame: number | null; readonly deviceLostDisposalCount: number;
  readonly lostDevicePoolCleared: boolean; readonly lostDeviceRejectedReuse: boolean;
  readonly postRecoveryFrames: number; readonly unhandledRejections: number; readonly recoveredCleanly: boolean;
  readonly errors: readonly string[];
}

/** 프레임 소요 시간 샘플(ms)에서 단조 증가 백분위 지표(`p50 <= p95 <= p99 <= max`)를 계산한다. */
export function computeStudioWebGpuSoakLatencyStats(frameDurationsMs: readonly number[]): StudioWebGpuSoakLatencyStats {
  if (frameDurationsMs.length === 0) return Object.freeze({ p50Ms: 0, p95Ms: 0, p99Ms: 0, meanMs: 0, maxMs: 0, totalMs: 0 });
  const sanitized = frameDurationsMs.map((v) => (Number.isFinite(v) && v >= 0 ? v : 0));
  const sorted = sanitized.slice().sort((a, b) => a - b);
  const pick = (q: number): number => sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * q) - 1))] ?? 0;
  let totalMs = 0;
  for (const ms of sanitized) totalMs += ms;
  return Object.freeze({ p50Ms: pick(0.5), p95Ms: pick(0.95), p99Ms: pick(0.99), meanMs: totalMs / sanitized.length, maxMs: sorted[sorted.length - 1] ?? 0, totalMs });
}

function createUnhandledRejectionTracker(): { readonly count: () => number; readonly detach: () => void } {
  let rejected = 0;
  const onEvent = (): void => { rejected += 1; };
  const hasGlobalEvents = typeof globalThis.addEventListener === "function" && typeof globalThis.removeEventListener === "function";
  if (hasGlobalEvents) globalThis.addEventListener("unhandledrejection", onEvent);
  const proc = typeof process !== "undefined" && typeof process.on === "function" && typeof process.off === "function" ? process : null;
  if (proc) proc.on("unhandledRejection", onEvent);
  return {
    count: () => rejected,
    detach: () => { if (hasGlobalEvents) globalThis.removeEventListener("unhandledrejection", onEvent); if (proc) proc.off("unhandledRejection", onEvent); },
  };
}

/** 4대 `@compute` 파이프라인(Prefix-Sum, Hi-Z Cull, Live Ink 6ch G-Buffer, VRM Morph+DQS)을 지연 로드해 기본 Soak 스텝을 구성한다. */
export async function createDefaultStudioWebGpuSoakSteps(options: { readonly readback?: boolean } = {}): Promise<readonly StudioWebGpuSoakFrameStep[]> {
  const { buildDefaultStudioWebGpuSoakSteps } = await import("./studio-webgpu-default-soak-steps");
  return buildDefaultStudioWebGpuSoakSteps(options.readback === true);
}

/** 패스트레이서(`16×16 @ 2spp`) WebGPU `@compute` 풀 기반 Soak 검증 스텝을 생성한다. */
export async function createPathtraceSoakStep(
  options: StudioWebGpuPathtraceSoakOptions = {},
): Promise<StudioWebGpuSoakFrameStep> {
  const { buildPathtraceSoakStep } = await import("./studio-webgpu-pathtrace-soak-step");
  return buildPathtraceSoakStep(options);
}

/** VRM XPBD 의상 포즈 베이크 WebGPU `@compute` 풀 기반 Soak 검증 스텝을 생성한다. */
export async function createVrmXpbdGarmentSoakStep(
  options: { readonly readback?: boolean } = {},
): Promise<StudioWebGpuSoakFrameStep> {
  const xpbdMod = await import("../../vrm/studio-vrm-webgpu-xpbd-garment-compute");
  const cols = 8;
  const rows = 8;
  const particleCount = cols * rows;
  const restPositions = new Float32Array(particleCount * 3);
  const pairs: number[] = [];
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const idx = r * cols + c;
      restPositions.set([c * 0.05 - 0.175, 1.3 - r * 0.05, 0], idx * 3);
      if (c + 1 < cols) pairs.push(idx, idx + 1);
      if (r + 1 < rows) pairs.push(idx, idx + cols);
    }
  }
  const simulation = {
    restPositions,
    structuralPairs: new Uint32Array(pairs),
    fixedParticleIndices: Array.from({ length: cols }, (_, c) => c),
    capsules: [{
      id: "torso",
      restHead: [0, 1.2, -0.15] as const,
      restTail: [0, 0.9, -0.15] as const,
      currentHead: [0, 1.2, -0.15] as const,
      currentTail: [0, 0.9, -0.15] as const,
      radius: 0.08,
      friction: 0.35,
    }],
    substeps: 2,
    iterations: 2,
  };
  const readback = options.readback === true;
  return {
    name: "vrm-xpbd-garment",
    async run({ device }) {
      const xpbdDevice = device as unknown as Parameters<typeof xpbdMod.dispatchStudioVrmXpbdGarmentWebGpu>[0]["device"];
      const res = await xpbdMod.dispatchStudioVrmXpbdGarmentWebGpu({
        device: xpbdDevice,
        simulation,
        readback,
        useDevicePool: true,
        label: "soak-vrm-xpbd-garment",
      });
      if (res.status !== "dispatched") throw new Error(`vrm-xpbd-garment 실패: ${res.messageKo}`);
      if (res.autoFallbackOccurred) throw new Error("vrm-xpbd-garment ADR-0018 자동 폴백 위반");
    },
  };
}

/** 기본 4대 `@compute` 스텝에 선택적으로 패스트레이서·VRM XPBD 의상 베이크 스텝을 결합한다. */
export async function createExtendedStudioWebGpuSoakSteps(options: {
  readonly readback?: boolean;
  readonly includePathtrace?: boolean;
  readonly includeVrmXpbdGarment?: boolean;
} = {}): Promise<readonly StudioWebGpuSoakFrameStep[]> {
  const baseSteps = await createDefaultStudioWebGpuSoakSteps({ readback: options.readback });
  const extraSteps: StudioWebGpuSoakFrameStep[] = [];
  if (options.includePathtrace) extraSteps.push(await createPathtraceSoakStep());
  if (options.includeVrmXpbdGarment) extraSteps.push(await createVrmXpbdGarmentSoakStep({ readback: options.readback }));
  return Object.freeze([...baseSteps, ...extraSteps]);
}

function buildPoolConfig(options: StudioWebGpuSoakOptions, maxPooledBytes: number): StudioWebGpuDevicePoolConfig {
  return {
    maxIdleBytes: maxPooledBytes,
    ...(options.maxBuffersPerBucket !== undefined ? { maxBuffersPerBucket: options.maxBuffersPerBucket } : {}),
    ...(options.minBucketBytes !== undefined ? { minBucketBytes: options.minBucketBytes } : {}),
  };
}

/** 500+ 프레임 연속 WebGPU Compute Soak · VRAM 무누수 · `device.lost` 자동 복구 검증을 실행한다. */
export async function runStudioWebGpuComputeSoakHarness(options: StudioWebGpuSoakOptions): Promise<StudioWebGpuSoakReport> {
  const frameCount = Math.max(1, Math.floor(options.frameCount ?? STUDIO_WEBGPU_SOAK_DEFAULT_FRAME_COUNT));
  const maxPooledBytes = Math.max(0, Math.floor(options.maxPooledBytes ?? STUDIO_WEBGPU_POOL_DEFAULT_MAX_IDLE_BYTES));
  const poolConfig = buildPoolConfig(options, maxPooledBytes);
  const now = options.now ?? (() => performance.now());
  const injectAt = options.injectDeviceLossAtFrame !== undefined ? Math.floor(options.injectDeviceLossAtFrame) : null;
  const steps = options.frameSteps ?? (
    options.includePathtraceStep || options.includeVrmXpbdGarmentStep
      ? await createExtendedStudioWebGpuSoakSteps({
          readback: options.readback,
          includePathtrace: options.includePathtraceStep,
          includeVrmXpbdGarment: options.includeVrmXpbdGarmentStep,
        })
      : await createDefaultStudioWebGpuSoakSteps({ readback: options.readback })
  );

  const rejectionTracker = createUnhandledRejectionTracker();
  const frameDurations: number[] = []; const errors: string[] = [];
  const disposalCountStart = getStudioWebGpuDeviceLostDisposalCount();
  let activeDevice = options.device; let deviceGeneration = 1;
  let completedFrames = 0; let failedFrames = 0; let postRecoveryFrames = 0;
  let warmupCompletedForGen = false; let warmupBufferAllocations = 0;
  let genWarmupBufferMisses = 0; let genWarmupPipelineMisses = 0;
  let accumulatedWarmBufferAllocations = 0; let accumulatedWarmPipelineCompilations = 0;
  let accumulatedEvictions = 0; let peakPooledBytes = 0; let peakIdleBytes = 0;
  let deviceLossTriggered = false; let lostDevicePoolCleared = false;
  let lostDeviceRejectedReuse = false; let externalLostDestroyedOk = true;

  try {
    getOrCreateStudioWebGpuComputeDevicePool(activeDevice, poolConfig);
    for (let frameIndex = 1; frameIndex <= frameCount; frameIndex += 1) {
      const started = now();
      try {
        for (const step of steps) await step.run({ device: activeDevice, frameIndex, deviceGeneration });
        if (options.awaitGpuWorkDone && typeof activeDevice.queue.onSubmittedWorkDone === "function") await activeDevice.queue.onSubmittedWorkDone();
        completedFrames += 1;
        if (deviceGeneration > 1) postRecoveryFrames += 1;
      } catch (err) {
        failedFrames += 1;
        errors.push(`frame#${frameIndex}: ${err instanceof Error ? err.message : String(err)}`);
      }
      frameDurations.push(Math.max(0, now() - started));

      const frameStats = getStudioWebGpuDevicePoolStats(activeDevice);
      if (frameStats) {
        if (frameStats.peakPooledBytes > peakPooledBytes) peakPooledBytes = frameStats.peakPooledBytes;
        if (frameStats.peakIdleBytes > peakIdleBytes) peakIdleBytes = frameStats.peakIdleBytes;
        if (!warmupCompletedForGen) {
          warmupCompletedForGen = true;
          genWarmupBufferMisses = frameStats.bufferMisses; genWarmupPipelineMisses = frameStats.pipelineMisses;
          if (deviceGeneration === 1) warmupBufferAllocations = frameStats.bufferMisses;
        }
      }

      if (injectAt !== null && frameIndex === injectAt) {
        if (frameStats) {
          accumulatedWarmBufferAllocations += Math.max(0, frameStats.bufferMisses - genWarmupBufferMisses);
          accumulatedWarmPipelineCompilations += Math.max(0, frameStats.pipelineMisses - genWarmupPipelineMisses);
          accumulatedEvictions += frameStats.bufferEvictions;
        }
        const lostDevice = activeDevice;
        try {
          if (options.triggerDeviceLoss) await options.triggerDeviceLoss(lostDevice);
          else if (typeof lostDevice.destroy === "function") lostDevice.destroy();
          else throw new Error("device.lost 주입에 triggerDeviceLoss 또는 device.destroy()가 필요합니다.");
          if (lostDevice.lost && typeof lostDevice.lost.then === "function") await Promise.resolve(lostDevice.lost).then(() => undefined, () => undefined);
          await Promise.resolve(); await Promise.resolve();
          deviceLossTriggered = true;
          lostDevicePoolCleared = getStudioWebGpuDevicePoolStats(lostDevice) === null && isStudioWebGpuDeviceLost(lostDevice);
          try { getOrCreateStudioWebGpuComputeDevicePool(lostDevice); lostDeviceRejectedReuse = false; } catch { lostDeviceRejectedReuse = true; }
          if (options.verifyLostDeviceBuffersDestroyed) externalLostDestroyedOk = options.verifyLostDeviceBuffersDestroyed(lostDevice);
          if (frameIndex < frameCount) {
            if (!options.createReplacementDevice) throw new Error("device.lost 이후 남은 프레임 실행을 위해 createReplacementDevice가 필요합니다.");
            const replacement = await options.createReplacementDevice();
            if (replacement === lostDevice) throw new Error("createReplacementDevice는 손실된 디바이스와 다른 새 GPUDevice를 반환해야 합니다.");
            activeDevice = replacement; deviceGeneration += 1; warmupCompletedForGen = false;
            genWarmupBufferMisses = 0; genWarmupPipelineMisses = 0;
            getOrCreateStudioWebGpuComputeDevicePool(activeDevice, poolConfig);
          }
        } catch (err) {
          errors.push(`device-loss-recovery@${frameIndex}: ${err instanceof Error ? err.message : String(err)}`);
          break;
        }
      }
    }
  } finally { rejectionTracker.detach(); }

  const settledStats = getStudioWebGpuDevicePoolStats(activeDevice);
  if (settledStats) {
    accumulatedWarmBufferAllocations += Math.max(0, settledStats.bufferMisses - genWarmupBufferMisses);
    accumulatedWarmPipelineCompilations += Math.max(0, settledStats.pipelineMisses - genWarmupPipelineMisses);
    accumulatedEvictions += settledStats.bufferEvictions;
    if (settledStats.peakPooledBytes > peakPooledBytes) peakPooledBytes = settledStats.peakPooledBytes;
    if (settledStats.peakIdleBytes > peakIdleBytes) peakIdleBytes = settledStats.peakIdleBytes;
  }
  const leakedActiveBuffers = settledStats?.activeBuffers ?? 0;
  const settledIdleBuffers = settledStats?.idleBuffers ?? 0;
  const settledIdleBytes = settledStats?.idleBytes ?? 0;
  const settledPersistentBytes = settledStats?.persistentBytes ?? 0;
  if (options.disposePoolOnComplete) disposeStudioWebGpuComputeDevicePool(activeDevice);

  const latency = computeStudioWebGpuSoakLatencyStats(frameDurations);
  const deviceLostDisposalCount = getStudioWebGpuDeviceLostDisposalCount() - disposalCountStart;
  const unhandledRejections = rejectionTracker.count();
  const expectedPostRecovery = injectAt !== null ? Math.max(0, frameCount - injectAt) : 0;
  const recoveredCleanly = injectAt !== null
    ? (deviceLossTriggered && lostDevicePoolCleared && lostDeviceRejectedReuse && externalLostDestroyedOk
      && deviceLostDisposalCount >= 1 && postRecoveryFrames === expectedPostRecovery
      && failedFrames === 0 && leakedActiveBuffers === 0 && unhandledRejections === 0 && errors.length === 0)
    : (completedFrames === frameCount && failedFrames === 0 && leakedActiveBuffers === 0 && unhandledRejections === 0 && errors.length === 0);

  return Object.freeze({
    frameCount, completedFrames, failedFrames, stepNames: Object.freeze(steps.map((s) => s.name)),
    ...latency, warmupBufferAllocations, warmBufferAllocations: accumulatedWarmBufferAllocations,
    warmPipelineCompilations: accumulatedWarmPipelineCompilations, leakedActiveBuffers,
    settledIdleBuffers, settledIdleBytes, settledPersistentBytes, peakPooledBytes, peakIdleBytes,
    maxPooledBytes, evictedBuffers: accumulatedEvictions,
    deviceLossInjectedAtFrame: injectAt, deviceLostDisposalCount, lostDevicePoolCleared,
    lostDeviceRejectedReuse, postRecoveryFrames, unhandledRejections, recoveredCleanly,
    errors: Object.freeze(errors),
  });
}
