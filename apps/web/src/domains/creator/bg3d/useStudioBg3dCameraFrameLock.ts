import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { StageActorDetailPreview } from "./studio-bg3d-actor-detail";
import { copyStudioBg3dNavigationView, isFiniteStudioBg3dNavigationView } from "./studio-bg3d-camera-navigation-history";
import { readStudioBg3dViewportMutationRevision } from "./studio-bg3d-viewport-mutation";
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
  readonly actorDetailPreview: StageActorDetailPreview | null;
  readonly compositionGuideMode: StudioBg3dCompositionGuideMode;
}

function initialFrameState(session: string | null): FrameState {
  return { session, assistantStep: null, actorDetailPreview: null, cameraFrameLocked: false, compositionGuideMode: "none" };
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
      ? { ...previous, assistantStep: step, actorDetailPreview: null } : previous);
  }, [session]);
  const setActorDetailPreview = useCallback((preview: StageActorDetailPreview | null) => {
    setSaved(previous => session !== null && previous.session === session && previous.assistantStep === "arrange"
      && previous.actorDetailPreview !== preview ? { ...previous, actorDetailPreview: preview } : previous);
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
    actorDetailPreview: current.actorDetailPreview,
    setActorDetailPreview,
    cameraFrameLocked: current.cameraFrameLocked,
    compositionGuideMode: current.compositionGuideMode,
    setCameraFrameLocked,
    setCompositionGuideMode,
  };
}

interface TurntableOrbit {
  readonly enabled: boolean;
  autoRotate?: boolean;
  addEventListener?(event: "start", listener: () => void): void;
  removeEventListener?(event: "start", listener: () => void): void;
}

function stopOrbit(orbit: TurntableOrbit | null | undefined) {
  if (orbit?.autoRotate) orbit.autoRotate = false;
}

type ViewportModeHost = Pick<StudioBg3dEditorHostBag,
  "cameraFrameLocked" | "setCameraFrameLocked" | "isQuadView" | "setIsQuadView" | "isCapturing" | "isBatchRenderingShots"
> & Partial<Pick<StudioBg3dEditorHostBag, "viewportApiRef" | "captureInFlightRef"
  | "pendingInitialCameraRef" | "isRestoringScene">> & {
  readonly mainOrbitControlsRef?: { readonly current: TurntableOrbit | null };
  readonly modalAssetSessionRef?: { readonly current: object | null };
  readonly sceneBaseDocument?: { readonly activeShotId?: string | null };
};

/** 자동 회전만 미리 보기로 취급한다. 다른 카메라 명령이나 컷 변경이 먼저 일어났으면 새 구도를 남긴다. */
function beginTurntablePreview(host: ViewportModeHost) {
  const viewport = host.viewportApiRef?.current, session = host.modalAssetSessionRef?.current;
  if (!viewport || !session || host.pendingInitialCameraRef?.current) return null;
  const shot = host.sceneBaseDocument?.activeShotId;
  const revision = readStudioBg3dViewportMutationRevision(viewport);
  const view = viewport.readView();
  if (!isFiniteStudioBg3dNavigationView(view)) return null;
  const start = copyStudioBg3dNavigationView(view);
  return (next: ViewportModeHost) => {
    if (next.modalAssetSessionRef?.current !== session || next.viewportApiRef?.current !== viewport
      || next.sceneBaseDocument?.activeShotId !== shot || next.pendingInitialCameraRef?.current
      || next.isRestoringScene || next.captureInFlightRef?.current
      || readStudioBg3dViewportMutationRevision(viewport) !== revision) return;
    // 캔버스에서 회전 효과를 해제하기 전 마지막 한 프레임이 더 돌지 않게 한다.
    stopOrbit(next.mainOrbitControlsRef?.current);
    viewport.applyView(start);
  };
}

/** 같은 캔버스를 옮길 때 다음 화면에서 조작할 수 없는 보기 상태만 해제한다. */
export function useStudioBg3dViewportMode(simplified: boolean, host: ViewportModeHost) {
  const { cameraFrameLocked, setCameraFrameLocked, isQuadView, setIsQuadView, isCapturing, isBatchRenderingShots, mainOrbitControlsRef } = host;
  const [turntableRunning, setRunning] = useState(false);
  const restore = useRef<ReturnType<typeof beginTurntablePreview>>(null);
  function setTurntableRunning(next: boolean) {
    if (next && simplified) return;
    restore.current = next ? beginTurntablePreview(host) : null;
    setRunning(next);
  }
  if (simplified && turntableRunning) setRunning(false);

  useLayoutEffect(() => {
    const orbit = mainOrbitControlsRef?.current;
    if (!turntableRunning || !orbit?.addEventListener || !orbit.removeEventListener) return;
    // 직접 화면을 돌리거나 확대하기 시작한 순간부터는 사용자가 고른 구도를 유지한다.
    const stop = () => {
      restore.current = null;
      stopOrbit(orbit);
      setRunning(false);
    };
    orbit.addEventListener("start", stop);
    return () => { orbit.removeEventListener?.("start", stop); };
  }, [turntableRunning, mainOrbitControlsRef]);

  useLayoutEffect(() => {
    if (!simplified) {
      if (cameraFrameLocked) setCameraFrameLocked?.(false);
      if (!turntableRunning) restore.current = null;
      return;
    }
    // 촬영 중에는 주 카메라를 건드리지 않는다. 4분할을 닫고 단일 뷰에서 한 번만 복원한다.
    if (isCapturing || isBatchRenderingShots) return;
    if (isQuadView) { setIsQuadView(false); return; }
    const restoreView = restore.current;
    restore.current = null;
    restoreView?.(host);
  }, [simplified, host, cameraFrameLocked, setCameraFrameLocked, turntableRunning, isQuadView, setIsQuadView, isCapturing, isBatchRenderingShots]);
  return { turntableRunning, setTurntableRunning };
}
