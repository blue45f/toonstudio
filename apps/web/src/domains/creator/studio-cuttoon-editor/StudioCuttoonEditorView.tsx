/* Extracted render tree from StudioCuttoonEditor.
 * Session props are an `any` bag matching the original editor closure. */
"use no memo";
// React Compiler 옵트아웃: 가변 호스트 백(h) 을 렌더마다 재대입해 공유하는 추출 패턴이라,
// 컴파일러가 h 참조 동일성만 보고 JSX/계산을 캐시하면 첫 렌더에서 UI 가 영구 동결된다
// (탭 전환 등 커밋된 상태 변경이 화면에 반영되지 않음).
import { StudioAppliedFilterPresentation } from "../filter/StudioAppliedFilterPresentation";
import { StudioGeneratedModelContext, useStudioGenerated3dHostBridge } from "../ai/studio-generated-3d-product-bridge";
import { StudioColorWorkspaceProvider } from "../color/StudioColorWorkspaceContext";
import { useManuscriptColorCheck } from "../color/use-manuscript-color-check";
import { StudioExportedStageContext } from "../export/studio-exported-look";
import { Maximize2 } from "lucide-react";
import { StudioDocumentLayoutContext } from "../studio-router/studio-document-layout-context";
import { StudioLiveCollaborationProviderLazy as StudioLiveCollaborationProvider } from "../live/StudioLiveCollaborationProviderLazy";
import { STUDIO_ICON_SIZE, STUDIO_ICON_STROKE, studioChromeIconClass } from "../workspace/chrome-ui";
import { Suspense, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { cancelPendingStudioAllTools } from "../inspector/toolbar-channel";
import { StudioHelpCenterHost } from "../inspector/StudioHelpCenterHost";
import { useStudioDrawingPresentation } from "../drawing/drawing-presentation";
import { studioUiDensityAllows } from "../studio-ui-density";
import { StudioToolHintPreferencesProvider } from "../inspector/StudioToolHint";
import { StudioWorkspaceNavigator } from "../project/StudioWorkspaceNavigator";
import { Container } from "@/shared/components/container";
import { useIsTablet } from "@/shared/hooks/use-media-query";
import { cn } from "@/shared/lib/utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { StudioOfflineOwnerPreviewVisibility, type StudioOfflinePreviewDisplay } from "../offline/studio-offline-owner-preview-visibility";
import { StudioCuttoonEditorChrome } from "./StudioCuttoonEditorChrome";
import { StudioHybridDccRouteColdEntryCover } from "./StudioHybridDccRouteColdEntryCover";
import { StudioCuttoonEditorWorkspace } from "./StudioCuttoonEditorWorkspace";
import { StudioDocumentGuideContext, useStudioDocumentGuideControl } from "../reader-preview/StudioDocumentGuideContext";
import { StudioLiveCanvasBridgeContext, type StudioLiveCanvasBridgeValue } from "./studio-live-canvas-bridge-context";
import { StudioDrawingClarityProvider } from "./StudioDrawingClarity";
import { useStudioDrawingClarity } from "./StudioDrawingClarityContext";
import {
  mountStudioFocusQuickControlsOwner,
  resolveStudioFocusActiveTool,
  studioFocusDrawingBlocked,
  type StudioFocusQuickControlsOwnerHandle,
} from "../studio-shell/studio-focus-quick-controls-bridge";
import { studioPageCanvasWidth } from "../canvas/studio-page-canvas-size";
import type { StudioBubbleInlinePatch } from "../selection/StudioSelectionContextBar";
import { flushRegisteredStudioPendingStrokeCommits } from "./studio-pending-stroke-commit-flusher";
import { StudioScopedWriteAuthorityContext } from "../team-collab/studio-scoped-write-context";
import { useStudioClarityTabletShell } from "./use-studio-clarity-tablet-shell";
import { useStudioInspectorDockSide } from "../inspector/inspector-dock";
import { hasVisibleLegacyMixboxStrokes } from "../brush/stroke-sandbox/brush-studio-legacy-pigment";
import type { StudioLinkedCutRefreshRequest } from "../character-platform/sculpt-workspace/StudioCharacterCutRefreshRunner";
import type { StudioCuttoonEditorViewSession } from "./StudioCuttoonEditorViewSession";

import "../studio-shell/studio-visual-identity.css";
import "../studio-shell/studio-visual-identity-shell.css";
import "./StudioDrawingClarityTablet.css";
import "./studio-chrome-layout.css";
import { useStudioCanvasBudget } from "./useStudioCanvasBudget";

const LazyStudioCuttoonEditorDialogs = lazyRetry(
  () => import("./StudioCuttoonEditorDialogs").then((module) => ({ default: module.StudioCuttoonEditorDialogs })),
  "StudioCuttoonEditorDialogs",
);
const StudioCuttoonEditorHosts = lazyRetry(
  () => import("./StudioCuttoonEditorHosts").then((module) => ({ default: module.StudioCuttoonEditorHosts })),
  "StudioCuttoonEditorHosts",
);
const StudioCuttoonEditorContextMenu = lazyRetry(() => import("./StudioCuttoonEditorContextMenu").then(module => ({ default: module.StudioCuttoonEditorContextMenu })), "StudioCuttoonEditorContextMenu");
const StudioCharacterCutRefreshRunner = lazyRetry(() => import("../character-platform/sculpt-workspace/StudioCharacterCutRefreshRunner"), "StudioCharacterCutRefreshRunner");
const StudioDraftSaveCenter = lazyRetry(() => import("../workspace/StudioDraftSaveCenter").then((module) => ({ default: module.StudioDraftSaveCenter })), "StudioDraftSaveCenter");
const StudioSaveStatusChromeMount = lazyRetry(() => import("../StudioSaveStatusChromeMount").then((module) => ({ default: module.StudioSaveStatusChromeMount })), "StudioSaveStatusChromeMount");
const StudioDrawingAppBar = lazyRetry(
  () => import("./StudioDrawingAppBar").then((module) => ({ default: module.StudioDrawingAppBar })),
  "StudioDrawingAppBar",
);
const StudioManuscriptColorCheck = lazyRetry(
  () => import("../color/StudioManuscriptColorCheck").then((module) => ({ default: module.StudioManuscriptColorCheck })),
  "StudioManuscriptColorCheck",
);
const StudioDrawingTabletPenPrompt = lazyRetry(() => import("./StudioDrawingTabletPenPrompt"), "StudioDrawingTabletPenPrompt");
const StudioLegacyPigmentStrokeMigration = lazyRetry(() => import("../brush/StudioLegacyPigmentStrokeMigration"), "StudioLegacyPigmentStrokeMigration");
const StudioErgonomicsRuntimeHost = lazyRetry(() =>
  import("../ergonomics/StudioErgonomicsRuntimeHost").then((module) => ({
    default: module.StudioErgonomicsRuntimeHost,
  })),
  "StudioErgonomicsRuntimeHost");
const StudioScopedWriteTargetPicker = lazyRetry(
  () => import("./StudioScopedWriteTargetPicker").then((module) => ({
    default: module.StudioScopedWriteTargetPicker,
  })),
  "StudioScopedWriteTargetPicker",
);
const StudioBrushDeleteUndoNotice = lazyRetry(
  () => import("./StudioBrushDeleteUndoNotice").then((module) => ({
    default: module.StudioBrushDeleteUndoNotice,
  })),
  "StudioBrushDeleteUndoNotice",
);
const StudioBubbleReadingOrderOverlay = lazyRetry(
  () => import("../lettering/StudioBubbleReadingOrderOverlay").then((module) => ({
    default: module.StudioBubbleReadingOrderOverlay,
  })),
  "StudioBubbleReadingOrderOverlay",
);

export type { StudioCuttoonEditorViewSession };

export function StudioCuttoonEditorView(s: StudioCuttoonEditorViewSession) {
  const drawingPresentation = useStudioDrawingPresentation();
  const documentGuide = useStudioDocumentGuideControl(JSON.stringify([s.currentWorkspaceOwnerScope, s.location.pathname, s.workId, s.remixId]));
  const documentLayout = useContext(StudioDocumentLayoutContext);
  const {
    effectiveWorkId,
    workId,
    title,
    pages,
    pagesHistoryRef,
    pagesHiRef,
    currentPageId,
    setCurrentPageId,
    composeWorkAssetPreviewPage,
    webtoonTheme,
  } = s;
  const { commitPages, applyAdvancedFillPreview } = s.studioCanvasViewportHandlers;
  const { addShapedBubble } = s.studioToolBeltContentHandlers;
  const { interchangeImportInputRef, interchangeImportBusy, psdImportBusy, collaborationDocumentLocked,
    brushPackImportInputRef, brushPackImporting } = s;
  const imports = useMemo(() => ({
    artwork: { input: interchangeImportInputRef, disabled: interchangeImportBusy || psdImportBusy || collaborationDocumentLocked },
    brushes: { input: brushPackImportInputRef, disabled: brushPackImporting },
  }), [interchangeImportInputRef, interchangeImportBusy, psdImportBusy, collaborationDocumentLocked, brushPackImportInputRef, brushPackImporting]);
  const projectId = effectiveWorkId ?? workId ?? (documentLayout
    ? `draft-session:${JSON.stringify([documentLayout.documentKey, documentLayout.instantWorkId])}`
    : "active-studio-workspace");
  const documentTitleKo = title?.trim() || "현재 열린 원고";
  const { elements, groups, panelGutter, panelSplitRatio, activeSurfaceReviewLocked, timelapseCapturing } = s;
  const { splitCut } = s.studioInspectorAsideHandlers;
  const { setTimelinePlaying, setTimelineOpen } = s;
  const frame = !s.masterEditMode && s.selected?.type === "frame"
    && (s.marqueeIds.length === 0 || (s.marqueeIds.length === 1 && s.marqueeIds[0] === s.selected.id))
    ? s.selected : null;
  const warpReadOnly = s.masterEditMode || s.pageEditLocked || activeSurfaceReviewLocked || timelapseCapturing
    || collaborationDocumentLocked || s.collaborationDocumentUnavailable || s.sourceHydrationPending || s.workHydrationFailed;
  const warpScope = JSON.stringify([s.currentWorkspaceOwnerScope, projectId, s.studioRevisionProjectGenerationRef.current, currentPageId]);
  const { marqueeIds, selectedId } = s;
  const liveCanvasBridge = useMemo<StudioLiveCanvasBridgeValue>(() => ({
    projectId,
    documentTitleKo,
    imports,
    pages,
    readPages: () => pagesHistoryRef.current[pagesHiRef.current] ?? pages,
    settlePendingFill: applyAdvancedFillPreview,
    currentPageId,
    commitPages,
    setCurrentPageId: (pageId: string) => {
      setCurrentPageId(pageId);
    },
    addShapedBubble,
    openAnimationTimeline: () => { setTimelinePlaying(false); setTimelineOpen(true); },
    warp: {
      selectedIds: marqueeIds.length ? marqueeIds : selectedId ? [selectedId] : [],
      readOnly: warpReadOnly,
      scope: warpScope,
    },
    knife: frame ? {
      frame, panelGutter, panelSplitRatio, elements, groups,
      readOnly: activeSurfaceReviewLocked || timelapseCapturing,
      onCommitKnifeSplit: async ({ targetFrameId, frames }) => {
        if (targetFrameId !== frame.id || activeSurfaceReviewLocked || timelapseCapturing) return false;
        return splitCut({ cutId: frame.id, way: { kind: "shapes", shapes: frames }, fromSelection: { pageId: currentPageId, frame } });
      },
    } : undefined,
  }), [projectId, documentTitleKo, imports, pages, pagesHistoryRef, pagesHiRef, applyAdvancedFillPreview, currentPageId, commitPages, setCurrentPageId, addShapedBubble,
    warpReadOnly, warpScope, marqueeIds, selectedId,
    frame, panelGutter, panelSplitRatio, elements, groups, activeSurfaceReviewLocked, timelapseCapturing, splitCut, setTimelinePlaying, setTimelineOpen]);
  const exportedStage = useMemo(() => ({ compose: composeWorkAssetPreviewPage, theme: webtoonTheme }), [composeWorkAssetPreviewPage, webtoonTheme]);
  return (
    <StudioDocumentGuideContext.Provider value={documentGuide}>
      <StudioLiveCanvasBridgeContext.Provider value={liveCanvasBridge}>
        <StudioExportedStageContext.Provider value={exportedStage}>
          <StudioDrawingClarityProvider session={s} presentation={drawingPresentation}><StudioCuttoonEditorViewContent {...s} /></StudioDrawingClarityProvider>
        </StudioExportedStageContext.Provider>
      </StudioLiveCanvasBridgeContext.Provider>
    </StudioDocumentGuideContext.Provider>
  );
}

function StudioCuttoonEditorViewContent(s: StudioCuttoonEditorViewSession) {
  const clarity = useStudioDrawingClarity();
  const bt = useBilingual("studio.editorView");
  const [cutRefresh, setCutRefresh] = useState<StudioLinkedCutRefreshRequest | null>(null);
  const [previewDisplay, setPreviewDisplay] = useState<StudioOfflinePreviewDisplay | null>(null);
  const [bubbleReadingOrderOpen, setBubbleReadingOrderOpen] = useState(false);
  const offlinePreviewPhase = previewDisplay && previewDisplay.workId === s.workId && s.sourceHydrationPending
    ? previewDisplay.phase : undefined;
  const visibleError = offlinePreviewPhase && s.error === s.workHydrationError ? null : s.error;
  const {
    activePage,
    appSettings,
    canvasOnlyMode,
    effectiveWorkId,
    handleStudioCrdtAuthoritativeSaveBarrierChange,
    handleStudioCrdtDocumentChange,
    handleStudioLiveEditSafetyChange,
    handleStudioLiveRoomChange,
    isFullscreen,
    isMobile,
    maximized,
    mobileImmersive,
    pagesHi,
    pagesHistory,
    rejectedStrokeCount,
    requiresStudioLiveServer,
    setCanvasOnlyMode,
    studioAuthUserId,
    studioHistoryRetention,
    studioLiveParticipant,
    studioLiveTransportFactory,
    studioRootRef,
    tool,
    uiDensityMode,
    workMode,
    watermarkPreferenceSnapshot,
  } = s;
  useLayoutEffect(() => {
    const scope = studioRootRef.current;
    return () => { if (scope) cancelPendingStudioAllTools(scope); };
  }, [studioRootRef, studioAuthUserId, effectiveWorkId, s.saveIntentScope?.documentKey]);
  useEffect(() => {
    if (s.workMode === "storyboard") return;
    let cancelled = false;
    let booted = false;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    let idleId: number | null = null;
    const idleWin = typeof window !== "undefined" ? (window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    }) : null;
    const clearScheduled = () => {
      if (idleId !== null && idleWin && typeof idleWin.cancelIdleCallback === "function") {
        idleWin.cancelIdleCallback(idleId);
        idleId = null;
      }
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
      if (typeof window !== "undefined") window.removeEventListener("pointerdown", boot);
    };
    const boot = () => {
      if (cancelled || booted) return;
      booted = true;
      clearScheduled();
      void import("../wasm64/runtime-bridge/studio-wasm64-studio-bootstrap")
        .then(({ ensureStudioWasm64SuiteBootstrapped }) => {
          if (!cancelled) void ensureStudioWasm64SuiteBootstrapped();
        })
        .catch(() => undefined);
    };
    if (typeof window !== "undefined") {
      window.addEventListener("pointerdown", boot, { passive: true, once: true });
    }
    if (idleWin && typeof idleWin.requestIdleCallback === "function") {
      idleId = idleWin.requestIdleCallback(boot, { timeout: 4_000 });
    } else {
      timerId = setTimeout(boot, 4_000);
    }
    return () => {
      cancelled = true;
      clearScheduled();
    };
  }, [s.workMode]);
  useEffect(() => {
    if (s.tool === "draw" && s.drawMode === "eraser") {
      flushRegisteredStudioPendingStrokeCommits(s.pagesHistoryRef);
    }
  }, [s.tool, s.drawMode, s.pagesHistoryRef]);
  const manuscriptColorCheck = useManuscriptColorCheck(canvasOnlyMode || Boolean(s.mobileSheet));
  const drawingPresentation = clarity?.presentation ?? "integrated";
  const drawingAppPresentation = drawingPresentation === "app";
  const hybridDccDialogVisible = s.hybridDccRouteRequested || s.hybridDccOpen;
  const hasOpenDialogs = Boolean(
    (s.quickAccessPaletteOpen && s.quickAccessState && s.quickAccessIntegration)
    || s.quickComicOpen || s.sceneSnapshotOpen || s.animaticTimelineOpen
    || s.productionBibleOpen || hybridDccDialogVisible || s.assetRightsAuditOpen
    || s.pendingInterchangeImport,
  );
  const isTablet = useIsTablet();
  const tabletShell = useStudioClarityTabletShell();
  const clarityTablet = Boolean(clarity?.active && tabletShell);
  const clarityPenPromptMounted = Boolean(clarity?.available && tabletShell);
  const clarityMobileChrome = Boolean(clarity?.active && isMobile && !isTablet);
  const clarityActive = Boolean(clarity?.active);
  const clarityPanel = clarityActive ? clarity?.panel ?? null : null;
  const inspectorDockSide = useStudioInspectorDockSide();
  useLayoutEffect(() => {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    const setAttr = (name: string, value: string | null) => {
      if (value) root.setAttribute(name, value);
      else root.removeAttribute(name);
    };
    setAttr("data-studio-clarity-panel", clarityPanel);
    setAttr("data-studio-clarity-mobile", clarityMobileChrome ? "true" : null);
    setAttr("data-studio-clarity-tablet", clarityTablet ? "true" : null);
    setAttr("data-studio-shell-inspector-dock", inspectorDockSide);
    return () => {
      root.removeAttribute("data-studio-clarity-panel");
      root.removeAttribute("data-studio-clarity-mobile");
      root.removeAttribute("data-studio-clarity-tablet");
      root.removeAttribute("data-studio-shell-inspector-dock");
    };
  }, [clarityPanel, clarityMobileChrome, clarityTablet, inspectorDockSide]);
  const { budget: studioCanvasBudget } = useStudioCanvasBudget({
    isMobile: Boolean(clarityMobileChrome),
    leftPanelOpen: Boolean(s.visibleLeftPanelOpen),
    rightPanelOpen: Boolean(s.visibleRightPanelOpen),
    densityMode: uiDensityMode ?? "simple",
    contextRowRequested: uiDensityMode !== "focus",
  });
  const legacyPagePigment = useMemo(
    () => hasVisibleLegacyMixboxStrokes(s.elements, s.groups),
    [s.elements, s.groups],
  );
  const masterElements = s.master.elements;
  const legacyMasterPigment = useMemo(
    () => !s.masterEditMode && !s.activePage.hideMaster && hasVisibleLegacyMixboxStrokes(masterElements, []),
    [s.masterEditMode, s.activePage.hideMaster, masterElements],
  );
  const pageOwnerKey = useMemo(
    () => JSON.stringify([studioAuthUserId, effectiveWorkId, s.saveIntentScope, s.currentPageId]),
    [studioAuthUserId, effectiveWorkId, s.saveIntentScope, s.currentPageId],
  );
  const modelBridge = useStudioGenerated3dHostBridge(
    pageOwnerKey, studioAuthUserId ?? null, s.admittedBg3dOpen, !s.masterEditMode && s.currentPageId === activePage.id, s.menu === "aiAssist",
  );
  const workColorScopeId = JSON.stringify([s.studioAuthUserId, s.effectiveWorkId ?? s.workId ?? null, s.saveIntentScope]);
  const selectedBubble = s.selected?.type === "bubble"
    && (s.marqueeIds.length === 0 || (s.marqueeIds.length === 1 && s.marqueeIds[0] === s.selected.id))
    ? s.selected
    : null;
  const bubbleMutationLocked = Boolean(s.selectedContentMutationLocked || s.timelapseCapturing);
  const selectedBubbleId = selectedBubble?.id ?? null;
  const selectedBubbleText = selectedBubble?.text ?? null;
  const selectedBubbleFontSize = selectedBubble?.fontSize ?? 24;
  const selectedBubbleTextAlign = selectedBubble?.align ?? "center";
  const selectedBubbleTail = selectedBubble?.tail ?? "left";
  const selectedBubbleTailDirection = selectedBubble?.tailDirection ?? "bottom";
  const selectedBubbleTailXRatio = selectedBubble?.tailXRatio ?? 0.35;
  const selectedBubbleTailSupported = selectedBubble !== null
    && selectedBubble.variant !== "shout"
    && selectedBubble.variant !== "angry"
    && selectedBubble.variant !== "box"
    && selectedBubble.variant !== "heart"
    && selectedBubble.variant !== "system"
    && !(Array.isArray(selectedBubble.customShapePoints) && selectedBubble.customShapePoints.length >= 6);
  const colorWorkspaceSelectionKey = useMemo(
    () => JSON.stringify([s.selectedId, s.marqueeIds, s.tool, s.layerMaskPaintActive]),
    [s.selectedId, s.marqueeIds, s.tool, s.layerMaskPaintActive],
  );
  const colorWorkspaceSessionRef = useRef(s);
  useLayoutEffect(() => { colorWorkspaceSessionRef.current = s; });
  const toggleBubbleReadingOrder = useCallback(() => {
    setBubbleReadingOrderOpen((prev) => !prev);
  }, []);
  const getBubbleOverlayHostRect = useCallback(() => {
    const host = colorWorkspaceSessionRef.current.zoomHostRef.current;
    return host?.isConnected ? host.getBoundingClientRect() : null;
  }, []);
  const getBubbleOverlayViewportRect = useCallback(() => {
    const viewport = colorWorkspaceSessionRef.current.wrapRef.current;
    return viewport?.isConnected ? viewport.getBoundingClientRect() : null;
  }, []);
  const focusActiveTool = resolveStudioFocusActiveTool(s);
  const focusDrawingBlocked = studioFocusDrawingBlocked(s);
  const focusQuickControlsOwnerValue = useMemo(() => ({
    drawingTools: {
      activeTool: focusActiveTool,
      blocked: focusDrawingBlocked,
      eraser: {
        intersection: s.eraseToIntersection,
        setIntersection: (enabled: boolean) => {
          const current = colorWorkspaceSessionRef.current;
          if (studioFocusDrawingBlocked(current) || resolveStudioFocusActiveTool(current) !== "eraser") return;
          current.setEraseToIntersection(enabled);
        },
      },
      select: (mode: "pen" | "eraser") => {
        const current = colorWorkspaceSessionRef.current;
        if (!studioFocusDrawingBlocked(current)) current.activatePrimaryCanvasTool("draw", mode);
      },
    },
    color: s.color,
    strokeWidth: s.studioOptionsBarsDrawModel.strokeWidth,
    setColor: (hex: string) => colorWorkspaceSessionRef.current.studioOptionsBarsHandlers.setColor(hex),
    setStrokeWidth: (width: number) => colorWorkspaceSessionRef.current.studioOptionsBarsHandlers.setStrokeWidth(width),
    addBubble: (variant: "speech" | "thought" | "shout") => colorWorkspaceSessionRef.current.addBubble(variant, undefined, true),
    bubbleInlineState: selectedBubbleId !== null && selectedBubbleText !== null
      ? {
        text: selectedBubbleText,
        fontSize: selectedBubbleFontSize,
        textAlign: selectedBubbleTextAlign,
        tail: selectedBubbleTail,
        tailDirection: selectedBubbleTailDirection,
        tailXRatio: selectedBubbleTailXRatio,
        tailSupported: selectedBubbleTailSupported,
      }
      : undefined,
    onChangeBubbleInline: selectedBubbleId !== null && !bubbleMutationLocked
      ? (patch: StudioBubbleInlinePatch) => {
        const cur = colorWorkspaceSessionRef.current;
        const target = cur.selected?.type === "bubble" && cur.selected.id === selectedBubbleId
          ? cur.selected
          : null;
        if (!target || cur.selectedContentMutationLocked || cur.timelapseCapturing) return;
        const tailChanged = patch.tail !== undefined
          || patch.tailDirection !== undefined
          || patch.tailXRatio !== undefined;
        const nextPatch = {
          ...(patch.text !== undefined ? { text: patch.text } : {}),
          ...(patch.fontSize !== undefined ? { fontSize: patch.fontSize } : {}),
          ...(patch.textAlign !== undefined ? { align: patch.textAlign } : {}),
          ...(patch.tail !== undefined ? { tail: patch.tail } : {}),
          ...(patch.tailDirection !== undefined ? { tailDirection: patch.tailDirection } : {}),
          ...(patch.tailXRatio !== undefined ? { tailXRatio: patch.tailXRatio } : {}),
          ...(tailChanged && target.tailAnchorId !== undefined ? { tailAnchorId: undefined } : {}),
          ...(tailChanged && target.tailAnchorPoint !== undefined ? { tailAnchorPoint: undefined } : {}),
        };
        if (Object.keys(nextPatch).length > 0) {
          cur.patchEl(target.id, nextPatch);
        }
      }
      : undefined,
    bubbleReadingOrderOpen,
    onToggleBubbleReadingOrder: toggleBubbleReadingOrder,
  }), [
    focusActiveTool,
    focusDrawingBlocked,
    s.eraseToIntersection,
    s.color,
    s.studioOptionsBarsDrawModel.strokeWidth,
    selectedBubbleId,
    selectedBubbleText,
    selectedBubbleFontSize,
    selectedBubbleTextAlign,
    selectedBubbleTail,
    selectedBubbleTailDirection,
    selectedBubbleTailXRatio,
    selectedBubbleTailSupported,
    bubbleMutationLocked,
    bubbleReadingOrderOpen,
    toggleBubbleReadingOrder,
  ]);
  const focusQuickControlsHandleRef = useRef<StudioFocusQuickControlsOwnerHandle | null>(null);
  useLayoutEffect(() => {
    const handle = focusQuickControlsHandleRef.current;
    if (handle) handle.update(focusQuickControlsOwnerValue);
    else focusQuickControlsHandleRef.current = mountStudioFocusQuickControlsOwner(focusQuickControlsOwnerValue);
  }, [focusQuickControlsOwnerValue]);
  useLayoutEffect(() => () => {
    focusQuickControlsHandleRef.current?.dispose();
    focusQuickControlsHandleRef.current = null;
  }, []);
  const handleColorWorkspacePinnedChange = useCallback((pinned: boolean) => {
    const cur = colorWorkspaceSessionRef.current;
    cur.studioLeftToolRailHandlers.commitAppSettings({ ...cur.appSettings, general: { ...cur.appSettings.general, colorPanelPinned: pinned } });
  }, []);
  const handleColorWorkspaceRevealDock = useCallback(() => {
    colorWorkspaceSessionRef.current.setRightPanelOpenWithOverride(true);
  }, []);
  const handleColorWorkspaceBeforePopupOpen = useCallback(() => {
    const cur = colorWorkspaceSessionRef.current;
    if (cur.isMobile) { cur.setMobileSheet(null); cur.setMenu(null); }
  }, []);
  const colorPanelPinned = s.appSettings.general.colorPanelPinned === true;
  const colorWorkspaceValue = useMemo(() => ({
    ownerKey: pageOwnerKey,
    workId: workColorScopeId,
    selectionKey: colorWorkspaceSelectionKey,
    primary: s.color,
    secondary: s.studioOptionsBarsDrawModel.secondaryColor,
    elements: s.elements,
    pinned: colorPanelPinned,
    isMobile: s.isMobile,
    onPrimaryChange: s.studioOptionsBarsHandlers.setColor,
    onSecondaryChange: s.studioOptionsBarsHandlers.setSecondaryColor,
    onPinnedChange: handleColorWorkspacePinnedChange,
    onRevealDock: handleColorWorkspaceRevealDock,
    onBeforePopupOpen: handleColorWorkspaceBeforePopupOpen,
    onRequestSample: s.studioInspectorAsideHandlers.requestInspectorColorSample,
    manuscriptColorCheck,
  }), [
    pageOwnerKey,
    workColorScopeId,
    colorWorkspaceSelectionKey,
    s.color,
    s.studioOptionsBarsDrawModel.secondaryColor,
    s.elements,
    colorPanelPinned,
    s.isMobile,
    s.studioOptionsBarsHandlers.setColor,
    s.studioOptionsBarsHandlers.setSecondaryColor,
    handleColorWorkspacePinnedChange,
    handleColorWorkspaceRevealDock,
    handleColorWorkspaceBeforePopupOpen,
    s.studioInspectorAsideHandlers.requestInspectorColorSample,
    manuscriptColorCheck,
  ]);

  return (
    <StudioScopedWriteAuthorityContext.Provider value={s.scopedWriteRuntime?.authority ?? null}>
    <StudioLiveCollaborationProvider
      workId={effectiveWorkId}
      participant={studioLiveParticipant}
      currentPageId={activePage.id}
      currentTool={tool}
      outboxScope={studioAuthUserId}
      transportFactory={studioLiveTransportFactory}
      serverRequired={Boolean(studioLiveParticipant && requiresStudioLiveServer)}
      onRoomChange={handleStudioLiveRoomChange}
      onCrdtDocumentChange={handleStudioCrdtDocumentChange}
      onEditSafetyChange={handleStudioLiveEditSafetyChange}
      onAuthoritativeSaveBarrierChange={handleStudioCrdtAuthoritativeSaveBarrierChange}
    >
    <StudioGeneratedModelContext.Provider value={modelBridge}>
    <StudioColorWorkspaceProvider value={colorWorkspaceValue}>
    <StudioToolHintPreferencesProvider
      mode={appSettings.general.toolHintMode}
      touchHoldDelayMs={appSettings.touch.toolHintHoldMs}
      reduceMotion={appSettings.other.reduceMotion}
    >
    <div
      id="studio-app-shell"
      ref={studioRootRef}
      data-studio-mobile-immersive={mobileImmersive ? "true" : "false"}
      data-studio-ui-density={uiDensityMode}
      data-studio-chrome-compact={studioCanvasBudget.compactContextRow ? "true" : undefined}
      data-studio-inspector-mode={studioCanvasBudget.inspectorMode}
      data-studio-context-aux={studioUiDensityAllows(uiDensityMode, "context-aux") ? "inline" : "popover"}
      data-studio-workflow-stages={studioUiDensityAllows(uiDensityMode, "workflow-stages") ? "true" : "false"}
      data-studio-drawing-clarity={clarity?.active ? "true" : undefined}
      data-studio-drawing-clarity-panel={clarity?.active ? clarity.panel ?? undefined : undefined}
      data-studio-drawing-clarity-mobile={clarityMobileChrome ? "true" : undefined}
      data-studio-drawing-clarity-tablet={clarityTablet ? "true" : undefined}
      data-studio-shell-inspector-dock={inspectorDockSide}
      data-studio-work-mode={workMode ?? "all"}
      data-studio-workspace-layout-source={s.studioDrawingClarityBaseline?.source}
      data-studio-drawing-presentation={drawingPresentation}
      data-studio-tool-hint-mode={appSettings.general.toolHintMode}
      data-studio-reduce-motion={appSettings.other.reduceMotion ? "true" : "false"}
      data-studio-device-kind={isMobile ? "mobile" : "desktop"}
      data-studio-editor="true"
      data-studio-app-shell="true"
      data-studio-ui-preferences-ready={
        s.uiBooleanPreferencesReady === undefined
          ? undefined
          : s.uiBooleanPreferencesReady
            ? "true"
            : "false"
      }
      data-studio-watermark-persistence={watermarkPreferenceSnapshot.state}
      data-studio-history-entry-count={pagesHistory.length}
      data-studio-history-undo-depth={pagesHi}
      data-studio-history-last-measured-retained-bytes={
        studioHistoryRetention.lastMeasuredRetainedBytes
      }
      data-studio-history-last-measured-budget-bytes={
        studioHistoryRetention.lastMeasuredBudgetBytes
      }
      data-studio-history-last-measured-entry-bytes={
        studioHistoryRetention.lastMeasuredEntryBytes
      }
      data-studio-history-budget-evicted-steps={
        studioHistoryRetention.totalBudgetEvictedSteps
      }
      data-studio-history-total-appends={studioHistoryRetention.totalAppends}
      data-studio-rejected-stroke-count={rejectedStrokeCount ?? 0}
      className={cn(
        "flex min-h-0 flex-col bg-canvas text-fg",
        !maximized && !canvasOnlyMode && !mobileImmersive &&
          "h-[100dvh] max-h-[100dvh] overflow-hidden",
        isFullscreen && "bg-canvas",
        drawingAppPresentation && "isolate",
        maximized && !isMobile && !mobileImmersive &&
          "fixed inset-0 z-[60] overflow-y-auto bg-canvas",
        canvasOnlyMode &&
          "fixed inset-0 z-[70] h-[100dvh] overflow-hidden overscroll-none bg-canvas",
        mobileImmersive &&
          "fixed inset-0 z-[75] h-[100dvh] overflow-hidden overscroll-none bg-canvas"
      )}
      style={
        mobileImmersive
          ? {
              paddingTop: "calc(env(safe-area-inset-top, 0px) + var(--studio-focus-toolbar-height, 0px))",
              paddingLeft: "env(safe-area-inset-left)",
              paddingRight: "env(safe-area-inset-right)",
            }
          : undefined
      }
    >
      <StudioAppliedFilterPresentation
        scope={JSON.stringify([s.studioAuthUserId, s.saveIntentScope?.documentKey, s.effectiveWorkId, s.currentPageId])}
        selected={s.selectedId ? s.elementById.get(s.selectedId) : undefined}
      >
      {drawingAppPresentation ? (
        !canvasOnlyMode && !mobileImmersive ? (
          <Suspense fallback={null}><StudioDrawingAppBar session={s} /></Suspense>
        ) : null
      ) : (
        <StudioWorkspaceNavigator />
      )}
      <Suspense fallback={null}>
        <StudioCuttoonEditorHosts {...s} />
      </Suspense>
      {legacyPagePigment || legacyMasterPigment ? <div
        data-studio-legacy-pigment-notice="true"
        className={cn("min-w-0 shrink-0", mobileImmersive && !canvasOnlyMode &&
          "relative max-lg:z-[31] max-lg:mt-[var(--studio-immersive-menubar-block,4.25rem)]")}
      >
        <Suspense fallback={null}>
          <StudioLegacyPigmentStrokeMigration session={s} />
        </Suspense>
      </div> : null}
      {hasOpenDialogs && (
        <Suspense fallback={hybridDccDialogVisible ? (
          <StudioHybridDccRouteColdEntryCover
            label={bt("전문 3D 제작 도구를 여는 중이에요.", "Opening the professional 3D creation tools.")}
            detail={bt("원고에 변경을 적용하지 않고 작업 화면을 불러와요.", "Loading the workspace without modifying the manuscript.")}
            onClose={() => s.setHybridDccOpen(false)}
          />
        ) : (
          <div role="status" className="pointer-events-none fixed right-3 top-16 z-[70] rounded-lg border border-line bg-panel px-3 py-2 text-xs font-semibold text-fg shadow-lg">
            {bt("작업 화면을 여는 중이에요.", "Opening the workspace.")}
          </div>
        )}>
          <LazyStudioCuttoonEditorDialogs {...s} />
        </Suspense>
      )}
      {s.pendingBrushDelete ? (
        <Suspense fallback={null}>
          <StudioBrushDeleteUndoNotice {...s} />
        </Suspense>
      ) : null}
      <Container
        size="wide"
        className={cn(
          "flex min-h-0 flex-1 flex-col !max-w-none !px-0 py-0",
          (isFullscreen || maximized) && "min-h-0"
        )}
      >
        <StudioCuttoonEditorChrome {...s} error={visibleError} />
        {s.saveSyncStore ? (
          <Suspense fallback={null}>
            <StudioSaveStatusChromeMount
              store={s.saveSyncStore}
              onRequestSaveFlush={s.requestSaveFlush}
              onDownloadLocalBackup={() => { void s.studioMenubarContentHandlers.handleExportProject(); }}
              publishSuggestion={s.workMode === "finish" ? {
                // 1회성 기억의 단위는 문서(오토세이브 키)다 — 문서가 바뀌면 새 첫 게시 흐름으로 본다.
                scope: s.saveIntentScope?.documentKey ?? s.effectiveWorkId ?? s.workId ?? "new-work",
                cutCount: s.activePage?.elements?.length ?? 0,
                alreadyPublished: s.loadedWork?.status === "published",
                // "게시 준비 확인하기"의 도착지는 호스트의 게시 사전검사(게시 센터)다.
                onCheckPublishReady: () => s.setPublishPreflightOpen(true),
              } : undefined}
            />
          </Suspense>
        ) : null}
        <Suspense fallback={null}>
        <StudioDraftSaveCenter
          key={JSON.stringify([s.saveIntentScope, s.effectiveWorkId ?? s.workId ?? "new-work"])}
          saveIntentScope={s.saveIntentScope}
          offlineSceneNotice={s.offlineSceneNotice}
          onDismissOfflineSceneNotice={s.dismissOfflineSceneNotice}
          saving={s.saving}
          workId={s.workId}
          workHydrated={s.workHydrated}
          workHydrationFailed={s.workHydrationFailed}
          offlinePreviewPhase={offlinePreviewPhase}
          pendingSaveIntent={s.pendingSaveIntent}
          loadedWork={s.loadedWork}
          sharedDocument={s.sharedDocument}
          localCheckpointCount={s.checkpoints?.length ?? 0}
          serverCurrentRevision={s.serverCurrentRevision}
          serverRevisions={s.serverRevisions}
          serverRevisionLoading={s.serverRevisionLoading}
          serverRevisionError={s.serverRevisionError}
          autosaveDocumentLeadership={s.autosaveDocumentLeadership}
          collaborationOperationSyncPending={s.collaborationOperationSyncPending}
          collaborationDocumentLocked={s.collaborationDocumentLocked}
          error={visibleError}
          mobileImmersive={s.mobileImmersive}
          canvasOnlyMode={s.canvasOnlyMode}
          onSaveDraft={() => s.studioMenubarContentHandlers.handleSave("draft")}
          onContinuePendingSave={() => s.onContinuePendingSave()}
          onOpenVersions={() => s.setCheckpointPanelOpen(true)}
          onExportBackup={() => s.studioMenubarContentHandlers.handleExportProject()}
        />
        </Suspense>
        {s.scopedWriteRuntime ? (
          <Suspense fallback={null}>
            <StudioScopedWriteTargetPicker runtime={s.scopedWriteRuntime} currentPageId={s.currentPageId} onPage={s.setCurrentPageId} onLayer={s.onScopedWriteLayer} onDraw={() => { s.activatePrimaryCanvasTool("draw", "pen"); }} />
          </Suspense>
        ) : null}
        <StudioOfflineOwnerPreviewVisibility.Provider value={setPreviewDisplay}>
          <StudioCuttoonEditorWorkspace {...s} />
        </StudioOfflineOwnerPreviewVisibility.Provider>
        {s.contextMenu.visible && <Suspense fallback={null}>
          <StudioCuttoonEditorContextMenu {...s} onRefreshLinkedCuts={(documentId, scope = "appearance") => {
            if (!cutRefresh && s.currentPageIdRef.current === s.activePage.id) {
              setCutRefresh({ documentId, scope, page: s.activePage, ticket: s.captureStudioMutationTicket() });
            }
          }} />
        </Suspense>}
        {cutRefresh && <Suspense fallback={null}>
          <StudioCharacterCutRefreshRunner request={cutRefresh} session={s} onClose={() => setCutRefresh(null)} />
        </Suspense>}
      </Container>
    {canvasOnlyMode ? (
      <div className="pointer-events-none fixed left-[env(safe-area-inset-left)] right-[env(safe-area-inset-right)] top-[max(0.5rem,env(safe-area-inset-top))] z-[80] flex flex-wrap justify-center gap-2 px-2">
        <button
          type="button"
          onClick={() => setCanvasOnlyMode(false)}
          data-studio-canvas-only-restore="true"
          className="pointer-events-auto inline-flex min-h-11 min-w-11 items-center gap-2 rounded-lg border border-line bg-panel px-3 text-xs font-semibold text-fg shadow-[var(--elevation-2)] transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <Maximize2
            size={STUDIO_ICON_SIZE.context}
            strokeWidth={STUDIO_ICON_STROKE}
            aria-hidden
            className={studioChromeIconClass({ tone: "accent" })}
          />
          {bt("도구막대 복원", "Show toolbars")}
          <kbd className="hidden rounded border border-line bg-card px-1.5 py-0.5 text-xs font-medium text-fg-3 lg:inline">Esc</kbd>
        </button>
      </div>
    ) : null}
    <StudioHelpCenterHost />
    {/* 펜 질문은 태블릿 셸이면 캔버스만 보기로 시작해도 묻는다(캔버스만 보기에서는 clarity가 꺼져 셸 속성이 빠진다). 묻기만 한다. */}
    {clarityPenPromptMounted ? <Suspense fallback={null}><StudioDrawingTabletPenPrompt rootRef={studioRootRef} oneFingerDrag={appSettings.touch.oneFingerDrag}
      onUseFingerPan={() => s.studioLeftToolRailHandlers.commitAppSettings({ ...appSettings, touch: { ...appSettings.touch, oneFingerDrag: "pan" } })} /></Suspense> : null}
    <Suspense fallback={null}>
      <StudioErgonomicsRuntimeHost
        studioRootRef={studioRootRef}
        workMode={workMode}
        tool={tool}
        drawMode={s.drawMode}
        eyedropperActive={s.eyedropperActive}
        colorWheelOpen={s.colorWheelOpen}
        colorRangePickActive={s.colorRangePickActive}
        pageGradePanelOpen={s.pageGradePanelOpen}
        advancedFillActive={s.advancedFillActive}
        wetMixActive={s.wetMixActive}
        dodgeBurnActive={s.dodgeBurnActive}
        isExporting={s.isExporting}
        exportMenuOpen={s.exportMenuOpen}
        colorBlindPreview={s.colorBlindPreview}
        activeMenu={s.menu}
        canvasOnlyMode={canvasOnlyMode}
        reduceMotion={appSettings.other.reduceMotion}
      />
    </Suspense>
      </StudioAppliedFilterPresentation>
    </div>
    {manuscriptColorCheck.open ? (
      <Suspense fallback={null}>
        <StudioManuscriptColorCheck
          session={s} triggerRef={manuscriptColorCheck.triggerRef} onClose={() => manuscriptColorCheck.setOpen(false)}
        />
      </Suspense>
    ) : null}
    {bubbleReadingOrderOpen && !s.isExporting ? (
      <Suspense fallback={null}>
        <StudioBubbleReadingOrderOverlay
          elements={s.elements}
          groups={s.groups}
          localHiddenElementIds={s.localHiddenElementIds}
          documentWidth={studioPageCanvasWidth(s.activePage)}
          documentHeight={s.canvasH}
          canvasFlipH={s.canvasFlipH}
          canvasRotation={s.canvasRotation}
          scale={s.effScale}
          getHostRect={getBubbleOverlayHostRect}
          getViewportRect={getBubbleOverlayViewportRect}
        />
      </Suspense>
    ) : null}
    </StudioToolHintPreferencesProvider>
    </StudioColorWorkspaceProvider>
    </StudioGeneratedModelContext.Provider>
    </StudioLiveCollaborationProvider>
    </StudioScopedWriteAuthorityContext.Provider>
  );
}
