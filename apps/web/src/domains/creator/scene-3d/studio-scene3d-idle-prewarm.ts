/**
 * Lazy 3D 패널 마운트 시 유휴 시간(`requestIdleCallback` / `setTimeout(200)`)에
 * Scene3D WASM 커널과 선택적 WebGPU 디바이스 풀 프로브를 단 1회만 중복 없이 예열한다.
 * - Eager Studio 셸에는 연결하지 않고 lazy 3D 패널(`bg3d/*`)에서만 호출한다.
 */

import { preloadScene3dWasmKernel } from "../wasm64/scene3d-accelerator/scene3d-wasm64-loader";

export const STUDIO_SCENE3D_IDLE_PREWARM_FALLBACK_MS = 200;

type IdleCallbackFn = (callback: () => void, options?: { readonly timeout?: number }) => number;
type CancelIdleCallbackFn = (handle: number) => void;

export interface StudioScene3dIdlePrewarmOptions {
  /** 유휴 콜백 대기 상한(ms, 기본 1000). */
  readonly idleTimeoutMs?: number;
  /** `requestIdleCallback` 미지원 시 지연 시간(ms, 기본 200). */
  readonly fallbackDelayMs?: number;
  /** 선택적 WebGPU 디바이스 풀 프로브(함수 또는 `true`). */
  readonly prewarmGpuPool?: boolean | (() => Promise<unknown> | unknown);
  /** 테스트·하니스용 WASM 예열 함수 오버라이드. */
  readonly preloadWasm?: () => Promise<unknown>;
}

interface IdleGlobalLike {
  requestIdleCallback?: IdleCallbackFn;
  cancelIdleCallback?: CancelIdleCallbackFn;
}

let prewarmExecuted = false;
let scheduledKind: "idle" | "timeout" | null = null;
let scheduledHandle: number | null = null;
let activeSubscribers = 0;

function clearScheduledTask(): void {
  if (scheduledHandle === null || scheduledKind === null) return;
  const host = globalThis as unknown as IdleGlobalLike;
  if (scheduledKind === "idle" && typeof host.cancelIdleCallback === "function") {
    host.cancelIdleCallback(scheduledHandle);
  } else {
    globalThis.clearTimeout(scheduledHandle);
  }
  scheduledHandle = null;
  scheduledKind = null;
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

/**
 * 유휴 시간에 Scene3D WASM 커널과 선택적 WebGPU 프로브를 한 번만 예열하도록 예약한다.
 * 반환된 취소 함수를 unmount 시 호출하면 남은 구독자가 없을 때 대기 중인 예열을 취소한다.
 */
export function scheduleStudioScene3dIdlePrewarm(
  options: StudioScene3dIdlePrewarmOptions = {},
): () => void {
  if (prewarmExecuted) {
    return () => undefined;
  }

  let released = false;
  activeSubscribers += 1;

  if (scheduledHandle === null) {
    const preloadWasm = options.preloadWasm ?? preloadScene3dWasmKernel;
    const gpuProbe = options.prewarmGpuPool;
    const fallbackDelayMs = options.fallbackDelayMs ?? STUDIO_SCENE3D_IDLE_PREWARM_FALLBACK_MS;
    const idleTimeoutMs = options.idleTimeoutMs ?? 1000;
    const run = (): void => {
      scheduledHandle = null;
      scheduledKind = null;
      if (prewarmExecuted) return;
      prewarmExecuted = true;
      void preloadWasm().catch(() => null);
      if (gpuProbe) {
        void runGpuPoolProbe(gpuProbe);
      }
    };

    const host = globalThis as unknown as IdleGlobalLike;
    if (typeof host.requestIdleCallback === "function") {
      scheduledKind = "idle";
      scheduledHandle = host.requestIdleCallback(run, { timeout: idleTimeoutMs });
    } else {
      scheduledKind = "timeout";
      scheduledHandle = Number(globalThis.setTimeout(run, fallbackDelayMs));
    }
  }

  return () => {
    if (released) return;
    released = true;
    activeSubscribers = Math.max(0, activeSubscribers - 1);
    if (activeSubscribers === 0 && !prewarmExecuted) {
      clearScheduledTask();
    }
  };
}

/** 모듈 예열 상태와 대기 타이머를 초기화한다(테스트·진단 리셋용). */
export function resetStudioScene3dIdlePrewarmState(): void {
  clearScheduledTask();
  prewarmExecuted = false;
  activeSubscribers = 0;
}
