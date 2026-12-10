"use no memo";

import { useCallback, type Dispatch, type MutableRefObject, type SetStateAction } from "react";

import {
  rememberStudioBg3dCameraBeforeViewportRemount,
  type StudioBg3dPendingCameraTarget,
} from "./studio-bg3d-camera-history-transition";

import type { BgViewportApi } from "./studio-bg3d-camera-application";
import type { StudioBg3dRecoveryQuality } from "./useStudioBg3dRecoveryQuality";
import type { StudioBg3dEnginePreference } from "./studio-bg3d-engine-selection";
import type { StudioBg3dSceneDocument } from "./studio-bg3d-scene-document";

export interface StudioBg3dResourceRecoveryPorts {
  readonly lowQualityActive: boolean;
  readonly reopenLowQuality: () => void;
  readonly returnTo2d: () => void;
}

export interface StudioBg3dResourceRecoveryHostInput {
  readonly recoveryQuality: StudioBg3dRecoveryQuality;
  readonly dollyZoom?: { readonly cancel: () => void };
  readonly pendingInitialCameraRef?: StudioBg3dPendingCameraTarget;
  readonly viewportApiRef?: { readonly current: Pick<BgViewportApi, "readView"> | null };
  readonly setSceneBaseDocument?: Dispatch<SetStateAction<StudioBg3dSceneDocument>>;
  readonly engineRuntime?: {
    readonly preference?: StudioBg3dEnginePreference;
    readonly plan?: { readonly status?: string };
    readonly setPreference?: (preference: StudioBg3dEnginePreference) => void;
  };
  readonly setWebXrCanvasGeneration?: Dispatch<SetStateAction<number>>;
  readonly placementSessionRef?: { readonly current: { readonly phase?: string } | null };
  readonly cancelCustomModelPlacement?: (reason: string) => void;
  readonly measurementActiveRef?: { readonly current: boolean };
  readonly cancelMeasurement?: (reason: string) => void;
  readonly surfaceSnapArmedRef?: { readonly current: boolean };
  readonly cancelSurfaceSnap?: () => void;
  readonly captureInFlightRef?: MutableRefObject<boolean>;
  readonly setIsCapturing?: (next: boolean) => void;
  readonly requestUserClose?: () => void;
  readonly onClose?: () => void;
}

function clearCaptureInFlightRef(ref: MutableRefObject<boolean> | undefined): boolean {
  if (!ref?.current) return false;
  ref.current = false;
  return true;
}

export function useStudioBg3dResourceRecoveryHost(
  h: StudioBg3dResourceRecoveryHostInput,
): StudioBg3dResourceRecoveryPorts {
  const {
    pendingInitialCameraRef,
    viewportApiRef,
    setSceneBaseDocument,
    engineRuntime,
    setWebXrCanvasGeneration,
    placementSessionRef,
    cancelCustomModelPlacement,
    measurementActiveRef,
    cancelMeasurement,
    surfaceSnapArmedRef,
    cancelSurfaceSnap,
    captureInFlightRef,
    setIsCapturing,
    requestUserClose,
    onClose,
  } = h;

  const reopenLowQuality = useCallback(() => {
    h.dollyZoom?.cancel();
    if (pendingInitialCameraRef && viewportApiRef) {
      rememberStudioBg3dCameraBeforeViewportRemount(
        viewportApiRef.current ?? null,
        pendingInitialCameraRef,
      );
    }
    h.recoveryQuality.activate();
    setSceneBaseDocument?.((doc: StudioBg3dSceneDocument) => ({
      ...doc,
      render: {
        ...doc.render,
        antialias: false,
        shadows: false,
      },
    }));
    if (engineRuntime?.plan?.status !== "available" && engineRuntime?.preference) {
      engineRuntime.setPreference?.(engineRuntime.preference);
    }
    setWebXrCanvasGeneration?.((generation: number) => generation + 1);
  }, [
    h,
    engineRuntime,
    pendingInitialCameraRef,
    setSceneBaseDocument,
    setWebXrCanvasGeneration,
    viewportApiRef,
  ]);

  const returnTo2d = useCallback(() => {
    h.dollyZoom?.cancel();
    if (placementSessionRef?.current?.phase === "preview") {
      cancelCustomModelPlacement?.("2D 원고로 복귀해 모델 배치 미리보기를 닫았어요.");
    }
    if (measurementActiveRef?.current) {
      cancelMeasurement?.("2D 원고로 복귀해 줄자 측정을 종료했어요.");
    }
    if (surfaceSnapArmedRef?.current) {
      cancelSurfaceSnap?.();
    }
    if (clearCaptureInFlightRef(captureInFlightRef)) {
      setIsCapturing?.(false);
    }
    if (typeof requestUserClose === "function") {
      requestUserClose();
      return;
    }
    onClose?.();
  }, [
    h,
    cancelCustomModelPlacement,
    cancelMeasurement,
    cancelSurfaceSnap,
    captureInFlightRef,
    measurementActiveRef,
    onClose,
    placementSessionRef,
    requestUserClose,
    setIsCapturing,
    surfaceSnapArmedRef,
  ]);

  return {
    lowQualityActive: h.recoveryQuality.active,
    reopenLowQuality,
    returnTo2d,
  };
}
