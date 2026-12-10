// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";
import { useStudioBg3dResourceRecoveryHost, type StudioBg3dResourceRecoveryHostInput } from "./studio-bg3d-resource-recovery-host";
import { createStudioBg3dDollyZoomFixture } from "./studio-bg3d-dolly-zoom.test-fixture";
import { useStudioBg3dRecoveryQuality } from "./useStudioBg3dRecoveryQuality";
import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";

function useRecoveryHost(input: Omit<StudioBg3dResourceRecoveryHostInput, "recoveryQuality">) {
  const recoveryQuality = useStudioBg3dRecoveryQuality("session");
  return useStudioBg3dResourceRecoveryHost(Object.assign(input, { recoveryQuality }));
}

describe("useStudioBg3dResourceRecoveryHost", () => {
  it("나중에 연결된 돌리 소유자를 취소한 뒤 저품질 재열기 카메라를 기억하거나 2D로 닫는다", () => {
    const f = createStudioBg3dDollyZoomFixture(), before = f.read();
    const pending: { current: StudioBg3dCameraSettings | null } = { current: null };
    const close = vi.fn(() => { expect(f.read()).toEqual(before); expect(f.controller.isActive()).toBe(false); });
    const host = { pendingInitialCameraRef: pending, viewportApiRef: { current: f.viewport }, requestUserClose: close };
    const { result } = renderHook(() => useRecoveryHost(host));
    Object.assign(host, { dollyZoom: { cancel: f.controller.cancel } });
    const begin = () => { f.controller.arm(); f.controller.begin([0, 1, 0], 0, 500); f.controller.move(-100); };
    begin(); act(() => result.current.reopenLowQuality()); expect(pending.current).toEqual(before); expect(f.read()).toEqual(before);
    begin(); act(() => result.current.returnTo2d()); expect(close).toHaveBeenCalledOnce(); expect(f.commit).not.toHaveBeenCalled();
  });
  it("품질 낮춰 다시 열기 실행 시 명시적 WebGPU 엔진 선택을 WebGL2로 덮어쓰지 않고 유지한다", () => {
    const setPreference = vi.fn();
    let sceneDoc = DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT;
    const setSceneBaseDocument = vi.fn((updater) => {
      sceneDoc = typeof updater === "function" ? updater(sceneDoc) : updater;
    });

    const { result } = renderHook(() =>
      useRecoveryHost({
        engineRuntime: {
          preference: "webgpu",
          plan: { status: "failed" },
          setPreference,
        },
        setSceneBaseDocument,
      }),
    );

    act(() => {
      result.current.reopenLowQuality();
    });

    expect(setPreference).toHaveBeenCalledOnce();
    expect(setPreference).toHaveBeenCalledWith("webgpu");
    expect(sceneDoc.render.antialias).toBe(false);
    expect(sceneDoc.render.shadows).toBe(false);
    expect(result.current.lowQualityActive).toBe(true);
  });

  it("품질 낮춰 다시 열기 실행 시 명시적 WebGL2 선택도 그대로 유지해 재시도한다", () => {
    const setPreference = vi.fn();

    const { result } = renderHook(() =>
      useRecoveryHost({
        engineRuntime: {
          preference: "webgl2",
          plan: { status: "failed" },
          setPreference,
        },
      }),
    );

    act(() => {
      result.current.reopenLowQuality();
    });

    expect(setPreference).toHaveBeenCalledOnce();
    expect(setPreference).toHaveBeenCalledWith("webgl2");
  });

  it("2D 원고로 복귀 실행 시 진행 중인 배치·측정·스냅 도구를 안전하게 정리하고 requestUserClose를 호출한다", () => {
    const cancelCustomModelPlacement = vi.fn();
    const cancelMeasurement = vi.fn();
    const cancelSurfaceSnap = vi.fn();
    const setIsCapturing = vi.fn();
    const requestUserClose = vi.fn();
    const onClose = vi.fn();
    const captureInFlightRef = { current: true };

    const { result } = renderHook(() =>
      useRecoveryHost({
        placementSessionRef: { current: { phase: "preview" } },
        cancelCustomModelPlacement,
        measurementActiveRef: { current: true },
        cancelMeasurement,
        surfaceSnapArmedRef: { current: true },
        cancelSurfaceSnap,
        captureInFlightRef,
        setIsCapturing,
        requestUserClose,
        onClose,
      }),
    );

    act(() => {
      result.current.returnTo2d();
    });

    expect(cancelCustomModelPlacement).toHaveBeenCalledOnce();
    expect(cancelMeasurement).toHaveBeenCalledOnce();
    expect(cancelSurfaceSnap).toHaveBeenCalledOnce();
    expect(captureInFlightRef.current).toBe(false);
    expect(setIsCapturing).toHaveBeenCalledWith(false);
    expect(requestUserClose).toHaveBeenCalledOnce();
    expect(onClose).not.toHaveBeenCalled();
  });
});
