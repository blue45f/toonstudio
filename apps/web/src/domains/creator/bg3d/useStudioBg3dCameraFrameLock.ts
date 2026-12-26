import { useCallback, useLayoutEffect, useState } from "react";
import type { StudioBg3dCompositionGuideMode } from "./studio-bg3d-composition-guide";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
import type { StudioBg3dAssistantStep } from "./studio-bg3d-scene-assistant";

interface OrbitHost {
  readonly cameraFrameLocked?: boolean;
  readonly isTransforming?: boolean;
  readonly isCapturing?: boolean;
  readonly placementActive?: boolean;
  readonly measurementActive?: boolean;
  readonly immersiveSceneActive?: boolean;
  readonly cameraNavigation?: { readonly state: { readonly restoring: boolean } };
  readonly dollyZoom?: { readonly active: boolean };
}

/** 인물·소품의 드래그가 끝나도 카메라 입력을 막은 나머지 조건은 유지한다. */
export function canUseStudioBg3dOrbit(h: OrbitHost, dragging = h.isTransforming) {
  return !h.cameraFrameLocked && !dragging && !h.isCapturing && !h.immersiveSceneActive
    && !h.cameraNavigation?.state.restoring && !h.dollyZoom?.active && !h.placementActive && !h.measurementActive;
}

interface FrameState {
  readonly session: string | null;
  readonly cameraFrameLocked: boolean;
  readonly assistantStep: StudioBg3dAssistantStep | null;
  readonly compositionGuideMode: StudioBg3dCompositionGuideMode;
}

function initialFrameState(session: string | null): FrameState {
  return { session, assistantStep: null, cameraFrameLocked: false, compositionGuideMode: "none" };
}

/** 구도 고정과 안내선은 현재 세션에서만 유효하며 원고나 카메라 이력에는 저장하지 않는다. */
export function useStudioBg3dCameraFrameLock(session: string | null) {
  const [saved, setSaved] = useState(() => initialFrameState(session));
  const current = saved.session === session ? saved : initialFrameState(session);
  if (saved.session !== session) setSaved(current);
  const setCameraFrameLocked = useCallback((locked: boolean) => {
    setSaved(previous => session !== null && previous.session === session && previous.cameraFrameLocked !== locked
      ? { ...previous, cameraFrameLocked: locked } : previous);
  }, [session]);
  const setAssistantStep = useCallback((step: StudioBg3dAssistantStep | null) => {
    setSaved(previous => session !== null && previous.session === session && previous.assistantStep !== step
      ? { ...previous, assistantStep: step } : previous);
  }, [session]);
  const setCompositionGuideMode = useCallback((mode: StudioBg3dCompositionGuideMode) => {
    setSaved(previous => session !== null && previous.session === session && previous.compositionGuideMode !== mode
      ? { ...previous, compositionGuideMode: mode } : previous);
  }, [session]);
  return {
    // 원고에 들어갈 모습은 선택 상태를 버리지 않고 도구만 감춘다. 정밀 모드는 기존 선택 동작을 쓴다.
    hidePlacementTools: current.assistantStep !== null && current.assistantStep !== "arrange",
    hideCompositionGuides: current.assistantStep === "finish",
    setAssistantStep,
    cameraFrameLocked: current.cameraFrameLocked,
    compositionGuideMode: current.compositionGuideMode,
    setCameraFrameLocked,
    setCompositionGuideMode,
  };
}

type ViewportModeHost = Pick<StudioBg3dEditorHostBag,
  "cameraFrameLocked" | "setCameraFrameLocked" | "isQuadView" | "setIsQuadView" | "isCapturing" | "isBatchRenderingShots"
>;

/** 같은 캔버스를 옮길 때 다음 화면에서 조작할 수 없는 보기 상태만 해제한다. */
export function useStudioBg3dViewportMode(simplified: boolean, host: ViewportModeHost) {
  const { cameraFrameLocked, setCameraFrameLocked, isQuadView, setIsQuadView, isCapturing, isBatchRenderingShots } = host;
  const [turntableRunning, setTurntableRunning] = useState(false);
  // 자동 회전은 일시 정지와 달리 정밀 화면을 다시 열어도 재생하지 않는다.
  if (simplified && turntableRunning) setTurntableRunning(false);
  useLayoutEffect(() => {
    if (!simplified && cameraFrameLocked) setCameraFrameLocked?.(false);
    // 촬영 도중에는 주 카메라가 추적하는 영역을 교체하지 않는다.
    if (simplified && isQuadView && !isCapturing && !isBatchRenderingShots) setIsQuadView(false);
  }, [simplified, cameraFrameLocked, setCameraFrameLocked, isQuadView, setIsQuadView, isCapturing, isBatchRenderingShots]);
  return { turntableRunning, setTurntableRunning };
}
