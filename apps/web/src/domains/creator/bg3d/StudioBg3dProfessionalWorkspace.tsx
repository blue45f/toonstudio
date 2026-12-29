import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { useMediaQuery } from "@/shared/hooks/use-media-query";
import {
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import { STUDIO_3D_ACTION_LABELS } from "../scene-3d/viewport-ui/studio-3d-terminology";
import { StudioScene3dBg3dCutPanel } from "../scene-3d/core-runtime/StudioScene3dBg3dCutPanel";

import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode } from "react";

import {
  BG3D_LIVE_INK_MODE_ENTRIES,
  BG3D_PRESET_ENTRIES,
  computeBg3dRadialPieOrigin,
  dispatchBg3dPieAction,
  isEditableKeyboardTarget,
  readCutHostMethod,
} from "./studio-bg3d-pie-actions";
import type { Axis180ShotSpec, AxisHalfPlaneSide } from "./studio-bg3d-180-axis-constraint";
import { resolveBg3dStagingShortcut } from "./studio-bg3d-ground-snap-and-template-transfer";
import { describeStudioBg3dGroundResult, type StudioBg3dGroundResult } from "./studio-bg3d-ground-command";
import {
  buildBakedManuscriptCutLayer,
  clampSplitWipeRatio,
  type BakedManuscriptCutLayer,
  type LiveInkPreviewMode,
  type Scene3DCaptureSnapshot,
  type Stage3DMode,
} from "./studio-bg3d-live-ink-bake-bridge";
import type {
  StudioBg3dWebtoonAtmospherePreset,
  StudioBg3dWebtoonAtmospherePresetId,
} from "./studio-bg3d-lighting-studio";
import { StudioBg3dLiveInkStagePane } from "./StudioBg3dLiveInkStagePane";
import { notifyStudioBg3dViewportLayoutChange } from "./studio-bg3d-viewport-layout-events";
import { StudioBg3dStageStepperBar } from "./StudioBg3dStageStepperBar";
import type { StudioBg3dSectionCapSummary } from "./studio-bg3d-section-cap-coordination";
import { StudioBg3dWebtoonAtmosphereStrip } from "./StudioBg3dWebtoonAtmosphereStrip";
import {
  DEFAULT_STUDIO_BG3D_PROFESSIONAL_WORKSPACE_LAYOUT,
  STUDIO_BG3D_INSPECTOR_WIDTH_MAX,
  STUDIO_BG3D_INSPECTOR_WIDTH_MIN,
  STUDIO_BG3D_OUTLINER_WIDTH_MAX,
  STUDIO_BG3D_OUTLINER_WIDTH_MIN,
  applyStudioBg3dWorkspacePreset,
  readStudioBg3dProfessionalWorkspaceLayout,
  setStudioBg3dWorkspacePanelVisible,
  setStudioBg3dWorkspacePanelWidth,
  studioBg3dProfessionalWorkspaceStorageKey,
  swapStudioBg3dWorkspaceDockOrder,
  writeStudioBg3dProfessionalWorkspaceLayout,
  type StudioBg3dWorkspacePanel,
} from "./studio-bg3d-professional-workspace-layout";
import { StudioBg3dAssetShelf, type AssetShelfEntry, type Bg3dShelfStageId } from "./StudioBg3dAssetShelf";
import {
  StudioBg3dHeroCutawaySection,
  type StudioBg3dWallCutawayChangeEvent,
} from "./StudioBg3dHeroCutawaySection";
import type { StageRoomTarget } from "./StudioStageRoomLayout";
import type { StageTemplateSupport, StageTemplateTransfer } from "./studio-stage-template-pose";
import { useStudioBg3dShelfPlacement } from "./useStudioBg3dShelfPlacement";
import type { HeroBg3dDeliveryResolution } from "./studio-bg3d-hero-tier-selector";
import {
  DEFAULT_BG3D_WALL_CUTAWAY_CONFIG,
  type Bg3dCutawayCameraInput,
  type Bg3dWallCutawayConfig,
} from "./studio-bg3d-wall-cutaway-runtime";

const LazyStudioSplitWipeOverlay = lazy(() => import("../studio-cuttoon-editor/StudioSplitWipeOverlay").then((m) => ({ default: m.StudioSplitWipeOverlay })));
const LazyStudio3dRadialPieMenu = lazy(() => import("../scene-3d/viewport-ui/Studio3dRadialPieMenu").then((m) => ({ default: m.Studio3dRadialPieMenu })));
const LazyStudioBg3dProStagingDrawer = lazy(() => import("./StudioBg3dProStagingDrawer").then((m) => ({ default: m.StudioBg3dProStagingDrawer })));

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("StudioBg3dProfessionalWorkspace", ko, en);

interface StudioBg3dProfessionalWorkspaceProps {
  readonly outliner: ReactNode;
  readonly viewport: ReactNode;
  readonly cutHost?: unknown;
  readonly inspector: ReactNode;
  readonly initialInspectorRequested?: boolean;
  readonly scopeKey?: string | null;
  readonly defaultLiveInkMode?: LiveInkPreviewMode;
  readonly captureSnapshot?: Scene3DCaptureSnapshot | null;
  readonly targetDocumentId?: string | null;
  readonly targetCutIndex?: number;
  readonly activeHeroAssetId?: string | null;
  readonly heroCamera?: Bg3dCutawayCameraInput | null;
  readonly heroViewportWidthPx?: number;
  readonly heroDeviceMemoryGb?: number;
  readonly onSelectHeroAsset?: (resolution: HeroBg3dDeliveryResolution) => void;
  readonly onWallCutawayChange?: (event: StudioBg3dWallCutawayChangeEvent) => void;
  readonly wallCutawayConfig?: Bg3dWallCutawayConfig;
  readonly onWallCutawayConfigChange?: (config: Bg3dWallCutawayConfig) => void;
  readonly sectionCapSummary?: StudioBg3dSectionCapSummary | null;
  readonly activeWebtoonAtmosphereId?: StudioBg3dWebtoonAtmospherePresetId | null;
  readonly onApplyWebtoonAtmosphere?: (preset: StudioBg3dWebtoonAtmospherePreset) => void;
  readonly isLiveCapturing?: boolean;
  readonly onRequestLiveCapture?: (stage: Stage3DMode) => Promise<Scene3DCaptureSnapshot | null> | Scene3DCaptureSnapshot | null;
  readonly lastBakedLayer?: BakedManuscriptCutLayer | null;
  readonly onRestoreReshootFromBakedLayer?: (layer: BakedManuscriptCutLayer) => void;
  readonly currentCut?: { readonly apply: () => void | Promise<void>; readonly disabled: boolean };
  readonly onBakeToManuscriptCut?: (layer: BakedManuscriptCutLayer) => void;
  readonly activeStage?: Bg3dShelfStageId;
  readonly onActiveStageChange?: (stage: Bg3dShelfStageId) => void;
  readonly onInsertShelfAsset?: (entry: AssetShelfEntry) => boolean | Promise<boolean>;
  readonly onGroundSnap?: () => StudioBg3dGroundResult;
  readonly hasGroundTarget?: boolean;
  readonly onSelectReverseShot?: (shot: Axis180ShotSpec) => void;
  readonly roomPlacement?: StageRoomTarget;
  readonly onTransferTemplatePose?: StageTemplateTransfer;
  readonly supportsTemplatePose?: StageTemplateSupport;
}

interface ResizeGesture {
  readonly panel: StudioBg3dWorkspacePanel;
  readonly pointerId: number;
  readonly startX: number;
  readonly startWidth: number;
}

const shelfStageToStage3DMode = (stage: Bg3dShelfStageId): Stage3DMode => (stage === "ink" ? "live-ink" : stage);
const stage3DModeToShelfStage = (stage: Stage3DMode): Bg3dShelfStageId => (stage === "live-ink" ? "ink" : stage);

function browserStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function panelBounds(panel: StudioBg3dWorkspacePanel): { readonly min: number; readonly max: number } {
  return panel === "outliner"
    ? { min: STUDIO_BG3D_OUTLINER_WIDTH_MIN, max: STUDIO_BG3D_OUTLINER_WIDTH_MAX }
    : { min: STUDIO_BG3D_INSPECTOR_WIDTH_MIN, max: STUDIO_BG3D_INSPECTOR_WIDTH_MAX };
}

export function StudioBg3dProfessionalWorkspace({
  outliner,
  viewport,
  cutHost,
  inspector,
  initialInspectorRequested = false,
  scopeKey = null,
  defaultLiveInkMode = "shaded-3d",
  captureSnapshot = null,
  targetDocumentId = null,
  targetCutIndex = 0,
  activeHeroAssetId = null,
  heroCamera = null,
  heroViewportWidthPx,
  heroDeviceMemoryGb,
  onSelectHeroAsset,
  onWallCutawayChange,
  wallCutawayConfig: controlledWallCutawayConfig,
  onWallCutawayConfigChange,
  sectionCapSummary = null,
  activeWebtoonAtmosphereId: controlledAtmosphereId = null,
  onApplyWebtoonAtmosphere,
  isLiveCapturing = false,
  onRequestLiveCapture,
  lastBakedLayer: externalLastBakedLayer = null,
  onRestoreReshootFromBakedLayer,
  activeStage: controlledActiveStage,
  onActiveStageChange,
  currentCut,
  onBakeToManuscriptCut,
  onInsertShelfAsset,
  onGroundSnap,
  hasGroundTarget = Boolean(onGroundSnap),
  onSelectReverseShot,
  roomPlacement,
  onTransferTemplatePose,
  supportsTemplatePose,
}: StudioBg3dProfessionalWorkspaceProps) {
  useBilingualI18nRevision();
  const compactCutPanel = useMediaQuery("(max-width: 1535px), (max-height: 860px)");
  const canonicalStorageKey = studioBg3dProfessionalWorkspaceStorageKey(scopeKey);
  const [initialLayout] = useState(() => {
    const saved = readStudioBg3dProfessionalWorkspaceLayout(browserStorage(), scopeKey);
    return initialInspectorRequested && !saved.inspectorVisible
      ? setStudioBg3dWorkspacePanelVisible(saved, "inspector", true) : saved;
  });
  const [layout, setLayout] = useState(initialLayout);
  const inspectorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!initialInspectorRequested) return;
    inspectorRef.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus();
  }, [initialInspectorRequested]);
  const [assetShelfOpen, setAssetShelfOpen] = useState(false);
  const stagingTrigger = useRef<HTMLButtonElement>(null);
  const [proStagingOpen, setProStagingOpen] = useState(false);
  const [axis180Locked, setAxis180Locked] = useState(true);
  const [axisSide, setAxisSide] = useState<AxisHalfPlaneSide>(1);
  const [radialPieOpen, setRadialPieOpen] = useState(false);
  const [radialPieOrigin, setRadialPieOrigin] = useState<{ readonly x: number; readonly y: number }>({ x: 280, y: 260 });
  const [internalActiveStage, setInternalActiveStage] = useState<Bg3dShelfStageId>("build");
  const activeStage = controlledActiveStage ?? internalActiveStage;
  const setActiveStage = useCallback(
    (next: Bg3dShelfStageId) => {
      setInternalActiveStage(next);
      onActiveStageChange?.(next);
    },
    [onActiveStageChange],
  );
  const [liveInkMode, setLiveInkMode] = useState<LiveInkPreviewMode>(defaultLiveInkMode);
  const [splitWipeRatio, setSplitWipeRatio] = useState<number>(0.5);
  const [bakeStatusMessage, setBakeStatusMessage] = useState<string | null>(null);
  const shelf = useStudioBg3dShelfPlacement(canonicalStorageKey, onInsertShelfAsset, setBakeStatusMessage);
  const [localAtmosphereId, setLocalAtmosphereId] = useState<StudioBg3dWebtoonAtmospherePresetId | null>(null);
  const [localWallCutawayConfig, setLocalWallCutawayConfig] = useState<Bg3dWallCutawayConfig>(
    DEFAULT_BG3D_WALL_CUTAWAY_CONFIG,
  );
  const [localBakedLayer, setLocalBakedLayer] = useState<BakedManuscriptCutLayer | null>(null);
  const [bakeFlashActive, setBakeFlashActive] = useState(false);
  const [toolsDrawerOpen, setToolsDrawerOpen] = useState(false);
  const hydratedStorageKeyRef = useRef(canonicalStorageKey);
  const resizeGestureRef = useRef<ResizeGesture | null>(null);
  const bakeFlashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const viewportContainerRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => notifyStudioBg3dViewportLayoutChange(viewportContainerRef.current), [layout, liveInkMode]);
  const activeAtmosphereId = controlledAtmosphereId ?? localAtmosphereId;
  const effectiveWallCutawayConfig = controlledWallCutawayConfig ?? localWallCutawayConfig;
  const effectiveLastBakedLayer = externalLastBakedLayer ?? localBakedLayer;

  const toggleRadialPie = useCallback(() => {
    setRadialPieOpen((prev) => {
      const next = !prev;
      if (next) setRadialPieOrigin(computeBg3dRadialPieOrigin(viewportContainerRef.current));
      return next;
    });
  }, []);

  useEffect(() => () => {
    if (bakeFlashTimerRef.current !== null) clearTimeout(bakeFlashTimerRef.current);
  }, []);

  const runGroundSnap = useCallback(() => describeStudioBg3dGroundResult(
    isLiveCapturing ? { status: "busy" } : onGroundSnap?.(),
  ), [isLiveCapturing, onGroundSnap]);
  const handleTriggerGroundSnap = useCallback(() => setBakeStatusMessage(runGroundSnap()), [runGroundSnap]);

  useEffect(() => {
    const onWindowKeyDown = (event: KeyboardEvent) => {
      const isEditableTarget = isEditableKeyboardTarget(event.target);
      if (event.defaultPrevented || event.isComposing || event.repeat || isEditableTarget || event.ctrlKey || event.metaKey || event.altKey) return;
      const shortcut = resolveBg3dStagingShortcut({
        key: event.code === "KeyX" ? "x" : event.key,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        altKey: event.altKey,
        shiftKey: event.shiftKey,
        isEditableTarget,
      });
      if (shortcut === "ground-snap") {
        if (!hasGroundTarget || (event.target instanceof Element && event.target !== document.body
          && !event.target.closest('[data-bg3d-ground-shortcut="true"]'))) return;
        event.preventDefault();
        handleTriggerGroundSnap();
        return;
      }
      if (event.key.toLowerCase() === "q" && !event.shiftKey) {
        event.preventDefault();
        toggleRadialPie();
      }
    };
    window.addEventListener("keydown", onWindowKeyDown);
    return () => window.removeEventListener("keydown", onWindowKeyDown);
  }, [handleTriggerGroundSnap, hasGroundTarget, toggleRadialPie]);

  const triggerLiveCaptureIfNeeded = useCallback(
    (stage: Stage3DMode) => {
      if (!onRequestLiveCapture) return;
      void Promise.resolve(onRequestLiveCapture(stage)).catch(() => {
        setBakeStatusMessage(
          bi("3D 라이브 선화 캡처에 실패했어요. 뷰포트를 확인한 뒤 다시 시도해 주세요.", "Live ink capture failed."),
        );
      });
    },
    [onRequestLiveCapture],
  );

  const handleSelectShelfStage = (stage: Bg3dShelfStageId) => {
    setActiveStage(stage);
    if (stage === "build") {
      setLayout(applyStudioBg3dWorkspacePreset("scene"));
    } else if (stage === "pose") {
      setLayout(applyStudioBg3dWorkspacePreset("character"));
    } else if (stage === "shot") {
      setLayout(current => current.inspectorVisible ? current : setStudioBg3dWorkspacePanelVisible(current, "inspector", true));
    } else {
      setLayout(applyStudioBg3dWorkspacePreset("output"));
      setLiveInkMode("split-wipe");
      triggerLiveCaptureIfNeeded("live-ink");
    }
  };

  const handleSelectLiveInkMode = (mode: LiveInkPreviewMode) => {
    setLiveInkMode(mode);
    if (mode !== "shaded-3d") {
      setActiveStage("ink");
      if (!captureSnapshot) triggerLiveCaptureIfNeeded("live-ink");
    }
  };

  const handleApplyWebtoonAtmosphere = (preset: StudioBg3dWebtoonAtmospherePreset) => {
    setLocalAtmosphereId(preset.id);
    if (onApplyWebtoonAtmosphere) onApplyWebtoonAtmosphere(preset);
    else readCutHostMethod<(p: StudioBg3dWebtoonAtmospherePreset) => void>(cutHost, "applyWebtoonAtmospherePreset")?.(preset);
    setBakeStatusMessage(
      bi(
        `“${preset.labelKo}” 분위기를 적용했어요: 안개 ${Math.round(preset.fog.density * 100)}% · 외곽선 ${preset.inkLineWeightPx.toFixed(1)}px`,
        `Applied "${preset.labelEn}" — fog ${Math.round(preset.fog.density * 100)}% · ink ${preset.inkLineWeightPx.toFixed(1)}px`,
      ),
    );
  };

  const handleWallCutawayConfigChange = (next: Bg3dWallCutawayConfig) => {
    setLocalWallCutawayConfig(next);
    onWallCutawayConfigChange?.(next);
  };

  const handleToggleWallCutaway = () => {
    const next: Bg3dWallCutawayConfig = {
      ...effectiveWallCutawayConfig,
      enabled: !effectiveWallCutawayConfig.enabled,
    };
    handleWallCutawayConfigChange(next);
    setBakeStatusMessage(
      next.enabled
        ? bi("가림 벽 자동 숨김을 켰어요. 카메라 앞 벽을 자동으로 투명화해요.", "Auto-hide occluding walls enabled.")
        : bi("가림 벽 자동 숨김을 껐어요. 모든 벽을 원래대로 표시해요.", "Auto-hide occluding walls disabled."),
    );
  };

  const handleSelectHeroAsset = (resolution: HeroBg3dDeliveryResolution) => {
    onSelectHeroAsset?.(resolution);
    const resolvedAsset = resolution.asset;
    if (!resolvedAsset) return;
    const addModel = readCutHostMethod<(id: string) => Promise<boolean> | boolean>(cutHost, "addCustomModelToScene");
    if (addModel) {
      void Promise.resolve(addModel(resolvedAsset.id)).catch(() => {
        setBakeStatusMessage(
          bi("선택한 3D 배경을 불러오지 못했어요. 다시 시도해 주세요.", "Could not load the selected 3D background."),
        );
      });
    }
    setBakeStatusMessage(
      resolution.tier === "mobile"
        ? bi(
          `“${resolvedAsset.name}” 경량본(-${resolution.savedPercent.toFixed(1)}%)을 선택했어요.`,
          `Selected lightweight "${resolvedAsset.name}" (-${resolution.savedPercent.toFixed(1)}%).`,
        )
        : bi(`“${resolvedAsset.name}” 배경을 선택했어요.`, `Selected "${resolvedAsset.name}".`),
    );
  };

  const saveReshoot = async () => {
    try {
      const capture = captureSnapshot ?? await onRequestLiveCapture?.(shelfStageToStage3DMode(activeStage));
      if (!capture) {
        setBakeStatusMessage(bi("먼저 장면을 촬영해 주세요.", "Capture the scene first."));
        return;
      }
      const result = buildBakedManuscriptCutLayer({
        capture, targetDocumentId: targetDocumentId ?? "", targetCutIndex, previewMode: liveInkMode, splitWipeRatio,
      });
      if (!result.ok) return setBakeStatusMessage(result.messageKo);
      const { layer } = result;
      onBakeToManuscriptCut?.(layer);
      setLocalBakedLayer(layer);
      setBakeFlashActive(true);
      if (bakeFlashTimerRef.current !== null) clearTimeout(bakeFlashTimerRef.current);
      bakeFlashTimerRef.current = setTimeout(() => setBakeFlashActive(false), 620);
      setBakeStatusMessage(bi(
        `컷 #${layer.targetCutIndex + 1} 재촬영 사본을 보관했어요. 출처 소재 ${layer.rightsBomAssetIds.length}건`,
        `Kept a preview of cut #${layer.targetCutIndex + 1} for re-shooting (${layer.rightsBomAssetIds.length} source assets).`,
      ));
    } catch {
      setBakeStatusMessage(bi("미리보기를 보관하지 못했어요. 다시 시도해 주세요.", "Could not keep the preview. Try again."));
    }
  };
  const bakeDisabled = isLiveCapturing || currentCut?.disabled;
  const handleBakeToManuscriptCut = async () => {
    if (bakeDisabled) return;
    if (!currentCut) return saveReshoot();
    setBakeStatusMessage(null);
    // 편집기가 거절 사유를 표시하고 원고가 갱신됐을 때만 닫힌다.
    try {
      await currentCut.apply();
    } catch {
      setBakeStatusMessage(bi("원고에 적용하지 못했어요. 다시 시도해 주세요.", "Could not apply the scene. Try again."));
    }
  };

  useEffect(() => {
    if (hydratedStorageKeyRef.current !== canonicalStorageKey) {
      hydratedStorageKeyRef.current = canonicalStorageKey;
      setBakeStatusMessage(null);
      setLayout(readStudioBg3dProfessionalWorkspaceLayout(browserStorage(), scopeKey));
      return;
    }
    if (initialInspectorRequested && layout === initialLayout) return;
    writeStudioBg3dProfessionalWorkspaceLayout(browserStorage(), layout, scopeKey);
  }, [canonicalStorageKey, initialInspectorRequested, initialLayout, layout, scopeKey]);

  const beginResize = (
    panel: StudioBg3dWorkspacePanel,
    event: ReactPointerEvent<HTMLDivElement>,
  ) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    resizeGestureRef.current = {
      panel,
      pointerId: event.pointerId,
      startX: event.clientX,
      startWidth: panel === "outliner" ? layout.outlinerWidth : layout.inspectorWidth,
    };
  };

  const continueResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    const gesture = resizeGestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    const rawDelta = event.clientX - gesture.startX;
    const panelIsLeft = layout.dockOrder === "outliner-viewport-inspector"
      ? gesture.panel === "outliner"
      : gesture.panel === "inspector";
    const widthDelta = panelIsLeft ? rawDelta : -rawDelta;
    setLayout((current) => setStudioBg3dWorkspacePanelWidth(
      current,
      gesture.panel,
      gesture.startWidth + widthDelta,
    ));
  };

  const endResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    const gesture = resizeGestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    resizeGestureRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const handleSeparatorKeyDown = (
    panel: StudioBg3dWorkspacePanel,
    event: ReactKeyboardEvent<HTMLDivElement>,
  ) => {
    const bounds = panelBounds(panel);
    const currentWidth = panel === "outliner" ? layout.outlinerWidth : layout.inspectorWidth;
    const panelIsLeft = layout.dockOrder === "outliner-viewport-inspector"
      ? panel === "outliner"
      : panel === "inspector";
    let nextWidth: number | null = null;
    const step = event.shiftKey ? 32 : 16;
    if (event.key === "Home") nextWidth = bounds.min;
    else if (event.key === "End") nextWidth = bounds.max;
    else if (event.key === "ArrowLeft") nextWidth = currentWidth + (panelIsLeft ? -step : step);
    else if (event.key === "ArrowRight") nextWidth = currentWidth + (panelIsLeft ? step : -step);
    if (nextWidth === null) return;
    event.preventDefault();
    setLayout((current) => setStudioBg3dWorkspacePanelWidth(current, panel, nextWidth));
  };

  const resetPanelWidth = (panel: StudioBg3dWorkspacePanel) => {
    const defaultWidth = panel === "outliner"
      ? DEFAULT_STUDIO_BG3D_PROFESSIONAL_WORKSPACE_LAYOUT.outlinerWidth
      : DEFAULT_STUDIO_BG3D_PROFESSIONAL_WORKSPACE_LAYOUT.inspectorWidth;
    setLayout((current) => setStudioBg3dWorkspacePanelWidth(current, panel, defaultWidth));
  };

  const togglePanel = (panel: StudioBg3dWorkspacePanel) => {
    const visible = panel === "outliner" ? layout.outlinerVisible : layout.inspectorVisible;
    setLayout((current) => setStudioBg3dWorkspacePanelVisible(current, panel, !visible));
  };

  const reversed = layout.dockOrder === "inspector-viewport-outliner";
  const workspaceStyle = {
    "--studio-bg3d-outliner-width": `${layout.outlinerWidth}px`,
    "--studio-bg3d-inspector-width": `${layout.inspectorWidth}px`,
    "--studio-bg3d-outliner-order": reversed ? 4 : 0,
    "--studio-bg3d-outliner-resizer-order": reversed ? 3 : 1,
    "--studio-bg3d-viewport-order": 2,
    "--studio-bg3d-inspector-resizer-order": reversed ? 1 : 3,
    "--studio-bg3d-inspector-order": reversed ? 0 : 4,
  } as CSSProperties;

  const renderSeparator = (panel: StudioBg3dWorkspacePanel) => {
    const bounds = panelBounds(panel);
    const value = panel === "outliner" ? layout.outlinerWidth : layout.inspectorWidth;
    const label = panel === "outliner"
      ? bi("장면 계층 패널 너비", "Scene hierarchy panel width")
      : bi("속성 패널 너비", "Inspector panel width");
    const orderVariable = panel === "outliner"
      ? "var(--studio-bg3d-outliner-resizer-order)"
      : "var(--studio-bg3d-inspector-resizer-order)";
    return (
      // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- A focusable WAI-ARIA separator is the prescribed interaction model for resizing adjacent panes.
      <div
        role="separator"
        aria-label={label}
        aria-orientation="vertical"
        aria-valuemin={bounds.min}
        aria-valuemax={bounds.max}
        aria-valuenow={value}
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- A focusable WAI-ARIA separator is the prescribed interaction model for resizing adjacent panes.
        tabIndex={0}
        data-testid={`studio-bg3d-${panel}-resizer`}
        className="group hidden min-h-0 w-1.5 shrink-0 touch-none cursor-col-resize items-stretch justify-center bg-panel/70 outline-none hover:bg-accent-soft focus-visible:bg-accent-soft xl:flex"
        style={{ order: orderVariable }}
        onDoubleClick={() => resetPanelWidth(panel)}
        onKeyDown={(event) => handleSeparatorKeyDown(panel, event)}
        onPointerDown={(event) => beginResize(panel, event)}
        onPointerMove={continueResize}
        onPointerUp={endResize}
        onPointerCancel={endResize}
        onLostPointerCapture={endResize}
      >
        <span className="w-px bg-line transition-colors group-hover:bg-accent group-focus-visible:bg-accent" aria-hidden />
      </div>
    );
  };

  return (
    <div data-bg3d-professional-workspace="true" data-bg3d-workspace-live-ink={liveInkMode} className="flex min-h-0 min-w-0 flex-1 flex-col">
      {cutHost != null && <StudioScene3dBg3dCutPanel host={cutHost} preferredExpanded={!compactCutPanel} onEditStage={() => handleSelectShelfStage("pose")} />}
      <div
        data-bg3d-stage-header="true"
        className="flex min-h-11 shrink-0 flex-nowrap items-center gap-1.5 overflow-x-auto border-b border-line bg-panel px-2.5 py-1 [scrollbar-width:thin]"
        role="toolbar"
        aria-label={bi("3D 전문가 작업공간", "3D professional workspace")}
      >
        <button type="button" aria-pressed={assetShelfOpen} className="inline-flex min-h-11 shrink-0 items-center rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg-2 transition-colors hover:border-accent/60 aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-accent aria-pressed:shadow-[inset_2px_0_0_var(--color-accent)] motion-reduce:transition-none" onClick={() => setAssetShelfOpen((current) => !current)}>{bi("소재 쉘프", "Asset shelf")}</button>
        <button type="button" aria-expanded={toolsDrawerOpen} data-testid="studio-bg3d-mobile-more-tools-btn" className="inline-flex min-h-11 shrink-0 items-center rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg-2 transition-colors hover:border-accent/60 aria-expanded:border-accent aria-expanded:bg-accent-soft aria-expanded:text-accent [word-break:keep-all]" onClick={() => setToolsDrawerOpen((prev) => !prev)}>{toolsDrawerOpen ? bi("단계·조명 접기", "Hide stage tools") : bi("단계·조명·배치", "Stage & lights")}</button>
        <button ref={stagingTrigger} type="button" aria-pressed={proStagingOpen} data-testid="studio-bg3d-pro-staging-btn" className="inline-flex min-h-11 shrink-0 items-center rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg-2 transition-colors hover:border-accent/60 aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-accent motion-reduce:transition-none" onClick={() => setProStagingOpen((prev) => !prev)}>{bi("연출·조명 도구", "Staging & lights")}</button>
        <button type="button" aria-pressed={radialPieOpen} data-testid="studio-bg3d-radial-pie-btn" className="inline-flex min-h-11 shrink-0 items-center rounded-lg border border-line bg-card px-3 text-xs font-medium text-fg-2 transition-colors hover:border-accent/60 aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-accent motion-reduce:transition-none" onClick={toggleRadialPie}>{bi("3D 파이 메뉴 (Q)", "3D pie menu (Q)")}</button>
        <div role="group" aria-label={bi(`${STUDIO_3D_ACTION_LABELS.extractLineTone} 모드`, "Live ink preview mode")} className="inline-flex shrink-0 items-center gap-1">
          {BG3D_LIVE_INK_MODE_ENTRIES.map((entry) => (
            <button
              key={entry.id}
              type="button"
              aria-pressed={liveInkMode === entry.id}
              data-bg3d-live-ink-btn={entry.id}
              className="inline-flex min-h-11 shrink-0 items-center rounded-lg border border-line bg-card px-2.5 text-xs font-medium text-fg-2 transition-colors hover:border-accent/60 hover:text-fg aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-accent aria-pressed:shadow-[inset_2px_0_0_var(--color-accent)] motion-reduce:transition-none"
              onClick={() => handleSelectLiveInkMode(entry.id)}
            >
              {bi(entry.ko, entry.en)}
            </button>
          ))}
          {liveInkMode === "split-wipe" ? (
            <label className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 text-xs font-medium text-fg-2">
              <span data-testid="studio-bg3d-split-wipe-readout" className="tabular-nums">{`${Math.round(splitWipeRatio * 100)}%`}</span>
              <input type="range" min={0} max={100} step={5} value={Math.round(splitWipeRatio * 100)} aria-label={bi("선화 분할 비교 비율", "Live ink split-wipe ratio")} onChange={(event) => setSplitWipeRatio(clampSplitWipeRatio(Number(event.currentTarget.value) / 100))} className="w-16 accent-accent" />
            </label>
          ) : null}
        </div>
        {currentCut && captureSnapshot && liveInkMode !== "shaded-3d" && (
          <button type="button" data-testid="studio-bg3d-save-reshoot" disabled={isLiveCapturing}
            className="min-h-11 shrink-0 rounded-lg border border-line bg-card px-3 text-xs font-medium text-fg-2 hover:text-fg disabled:opacity-50"
            onClick={() => void saveReshoot()}>{bi("미리보기 보관", "Keep preview")}</button>
        )}
        {currentCut || onBakeToManuscriptCut || captureSnapshot || onRequestLiveCapture ? (
          <button
            type="button"
            disabled={bakeDisabled}
            title={currentCut ? bi("지금 편집 중인 장면을 다시 촬영해 원고에 넣어요.", "Capture the current scene for the manuscript.") : undefined}
            data-testid="studio-bg3d-bake-to-cut"
            onClick={() => void handleBakeToManuscriptCut()}
            className="ml-auto inline-flex min-h-11 shrink-0 cursor-pointer items-center rounded-xl border border-accent bg-accent-soft px-3.5 text-xs font-bold text-accent transition-[transform,background-color,color,box-shadow] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-0.5 hover:bg-accent hover:text-on-accent active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none motion-reduce:transform-none"
          >
            {isLiveCapturing ? bi("촬영 중…", "Capturing…") : currentCut ? bi("현재 컷에 적용", "Apply to current cut") : bi("미리보기 보관", "Keep preview")}
          </button>
        ) : null}
      </div>
      {bakeStatusMessage && (!assetShelfOpen || shelf.placementNotice !== bakeStatusMessage) ? (
        <span role="status" data-testid="studio-bg3d-bake-status" className="shrink-0 border-b border-line bg-card px-3 py-1.5 text-xs font-medium text-fg [word-break:keep-all]">{bakeStatusMessage}</span>
      ) : null}

      <div data-testid="studio-bg3d-tools-drawer" className={toolsDrawerOpen ? "flex max-h-[38dvh] flex-col overflow-y-auto overscroll-contain border-b border-line bg-panel/95 md:max-h-none md:overflow-visible" : "hidden"}>
        <div className="flex flex-nowrap items-center gap-1 overflow-x-auto border-b border-line px-2 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:flex-wrap md:gap-1.5 md:px-2.5 md:py-1.5">
          {BG3D_PRESET_ENTRIES.map((preset) => (
            <button
              key={preset.id}
              type="button"
              aria-pressed={layout.preset === preset.id}
              className="inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg-2 transition-colors hover:border-accent/60 hover:text-fg aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-accent motion-reduce:transition-none"
              onClick={() => setLayout(applyStudioBg3dWorkspacePreset(preset.id))}
            >
              {bi(preset.ko, preset.en)}
            </button>
          ))}
          <button type="button" aria-pressed={layout.outlinerVisible} className="hidden min-h-11 items-center rounded-lg border border-line bg-card px-3 text-xs font-medium text-fg-2 transition-colors hover:border-accent/60 aria-pressed:border-accent aria-pressed:bg-accent-soft/50 aria-pressed:text-accent xl:inline-flex" onClick={() => togglePanel("outliner")}>{bi("계층", "Hierarchy")}</button>
          <button type="button" aria-pressed={layout.inspectorVisible} className="hidden min-h-11 items-center rounded-lg border border-line bg-card px-3 text-xs font-medium text-fg-2 transition-colors hover:border-accent/60 aria-pressed:border-accent aria-pressed:bg-accent-soft/50 aria-pressed:text-accent xl:inline-flex" onClick={() => togglePanel("inspector")}>{bi("속성", "Inspector")}</button>
          <button type="button" className="hidden min-h-11 items-center rounded-lg border border-line bg-card px-3 text-xs font-medium text-fg-2 transition-colors hover:border-accent/60 hover:text-accent xl:inline-flex" onClick={() => setLayout((current) => swapStudioBg3dWorkspaceDockOrder(current))}>{bi("좌우 바꾸기", "Swap sides")}</button>
          <button type="button" aria-pressed={axis180Locked} data-testid="studio-bg3d-axis180-lock-btn" className="inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-3 text-xs font-medium text-fg-2 transition-colors hover:border-accent/60 aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-accent" onClick={() => { const next = !axis180Locked; setAxis180Locked(next); setBakeStatusMessage(next ? bi("180° 리버스샷 축 잠금을 켰어요.", "180° reverse-shot axis locked.") : bi("180° 리버스샷 축 잠금을 풀었어요.", "180° reverse-shot axis unlocked.")); }}>{bi("180° 잠금", "180° lock")}</button>
          <button type="button" data-testid="studio-bg3d-ground-snap-btn" className="inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-3 text-xs font-medium text-fg-2 transition-colors hover:border-accent/60 hover:text-fg" onClick={handleTriggerGroundSnap}>{bi(STUDIO_3D_ACTION_LABELS.groundToFloor, "Ground snap (X)")}</button>
          <button type="button" className="inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-3 text-xs font-medium text-fg-2 transition-colors hover:border-accent/60 hover:text-accent" onClick={() => setLayout(DEFAULT_STUDIO_BG3D_PROFESSIONAL_WORKSPACE_LAYOUT)}>{bi("기본 배치", "Reset layout")}</button>
          <Link href="/studio/new?template=webtoon&from=bg3d-cut" className="ml-auto inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-3 text-xs font-medium text-fg-2 transition-colors hover:border-line-strong hover:bg-raised hover:text-fg motion-reduce:transition-none">{bi("새 웹툰 시작하기", "Start a new webtoon")}</Link>
        </div>

        <StudioBg3dStageStepperBar
          activeStage={shelfStageToStage3DMode(activeStage)}
          onSelectStage={(stage) => handleSelectShelfStage(stage3DModeToShelfStage(stage))}
          wallCutawayConfig={effectiveWallCutawayConfig}
          onToggleWallCutaway={handleToggleWallCutaway}
          onChangeWallCutawayConfig={handleWallCutawayConfigChange}
          heroCamera={heroCamera}
          sectionCapSummary={sectionCapSummary}
          lastBakedLayer={effectiveLastBakedLayer}
          bakeFlashActive={bakeFlashActive}
          onRestoreReshoot={onRestoreReshootFromBakedLayer}
        />

        <StudioBg3dWebtoonAtmosphereStrip
          variant="toolbar"
          activePresetId={activeAtmosphereId}
          disabled={isLiveCapturing}
          onSelectPreset={handleApplyWebtoonAtmosphere}
        />

        <StudioBg3dHeroCutawaySection
          activeAssetId={activeHeroAssetId}
          camera={heroCamera}
          viewportWidthPx={heroViewportWidthPx}
          deviceMemoryGb={heroDeviceMemoryGb}
          cutawayConfig={effectiveWallCutawayConfig}
          onCutawayConfigChange={handleWallCutawayConfigChange}
          onSelectHeroAsset={handleSelectHeroAsset}
          onWallCutawayChange={onWallCutawayChange}
        />
      </div>

      {proStagingOpen ? (
        <Suspense fallback={null}>
          <LazyStudioBg3dProStagingDrawer
            axis180Locked={axis180Locked}
            axisSide={axisSide}
            onToggleAxis180Lock={setAxis180Locked}
            onChangeAxisSide={setAxisSide}
            onSelectShotSpec={onSelectReverseShot}
            onGroundSnap={handleTriggerGroundSnap}
            roomPlacement={roomPlacement}
            onTransferPose={onTransferTemplatePose}
            supportsTemplatePose={supportsTemplatePose}
            activeAtmosphereId={activeAtmosphereId} targetDocumentId={targetDocumentId} targetCutIndex={targetCutIndex} onBakeToManuscriptCut={onBakeToManuscriptCut}
            onStatusMessage={setBakeStatusMessage}
            onClose={() => {
              setProStagingOpen(false);
              stagingTrigger.current?.focus({ preventScroll: true });
            }}
          />
        </Suspense>
      ) : null}

      <div
        data-studio-bg3d-workspace-layout="dockable-v2"
        className={`grid min-h-0 min-w-0 flex-1 grid-cols-1 ${
          layout.inspectorVisible
            ? "grid-rows-[minmax(0,56dvh)_minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_340px]"
            : "grid-rows-1 lg:grid-cols-1"
        } lg:grid-rows-1 xl:flex xl:flex-row`}
        style={workspaceStyle}
      >
        <aside
          className={`${layout.outlinerVisible ? "hidden xl:flex" : "hidden"} min-h-0 shrink-0 flex-col overflow-hidden border-r border-line bg-panel/70 xl:w-[var(--studio-bg3d-outliner-width)]`}
          style={{ order: "var(--studio-bg3d-outliner-order)" }}
        >
          {outliner}
        </aside>
        {layout.outlinerVisible ? renderSeparator("outliner") : null}
        <div
          ref={viewportContainerRef}
          data-bg3d-professional-viewport="true"
          data-bg3d-ground-shortcut={hasGroundTarget || undefined}
          data-bg3d-live-ink-mode={liveInkMode}
          data-bg3d-split-wipe-ratio={splitWipeRatio}
          data-bg3d-axis180-locked={axis180Locked ? "true" : "false"}
          className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden"
          style={{ order: "var(--studio-bg3d-viewport-order)" }}
        >
          {liveInkMode === "split-wipe" ? (
            <Suspense fallback={viewport}>
              <LazyStudioSplitWipeOverlay
                ratio={splitWipeRatio}
                onRatioChange={(next) => setSplitWipeRatio(clampSplitWipeRatio(next))}
                leftLabel={bi("3D 음영", "3D shaded")}
                rightLabel={bi("라이브 선화", "Live ink")}
                leftContent={
                  captureSnapshot?.shadedPassRef ? (
                    <div className="relative h-full w-full">
                      {viewport}
                      <img
                        src={captureSnapshot.shadedPassRef}
                        alt={bi("캡처된 3D 음영 프레임 미리보기", "Captured 3D shaded frame thumbnail")}
                        data-testid="studio-bg3d-shaded-pass-image"
                        className="pointer-events-none absolute top-2.5 left-1/2 -translate-x-1/2 z-10 h-11 w-16 rounded-lg border border-line-strong bg-panel/90 object-cover opacity-90 shadow-md select-none"
                        draggable={false}
                      />
                    </div>
                  ) : (
                    viewport
                  )
                }
                rightContent={
                  <StudioBg3dLiveInkStagePane
                    mode="split-wipe"
                    captureSnapshot={captureSnapshot}
                    isCapturing={isLiveCapturing}
                    onRequestCapture={onRequestLiveCapture ? () => triggerLiveCaptureIfNeeded("live-ink") : undefined}
                  />
                }
                className="h-full min-h-0 w-full flex-1"
              />
            </Suspense>
          ) : liveInkMode === "live-ink-only" ? (
            <div className="relative flex h-full min-h-0 w-full flex-1">
              <div className="absolute inset-0 opacity-0">{viewport}</div>
              <StudioBg3dLiveInkStagePane
                mode="live-ink-only"
                captureSnapshot={captureSnapshot}
                isCapturing={isLiveCapturing}
                onRequestCapture={onRequestLiveCapture ? () => triggerLiveCaptureIfNeeded("live-ink") : undefined}
              />
              <button
                type="button"
                data-testid="studio-bg3d-return-to-3d-btn"
                onClick={() => handleSelectLiveInkMode("shaded-3d")}
                className="pointer-events-auto absolute top-2.5 left-1/2 -translate-x-1/2 z-20 inline-flex min-h-11 items-center rounded-xl border border-accent bg-panel/95 px-3.5 text-xs font-semibold text-accent shadow-lg transition-colors hover:bg-accent hover:text-on-accent"
              >
                {bi("3D 카메라 다시 움직이기", "Move 3D camera again")}
              </button>
            </div>
          ) : (
            viewport
          )}
          {bakeFlashActive ? (
            <div
              aria-hidden
              data-testid="studio-bg3d-bake-shutter-flash"
              className="pointer-events-none absolute inset-0 z-30 opacity-85 transition-opacity duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:hidden"
              style={{
                background:
                  "radial-gradient(circle at center, color-mix(in oklch, var(--color-accent) 26%, transparent), color-mix(in oklch, var(--color-cool) 16%, transparent) 55%, transparent 80%)",
              }}
            />
          ) : null}
        </div>
        {layout.inspectorVisible ? renderSeparator("inspector") : null}
        <div
          ref={inspectorRef}
          data-bg3d-professional-inspector="true"
          className={`${layout.inspectorVisible ? "flex" : "hidden"} min-h-0 flex-col overflow-y-auto overscroll-contain xl:shrink-0 xl:overflow-hidden xl:w-[var(--studio-bg3d-inspector-width)]`}
          style={{ order: "var(--studio-bg3d-inspector-order)" }}
        >
          {inspector}
        </div>
      </div>

      {radialPieOpen ? (
        <Suspense fallback={null}>
          <LazyStudio3dRadialPieMenu
            open={radialPieOpen}
            menuId="mode"
            origin={radialPieOrigin}
            onSelectAction={(item) => {
              const message = dispatchBg3dPieAction(item, {
                cutHost,
                onSelectStage: (stage) => handleSelectShelfStage(stage),
                onToggleWallCutaway: handleToggleWallCutaway,
                onGroundSnap: runGroundSnap,
                onSelectLiveInkMode: handleSelectLiveInkMode,
                onApplyAtmosphere: handleApplyWebtoonAtmosphere,
                onOpenProStaging: () => setProStagingOpen(true),
              });
              setBakeStatusMessage(message);
              setRadialPieOpen(false);
            }}
            onClose={() => setRadialPieOpen(false)}
          />
        </Suspense>
      ) : null}

      {assetShelfOpen ? (
        <StudioBg3dAssetShelf
          activeStage={activeStage}
          onSelectStage={handleSelectShelfStage}
          {...shelf}
          onBakeToManuscriptCut={bakeDisabled ? undefined : () => void handleBakeToManuscriptCut()}
          onClose={() => setAssetShelfOpen(false)}
        />
      ) : null}
    </div>
  );
}
