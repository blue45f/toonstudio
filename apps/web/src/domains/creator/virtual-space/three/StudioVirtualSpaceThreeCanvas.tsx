import { useEffect, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { StudioVirtualSpaceBootRecoveryCard } from "../StudioVirtualSpaceBootRecoveryCard";
import { applyStudioVirtualStageSearch, writeStudioVirtualPreferredEngineMode } from "../office2d/studio-virtual-space-stage-mode";
import { useStudioPrefersReducedMotion } from "../studio-virtual-space-reduced-motion";
import { setStudioSoundEngineMuted } from "../studio-virtual-space-sound-engine";
import { useStudioSpaceSoundMuted } from "../studio-virtual-space-work-status";
import type { ProjectedOverlayItem, StudioThreeLightingPreset } from "./studio-virtual-space-three-dioramas";
import { readStoredStudioThreeLightingPreset, writeStoredStudioThreeLightingPreset } from "./studio-virtual-space-three-motion";
import {
  collectStudioVirtualThreeHostResourceSignals,
  isStudioVirtualThreeLowSpecConstrained,
  type StudioVirtualThreeQualityMode,
} from "./studio-virtual-space-three-renderer-recovery";
import {
  mountStudioThreeStageRuntime,
  type StudioThreeResumePose,
  type StudioThreeStageRuntimeHandle,
} from "./studio-virtual-space-three-runtime-host";
import type { StudioThreeCameraMode, StudioVirtualSpaceThreeStageProps } from "./studio-virtual-space-three-stage-props";
import { studioThreeThemeLightingPreset } from "./studio-virtual-space-three-surface-art";
import { StudioVirtualSpaceThreeHud } from "./StudioVirtualSpaceThreeHud";
import { StudioVirtualSpaceThreeRendererRecoveryCard } from "./StudioVirtualSpaceThreeRendererRecoveryCard";
import { DEFAULT_VIRTUAL_THREE_THEME } from "./themes/virtual-three-theme-catalog";
import type { VirtualThreeThemeId, VirtualThreeThemePreviewState } from "./themes/virtual-three-theme-types";
import { VirtualThreeThemePicker } from "./ui/VirtualThreeThemePicker";
import { VirtualThreeThemeProvider } from "./ui/VirtualThreeThemeProvider";
import { useVirtualThreeThemeContext } from "./ui/virtual-three-theme-context";

/**
 * Three.js + Hero 3D BG 6씬(8노드/4노드 컷어웨이) + Hero VRM 1.0 8종 + 3모드 카메라 + 라이브 리뷰 스크린
 * 기반 3D 가상 스튜디오 렌더러. 기존 StudioVirtualSpaceEngineBridge 및 2D 월드 좌표계와 1:1 호환된다.
 */
function StudioVirtualSpaceThreeCanvasInner({
  manifest, snapshot, bridge, selfDisplayName, theme, themeRequestRevision,
  onThemePreviewChange, onRuntimeMetrics, onNpcInteract, onLocalState, onInteract, onInteractSheet,
  onNearbyInteractionChange, onPortal, onZoneChange, onNearbyNpcsChange, onEngineStatusChange, onReturnTo2d,
  decorations, placedFixtures, onBuildPlacementEvent, seatedActors, onPeerSelect, onGhostModeChange,
  onStuckChange, lightingState, cameraMode: controlledCameraMode, onCameraModeChange, visemeByActorId,
  liveScreenStream, onPhotoCaptureToCut, onOpenCustomize, proximityRadiusPx, ghostMode: controlledGhostMode,
}: StudioVirtualSpaceThreeStageProps) {
  const themeCtx = useVirtualThreeThemeContext();
  const [themeDrawerOpen, setThemeDrawerOpen] = useState(false);
  const activeTheme = themeCtx.requestRevision > 0 ? themeCtx.theme : theme;
  const activeThemeRevision = (themeRequestRevision ?? 0) + themeCtx.requestRevision;
  const bt = useBilingual("StudioVirtualSpaceThreeCanvas");
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const [overlays, setOverlays] = useState<readonly ProjectedOverlayItem[]>([]);
  const [assetFailureCount, setAssetFailureCount] = useState(0);
  const [bootFailureReason, setBootFailureReason] = useState<string | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const [qualityMode, setQualityMode] = useState<StudioVirtualThreeQualityMode>("standard");
  const [lowSpecDismissed, setLowSpecDismissed] = useState(false);
  const [lowSpecDetected] = useState(() => isStudioVirtualThreeLowSpecConstrained(collectStudioVirtualThreeHostResourceSignals()));
  const [retryCount, setRetryCount] = useState(0);
  const [lightingPreset, setLightingPreset] = useState<StudioThreeLightingPreset>(() => readStoredStudioThreeLightingPreset(studioThreeThemeLightingPreset(DEFAULT_VIRTUAL_THREE_THEME, manifest)));
  const [localCameraMode, setLocalCameraMode] = useState<StudioThreeCameraMode>(controlledCameraMode ?? "quarter");
  const [localGhostMode, setLocalGhostMode] = useState<boolean>(Boolean(controlledGhostMode));
  const [cutawayHiddenCount, setCutawayHiddenCount] = useState(0);
  const [soundMuted, setSoundMuted] = useStudioSpaceSoundMuted();

  useEffect(() => {
    setStudioSoundEngineMuted(soundMuted);
  }, [soundMuted]);

  const activeCameraMode = controlledCameraMode ?? localCameraMode;
  const activeGhostMode = controlledGhostMode ?? localGhostMode;

  const resumePoseRef = useRef<StudioThreeResumePose | null>(null);
  const runtimeRef = useRef<StudioThreeStageRuntimeHandle | null>(null);
  const reducedMotion = useStudioPrefersReducedMotion();

  const latestRef = useRef({
    bridge, theme: activeTheme, snapshot, selfDisplayName, reducedMotion,
    cameraMode: activeCameraMode, ghostMode: activeGhostMode,
    seatedActors, lightingState, visemeByActorId, liveScreenStream,
    proximityRadiusPx, decorations, placedFixtures, bt,
    onReturnTo2d, onBuildPlacementEvent, onGhostModeChange, onCameraModeChange,
    callbacks: {
      onThemePreviewChange: (themeId: VirtualThreeThemeId, previewState: VirtualThreeThemePreviewState) => {
        themeCtx.onThemePreviewChange(themeId, previewState);
        onThemePreviewChange?.(themeId, previewState);
      },
      onRuntimeMetrics, onNpcInteract, onLocalState, onInteract, onInteractSheet,
      onNearbyInteractionChange, onPortal, onZoneChange, onNearbyNpcsChange,
      onEngineStatusChange, onPeerSelect, onStuckChange, onPhotoCaptureToCut,
    },
  });
  latestRef.current = {
    bridge, theme: activeTheme, snapshot, selfDisplayName, reducedMotion,
    cameraMode: activeCameraMode, ghostMode: activeGhostMode,
    seatedActors, lightingState, visemeByActorId, liveScreenStream,
    proximityRadiusPx, decorations, placedFixtures, bt,
    onReturnTo2d, onBuildPlacementEvent, onGhostModeChange, onCameraModeChange,
    callbacks: {
      onThemePreviewChange: (themeId: VirtualThreeThemeId, previewState: VirtualThreeThemePreviewState) => {
        themeCtx.onThemePreviewChange(themeId, previewState);
        onThemePreviewChange?.(themeId, previewState);
      },
      onRuntimeMetrics, onNpcInteract, onLocalState, onInteract, onInteractSheet,
      onNearbyInteractionChange, onPortal, onZoneChange, onNearbyNpcsChange,
      onEngineStatusChange, onPeerSelect, onStuckChange, onPhotoCaptureToCut,
    },
  };

  const setCameraMode = (nextMode: StudioThreeCameraMode) => {
    setLocalCameraMode(nextMode);
    latestRef.current.cameraMode = nextMode;
    latestRef.current.onCameraModeChange?.(nextMode);
  };

  const toggleGhostMode = () => {
    const next = !latestRef.current.ghostMode;
    setLocalGhostMode(next);
    latestRef.current.ghostMode = next;
    latestRef.current.bridge.setGhostMode(next);
    latestRef.current.onGhostModeChange?.(next);
  };

  const handleReturnTo2d = () => {
    if (latestRef.current.onReturnTo2d) {
      latestRef.current.onReturnTo2d();
      return;
    }
    writeStudioVirtualPreferredEngineMode("2d");
    if (typeof window !== "undefined") {
      const nextSearch = applyStudioVirtualStageSearch(window.location.search, "2d");
      window.history.replaceState(window.history.state, "", `${window.location.pathname}${nextSearch}`);
    }
  };
  const handleReopenLowQuality = () => {
    setContextLost(false);
    setBootFailureReason(null);
    setQualityMode("low");
    setRetryCount((count) => count + 1);
  };

  useEffect(() => {
    runtimeRef.current?.selectTheme(activeTheme);
  }, [activeTheme, activeThemeRevision]);

  useEffect(() => {
    if (onOpenCustomize || !themeDrawerOpen || typeof window === "undefined") return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setThemeDrawerOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onOpenCustomize, themeDrawerOpen]);

  useEffect(() => {
    runtimeRef.current?.reloadActorVrm("self", snapshot.self.avatarIndex >= 0 ? snapshot.self.avatarIndex : 0);
  }, [snapshot.self.avatarIndex]);

  useEffect(() => {
    runtimeRef.current?.syncDecorations();
  }, [decorations, placedFixtures]);

  useEffect(() => {
    runtimeRef.current?.applyDynamicLighting();
  }, [lightingState]);

  useEffect(() => {
    const container = containerRef.current;
    const canvasMount = canvasMountRef.current;
    if (!container || !canvasMount) return undefined;

    const handle = mountStudioThreeStageRuntime({
      container,
      canvasMount,
      manifest,
      bridge,
      qualityMode,
      resumePoseRef,
      getLatest: () => latestRef.current,
      actions: {
        setOverlays,
        incrementAssetFailure: () => setAssetFailureCount((count) => count + 1),
        resetAssetFailure: () => setAssetFailureCount(0),
        setBootFailureReason,
        setContextLost,
        setLightingPreset,
        setCutawayHiddenCount,
        setCameraMode,
        toggleGhostMode,
      },
    });
    runtimeRef.current = handle;

    return () => {
      runtimeRef.current = null;
      handle?.dispose();
    };
  }, [bridge, manifest, qualityMode, retryCount]);

  return (
    <div
      ref={containerRef}
      className="studio-vspace-three-stage"
      data-three-stage={bootFailureReason ? "error" : contextLost ? "context-lost" : "active"}
      data-three-quality-mode={qualityMode}
      data-three-camera-mode={activeCameraMode}
      data-three-ghost-mode={activeGhostMode ? "true" : "false"}
      aria-label={bt("3D 가상 스튜디오 공간", "3D Virtual Studio Space")}
      style={{ position: "relative", width: "100%", height: "100%", outline: "none" }}
    >
      <div ref={canvasMountRef} className="studio-vspace-three-canvas-mount" style={{ position: "absolute", inset: 0, zIndex: 1 }} />
      {bootFailureReason ? (
        <StudioVirtualSpaceBootRecoveryCard
          failureReason={bootFailureReason}
          onRetry={() => setRetryCount((count) => count + 1)}
          onReopenLowQuality={handleReopenLowQuality}
          onReturnTo2d={handleReturnTo2d}
        />
      ) : (
        <>
          <StudioVirtualSpaceThreeRendererRecoveryCard
            contextLost={contextLost}
            lowSpecDetected={lowSpecDetected}
            lowSpecDismissed={lowSpecDismissed}
            qualityMode={qualityMode}
            onReopenLowQuality={handleReopenLowQuality}
            onReturnTo2d={handleReturnTo2d}
            onDismissLowSpec={() => setLowSpecDismissed(true)}
          />
          {!contextLost ? (
            <StudioVirtualSpaceThreeHud
              overlays={overlays}
              assetFailureCount={assetFailureCount}
              lightingPreset={lightingPreset}
              cameraMode={activeCameraMode}
              onCameraModeChange={setCameraMode}
              cutawayHiddenCount={cutawayHiddenCount}
              ghostMode={activeGhostMode}
              onToggleGhostMode={toggleGhostMode}
              soundMuted={soundMuted}
              onToggleSound={() => setSoundMuted(!soundMuted)}
              onCapturePhotoToCut={() => runtimeRef.current?.capturePhoto()}
              onOpenCustomize={onOpenCustomize ?? (() => setThemeDrawerOpen((open) => !open))}
              onLightingPresetChange={(preset) => {
                writeStoredStudioThreeLightingPreset(preset);
                setLightingPreset(preset);
                runtimeRef.current?.applyLighting(preset);
              }}
              onResetCamera={() => runtimeRef.current?.resetCamera()}
              onTriggerTarget={(kind, targetId) => runtimeRef.current?.triggerOverlayTarget(kind, targetId)}
            />
          ) : null}
          {!onOpenCustomize && themeDrawerOpen ? (
            <aside
              role="dialog"
              aria-label={bt("3D 룸 테마 선택", "3D Room Theme Picker")}
              data-testid="three-theme-picker-drawer"
              className="studio-vspace-three-theme-drawer"
            >
              <div className="studio-vspace-three-theme-drawer__head">
                <strong className="text-sm font-semibold">{bt("3D 공간 테마", "3D Space Theme")}</strong>
                <button
                  type="button"
                  className="studio-vspace-three-theme-drawer__close"
                  data-testid="three-theme-picker-close-btn"
                  onClick={() => setThemeDrawerOpen(false)}
                >
                  {bt("닫기", "Close")}
                </button>
              </div>
              <VirtualThreeThemePicker
                shownThemeId={themeCtx.shownThemeId}
                requestedThemeId={themeCtx.requestedThemeId}
                savedThemeId={themeCtx.savedThemeId}
                hydrated={themeCtx.hydrated}
                preview={themeCtx.preview}
                notice={themeCtx.notice}
                onPreview={themeCtx.requestTheme}
                onApply={themeCtx.saveShownTheme}
                onRevert={themeCtx.revertTheme}
                onRetry={themeCtx.retryTheme}
                onDismissNotice={themeCtx.dismissNotice}
              />
            </aside>
          ) : null}
        </>
      )}
    </div>
  );
}

/** 3D 가상 스튜디오 캔버스 및 독립 3D 테마 Provider 래퍼. */
export function StudioVirtualSpaceThreeCanvas(props: StudioVirtualSpaceThreeStageProps) {
  const scopeId = props.manifest.rooms[0]?.id ?? "studio-three-space";
  return (
    <VirtualThreeThemeProvider spaceScopeId={scopeId}>
      <StudioVirtualSpaceThreeCanvasInner {...props} />
    </VirtualThreeThemeProvider>
  );
}
