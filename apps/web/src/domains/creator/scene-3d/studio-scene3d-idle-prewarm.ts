/**
 * Lazy 3D 패널·에디터 마운트 시 유휴 시간(`requestIdleCallback` / `setTimeout(200)`)에
 * Scene3D WASM64 커널·선택적 WebGPU 어댑터 프로브 및 디바이스별 컴퓨트 파이프라인을 중복 없이 예열한다.
 * - Eager Studio 셸에는 연결하지 않고 lazy 3D 루트(`bg3d/*`)에서만 호출한다.
 */

import type { StudioVrmXpbdGarmentGpuDeviceLike } from "../vrm/studio-vrm-webgpu-xpbd-garment-compute";
import { preloadScene3dWasmKernel } from "../wasm64/scene3d-accelerator/scene3d-wasm64-loader";
import { isStudioWebGpuDeviceLost } from "./core-runtime/studio-webgpu-compute-device-pool";

export const STUDIO_SCENE3D_IDLE_PREWARM_FALLBACK_MS = 200;

type IdleCallbackFn = (callback: () => void, options?: { readonly timeout?: number }) => number;
type CancelIdleCallbackFn = (handle: number) => void;
type GpuPipelinePrewarmRunner = (device: StudioVrmXpbdGarmentGpuDeviceLike) => Promise<unknown> | unknown;

export interface StudioScene3dIdlePrewarmOptions {
  /** 유휴 콜백 대기 상한(ms, 기본 1000). */
  readonly idleTimeoutMs?: number;
  /** `requestIdleCallback` 미지원 시 지연 시간(ms, 기본 200). */
  readonly fallbackDelayMs?: number;
  /** 선택적 WebGPU 디바이스 풀 프로브(함수 또는 `true`). */
  readonly prewarmGpuPool?: boolean | (() => Promise<unknown> | unknown);
  /** 컴퓨트 파이프라인 비동기 사전 컴파일 대상 WebGPU 디바이스. */
  readonly gpuDevice?: StudioVrmXpbdGarmentGpuDeviceLike | null;
  /** 전달된 `gpuDevice`에 대해 VRM XPBD·패스트레이서 파이프라인을 비동기 예열할지 여부 또는 오버라이드 함수. */
  readonly prewarmGpuPipelines?: boolean | GpuPipelinePrewarmRunner;
  /** 테스트·하니스용 WASM 예열 함수 오버라이드. */
  readonly preloadWasm?: () => Promise<unknown>;
}

interface IdleGlobalLike {
  requestIdleCallback?: IdleCallbackFn;
  cancelIdleCallback?: CancelIdleCallbackFn;
}

interface ScheduledIdleHandle {
  readonly kind: "idle" | "timeout";
  readonly handle: number;
}

interface PendingPipelineDeviceTask {
  scheduled: ScheduledIdleHandle;
  subscribers: number;
  runner: boolean | GpuPipelinePrewarmRunner;
}

let wasmPrewarmExecuted = false;
let scheduledWasmTask: ScheduledIdleHandle | null = null;
let activeWasmSubscribers = 0;
let pendingGpuPoolProbe: StudioScene3dIdlePrewarmOptions["prewarmGpuPool"] = undefined;
let prewarmedPipelineDevices = new WeakSet<object>();
let observedLostDevices = new WeakSet<object>();
let lostWatchedDevices = new WeakSet<object>();
const pendingPipelineDevices = new Map<object, PendingPipelineDeviceTask>();
let stateGeneration = 0;

function scheduleIdleCallback(run: () => void, idleTimeoutMs: number, fallbackDelayMs: number): ScheduledIdleHandle {
  const host = globalThis as unknown as IdleGlobalLike;
  if (typeof host.requestIdleCallback === "function") {
    return { kind: "idle", handle: host.requestIdleCallback(run, { timeout: idleTimeoutMs }) };
  }
  return { kind: "timeout", handle: Number(globalThis.setTimeout(run, fallbackDelayMs)) };
}

function cancelIdleHandle(task: ScheduledIdleHandle): void {
  const host = globalThis as unknown as IdleGlobalLike;
  if (task.kind === "idle" && typeof host.cancelIdleCallback === "function") {
    host.cancelIdleCallback(task.handle);
  } else {
    globalThis.clearTimeout(task.handle);
  }
}

function clearScheduledWasmTask(): void {
  if (!scheduledWasmTask) return;
  cancelIdleHandle(scheduledWasmTask);
  scheduledWasmTask = null;
  pendingGpuPoolProbe = undefined;
}

function isTrackedDeviceLost(device: StudioVrmXpbdGarmentGpuDeviceLike): boolean {
  return isStudioWebGpuDeviceLost(device) || observedLostDevices.has(device);
}

function watchDeviceLost(device: StudioVrmXpbdGarmentGpuDeviceLike, generation: number): void {
  if (lostWatchedDevices.has(device)) return;
  let lostThenable: PromiseLike<unknown> | null = null;
  try {
    const lost = device.lost;
    if (lost && (typeof lost === "object" || typeof lost === "function") && typeof (lost as { readonly then?: unknown }).then === "function") {
      lostThenable = lost as PromiseLike<unknown>;
    }
  } catch {
    observedLostDevices.add(device);
    return;
  }
  if (!lostThenable) return;
  lostWatchedDevices.add(device);
  const markLost = (): void => {
    if (generation !== stateGeneration) return;
    observedLostDevices.add(device);
    const pending = pendingPipelineDevices.get(device);
    if (pending) {
      pendingPipelineDevices.delete(device);
      cancelIdleHandle(pending.scheduled);
    }
  };
  try {
    void Promise.resolve(lostThenable).then(markLost, markLost);
  } catch {
    markLost();
  }
}

async function runGpuPoolProbe(
  probe: StudioScene3dIdlePrewarmOptions["prewarmGpuPool"],
): Promise<void> {
  if (!probe) return;
  if (typeof probe === "function") {
    await Promise.resolve(probe()).catch(() => null);
    return;
  }
  const nav = typeof navigator !== "undefined" ? (navigator as { gpu?: GPU }) : null;
  const requestAdapter = nav?.gpu?.requestAdapter;
  if (typeof requestAdapter === "function") {
    await requestAdapter.call(nav!.gpu).catch(() => null);
  }
}

async function runGpuPipelinePrewarm(
  device: StudioVrmXpbdGarmentGpuDeviceLike,
  runner: boolean | GpuPipelinePrewarmRunner,
): Promise<void> {
  if (!runner || isTrackedDeviceLost(device)) return;
  try {
    if (typeof runner === "function") {
      await Promise.resolve(runner(device));
      return;
    }
    const mod = await import("./studio-scene3d-webgpu-pipeline-prewarm");
    if (isTrackedDeviceLost(device)) return;
    await mod.prewarmStudioScene3dWebGpuPipelines(device);
  } catch {
    // 비치명적 유휴 예열 실패는 격리한다(ADR-0018: 자동 폴백 없음).
  }
}

function subscribeWasmPrewarm(options: StudioScene3dIdlePrewarmOptions, generation: number): () => void {
  if (wasmPrewarmExecuted) return () => undefined;

  let released = false;
  activeWasmSubscribers += 1;
  if (options.prewarmGpuPool && !pendingGpuPoolProbe) {
    pendingGpuPoolProbe = options.prewarmGpuPool;
  }

  if (scheduledWasmTask === null) {
    const preloadWasm = options.preloadWasm ?? preloadScene3dWasmKernel;
    const fallbackDelayMs = options.fallbackDelayMs ?? STUDIO_SCENE3D_IDLE_PREWARM_FALLBACK_MS;
    const idleTimeoutMs = options.idleTimeoutMs ?? 1000;
    const run = (): void => {
      scheduledWasmTask = null;
      const probe = pendingGpuPoolProbe;
      pendingGpuPoolProbe = undefined;
      if (generation !== stateGeneration || wasmPrewarmExecuted) return;
      wasmPrewarmExecuted = true;
      void preloadWasm().catch(() => null);
      if (probe) {
        void runGpuPoolProbe(probe);
      }
    };
    scheduledWasmTask = scheduleIdleCallback(run, idleTimeoutMs, fallbackDelayMs);
  }

  return () => {
    if (released) return;
    released = true;
    if (generation !== stateGeneration) return;
    activeWasmSubscribers = Math.max(0, activeWasmSubscribers - 1);
    if (activeWasmSubscribers === 0 && !wasmPrewarmExecuted) {
      clearScheduledWasmTask();
    }
  };
}

function subscribeDevicePipelinePrewarm(
  device: StudioVrmXpbdGarmentGpuDeviceLike,
  runner: boolean | GpuPipelinePrewarmRunner,
  options: StudioScene3dIdlePrewarmOptions,
  generation: number,
): () => void {
  watchDeviceLost(device, generation);
  if (isTrackedDeviceLost(device) || prewarmedPipelineDevices.has(device)) {
    return () => undefined;
  }

  let released = false;
  let entry = pendingPipelineDevices.get(device);
  if (entry) {
    entry.subscribers += 1;
    if (typeof runner === "function") entry.runner = runner;
  } else {
    const fallbackDelayMs = options.fallbackDelayMs ?? STUDIO_SCENE3D_IDLE_PREWARM_FALLBACK_MS;
    const idleTimeoutMs = options.idleTimeoutMs ?? 1000;
    const taskRecord: PendingPipelineDeviceTask = {
      scheduled: { kind: "timeout", handle: 0 },
      subscribers: 1,
      runner,
    };
    const run = (): void => {
      pendingPipelineDevices.delete(device);
      if (generation !== stateGeneration || prewarmedPipelineDevices.has(device) || isTrackedDeviceLost(device)) return;
      prewarmedPipelineDevices.add(device);
      void runGpuPipelinePrewarm(device, taskRecord.runner);
    };
    taskRecord.scheduled = scheduleIdleCallback(run, idleTimeoutMs, fallbackDelayMs);
    pendingPipelineDevices.set(device, taskRecord);
    entry = taskRecord;
  }

  return () => {
    if (released) return;
    released = true;
    if (generation !== stateGeneration) return;
    const current = pendingPipelineDevices.get(device);
    if (!current || current !== entry) return;
    current.subscribers = Math.max(0, current.subscribers - 1);
    if (current.subscribers === 0) {
      pendingPipelineDevices.delete(device);
      cancelIdleHandle(current.scheduled);
    }
  };
}

/**
 * 유휴 시간에 Scene3D WASM 커널·선택적 WebGPU 프로브 및 디바이스별 컴퓨트 파이프라인을 중복 없이 예열한다.
 * 반환된 취소 함수를 unmount 시 호출하면 남은 구독자가 없을 때 대기 중인 예열을 취소한다.
 */
export function scheduleStudioScene3dIdlePrewarm(
  options: StudioScene3dIdlePrewarmOptions = {},
): () => void {
  const generation = stateGeneration;
  const cancelWasm = subscribeWasmPrewarm(options, generation);
  const cancelPipeline = options.gpuDevice && options.prewarmGpuPipelines
    ? subscribeDevicePipelinePrewarm(options.gpuDevice, options.prewarmGpuPipelines, options, generation)
    : () => undefined;

  return () => {
    cancelWasm();
    cancelPipeline();
  };
}

/** 모듈 예열 상태와 모든 대기 타이머·디바이스 추적 상태를 초기화한다(테스트·진단 리셋용). */
export function resetStudioScene3dIdlePrewarmState(): void {
  stateGeneration += 1;
  clearScheduledWasmTask();
  for (const entry of pendingPipelineDevices.values()) {
    cancelIdleHandle(entry.scheduled);
  }
  pendingPipelineDevices.clear();
  wasmPrewarmExecuted = false;
  activeWasmSubscribers = 0;
  prewarmedPipelineDevices = new WeakSet<object>();
  observedLostDevices = new WeakSet<object>();
  lostWatchedDevices = new WeakSet<object>();
}
