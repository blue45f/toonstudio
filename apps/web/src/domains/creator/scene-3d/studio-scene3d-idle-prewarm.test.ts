import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  STUDIO_SCENE3D_IDLE_PREWARM_FALLBACK_MS,
  resetStudioScene3dIdlePrewarmState,
  scheduleStudioScene3dIdlePrewarm,
} from "./studio-scene3d-idle-prewarm";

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
});
