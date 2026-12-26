import { memo, Suspense, useCallback, useId, useLayoutEffect } from "react";
import { markStudioLayerCompCaptureViewRendered, useStudioLayerCompCaptureView } from "../layer/studio-layer-comp-capture-view";
import { StudioDocumentViewAreaGuide } from "../studio-page-lazy-ui";
import { useStudioDocumentGuide } from "../reader-preview/StudioDocumentGuideContext";

import { studioPageCanvasWidth } from "./studio-page-canvas-size";
import { studioUiDensityAllows } from "../studio-ui-density";
import { studioSelectionCommandsInOptionRow, useStudioDrawingClarity } from "../studio-cuttoon-editor/StudioDrawingClarityContext";
import { StudioColorBlindFilterDefs } from "../color/StudioColorBlindPreview";
import { studioBrushDisplayName } from "../brush/studio-brush-discovery";
import { studioEraserDisplayName } from "../brush/studio-eraser-presets";
import { useStudioSurfaceDrawMode } from "../brush/studio-transparent-color-store";

import { StudioCanvasInputNotice } from "./StudioCanvasInputNotice";
import { bindStudioCanvasContextRecovery } from "./studio-canvas-context-recovery";
import { studioCanvasInputBusy } from "./studio-canvas-input-status";
import { StudioCinematicCanvasWelcome } from "./StudioCinematicCanvasWelcome";
import { shouldShowStudioCinematicCanvasWelcome } from "./studio-cinematic-canvas-welcome-visibility";
import { useStudioCanvasViewportInteraction } from "./studio-canvas-viewport-interaction";
import { useStudioCanvasViewportLiveSurfaces } from "./studio-canvas-viewport-live-surfaces";
import { useStudioCanvasEyedropperSurface } from "../drawing/useStudioCanvasEyedropperSurface";
import { useStudioCanvasAutoScale } from "./use-studio-canvas-auto-scale";
import { studioCanvasWheelAriaLabel } from "./studio-canvas-wheel-aria-label";
import { useStudioHandNavigation } from "./useStudioHandNavigation";
import { useStudioHandShortcutController } from "./useStudioHandShortcutController";
import { renderStudioCanvasStageHud } from "./StudioCanvasStageHud";
import { renderStudioCanvasStickyBanners } from "./StudioCanvasStickyBanners";
import { StudioCanvasViewportHudOverlays } from "./StudioCanvasViewportHudOverlays";
import { StudioCanvasViewportStageHost } from "./StudioCanvasViewportStageHost";
import type {
  StudioCanvasViewportHandlers,
  StudioCanvasViewportProps,
  StudioHokusaiLiveOverlaySurfaceBinding,
  StudioLivingInkOverlaySurfaceBinding,
} from "./StudioCanvasViewportTypes";
import { StudioViewInspectorHud } from "./StudioViewInspectorHud";
import { StudioCanvasFeedbackLayer } from "./StudioCanvasFeedbackLayer";

import { cn } from "@/shared/lib/utils";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const StudioCanvasStatusRail = lazyRetry(
  () => import("./StudioCanvasStatusRail").then((module) => ({ default: module.StudioCanvasStatusRail })),
  "StudioCanvasStatusRail",
);

export {
  type StudioCanvasViewportHandlers,
  type StudioCanvasViewportProps,
  type StudioHokusaiLiveOverlaySurfaceBinding,
  type StudioLivingInkOverlaySurfaceBinding,
};


export const StudioCanvasViewport = memo(function StudioCanvasViewport({
  zoomHostRef,
  ...rest
}: StudioCanvasViewportProps) {
  const bt = useBilingual("studio.canvasSummary");
  const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) => formatI18nTemplate(bt(ko, en), values);
  const capture = useStudioLayerCompCaptureView(rest.activePage);
  const view = rest.isExporting && !rest.masterEditMode ? capture : null;
  const props: StudioCanvasViewportProps = {
    zoomHostRef, ...rest,
    ...(view ? {
      activePage: view.page, groups: view.page.groups ?? [],
      elementById: new Map([...rest.elementById, ...rest.elements.map(element => [element.id, element] as const)]),
    } : {}),
  };
  useLayoutEffect(() => view ? markStudioLayerCompCaptureViewRendered(view) : undefined, [view]);
  const canvasW = studioPageCanvasWidth(props.activePage);
  const documentGuide = useStudioDocumentGuide();
  useStudioCanvasAutoScale({
    wrapRef: props.wrapRef,
    documentWidth: props.canvasRotation === 90 || props.canvasRotation === 270 ? props.canvasH : canvasW,
    maximumScale: props.autoFitMaximumScale,
    setScale: props.setScale,
  });
  const clarity = useStudioDrawingClarity();
  const inputNoticeId = useId();
  const existingSourceNotice = props.sourceHydrationPending || props.collaborationDocumentUnavailable;
  const { wrapRef: canvasViewportRef, stageRef } = props;
  useLayoutEffect(() => {
    const viewport = canvasViewportRef.current;
    if (!viewport) return;
    return bindStudioCanvasContextRecovery(viewport, () => stageRef.current);
  }, [canvasViewportRef, stageRef]);
  const zoomHostNodeRef = zoomHostRef;
  const surfaceDrawMode = useStudioSurfaceDrawMode(props.tool, props.drawMode);
  const live = useStudioCanvasViewportLiveSurfaces({ ...props, drawMode: surfaceDrawMode });
  useStudioCanvasEyedropperSurface(props, live);
  /**
   * Ref identity, not memoisation.
   *
   * This callback used to be written inline in the JSX below. It closes over `live`, which is a
   * fresh object every render, so the compiler could not hold it stable — React therefore
   * detached and re-attached the ref on every commit. The callback writes React state
   * (`setPixiMountParent`), and a detach passes `null` while the following attach passes the
   * node, so the two calls are never the identical-value bail-out: each commit scheduled two more
   * renders, which detached the ref again. Drawing a stroke re-renders this viewport per pointer
   * frame, so the loop reached React's nested-update limit within one stroke and error #185 took
   * the whole editor down through the app error boundary — silently in production, because both
   * boundaries only logged under import.meta.env.DEV.
   *
   * `setPixiMountParent` is a useState setter and `zoomHostNodeRef` is a ref, so both are stable
   * for the life of the component: with an empty dependency list this ref is attached once and
   * detached once, which is the contract a ref callback is supposed to have.
   */
  const { setPixiMountParent } = live;
  const bindZoomHost = useCallback(
    (node: HTMLDivElement | null) => {
      zoomHostNodeRef.current = node;
      setPixiMountParent(node);
    },
    [setPixiMountParent, zoomHostNodeRef]
  );
  const interaction = useStudioCanvasViewportInteraction(props);
  const {
    activeCatalogBrushName,
    activePage,
    activePageIndex,
    advancedFillActive,
    advancedFillBusy,
    advancedFillPreview,
    appSettings,
    appSettingsPersistenceState,
    autosaveDocumentLeadership,
    autosaveLiveJam,
    autosaveRestoreBlockedReason,
    brushOpacity,
    canvasFlipH,
    canvasOnlyMode,
    canvasStartGuideReady,
    canvasRotation,
    closeViewToolWithFocus,
    collaborationDocumentUnavailable,
    joinedStudioLiveJam,
    commentPinArmed,
    drawMode,
    drawShape,
    effScale,
    elements,
    followingStudioSessionId,
    hasAutosave,
    isMobile,
    isSpacePressed,
    liveDrawPressureStore,
    mobileImmersive,
    navigate,
    pageSequenceOpen,
    pages,
    pressureCurve,
    quickShapeActive,
    remixId,
    scale,
    selected,
    setCanvasOnlyMode,
    setFollowingStudioSessionId,
    setPageSequenceOpen,
    setSelectedId,
    setTeamPanelOpen,
    setTool,
    setZoom,
    setZoomLocked,
    shapeFill,
    sourceHydrationPending,
    stabilizer,
    stabilizerMode,
    strokeWidth,
    studioCrdtOperationSyncReady,
    symmetryType,
    tool,
    uiDensityMode,
    viewTool,
    viewTransformSuppressed,
    workHydrationFailed,
    workHydrationError,
    onRetrySourceHydration,
    workHydrationUnsupportedFormat,
    workId,
    wrapRef,
    zoom,
    zoomLocked,
    stableHandlers,
  } = props;
  const {
    alignSelected,
    applyAdvancedFillPreview,
    cancelAdvancedFillPreview,
    clearAutosave,
    dismissQuickStart,
    clearCanvasSelection,
    commitAppSettings,
    commitPages,
    downloadAutosaveBackup,
    duplicateSelected,
    enterCanvasOnlyMode,
    fitCanvasToViewport,
    fitCanvasToWidth,
    flipSelected,
    groupSelectedElements,
    mergeSelectedBubbles,
    mergeSelectedCuts,
    openFeatureTutorial,
    removeSelected,
    reorderSelectedElements,
    resetView,
    restoreAutosave,
    rotateCanvasView,
    setActualPixelView,
    setCurrentPageId,
    setStudioUiDensity,
    stopStudioCommentPlacementSession,
    toggleAdvancedFill,
    toggleHorizontalCanvasView,
    toggleSelectedElementsLocked,
    ungroupSelectedElements,
    zoomToSelection,
    onWrapDragLeave,
    onWrapDragOver,
    onWrapDrop,
  } = stableHandlers;
  const {
    activeCanvasGroupName,
    alignmentSelectionDisabledReason,
    canvasSelectionEls,
    completeSelectionGroup,
    eraserPresetActive,
    groupSelectionDisabledReason,
    selectionLockState,
    selectionMutationDisabledReason,
    showBubbleMerge,
    showCutMerge,
    bubbleMergeReason,
    t,
    toggleWheelCanvasMode,
    viewportCursorClassName,
    viewBusyReason,
    zoomInAtLimit,
    zoomInUnavailableReason,
    zoomOutAtLimit,
    zoomOutUnavailableReason,
  } = interaction;
  const togglePersistentHandTool = useCallback(() => {
    setTool((currentTool) => (currentTool === "hand" ? "select" : "hand"));
  }, [setTool]);

  useStudioHandShortcutController({
    appSettings,
    settingsReady: appSettingsPersistenceState !== "loading",
    commitAppSettings,
    onToggleHandTool: togglePersistentHandTool,
  });
  const viewportMenuAvailable = !props.canvasInteractionBlocked && !props.hardCanvasInteractionBlock
    && !sourceHydrationPending && !workHydrationFailed && !collaborationDocumentUnavailable && !commentPinArmed;
  useStudioHandNavigation({
    viewportRef: wrapRef,
    handToolActive: tool === "hand",
    temporaryHandActive: isSpacePressed,
    middleButtonAction: appSettings.mouse.middleButton,
    rightButtonAction: appSettings.mouse.rightButton,
    touchOneFingerMode: appSettings.touch.oneFingerDrag,
    openViewportMenu: viewportMenuAvailable ? (x, y, source) => {
      stableHandlers.setContextMenu({ visible: true, x, y, elId: source === "keyboard" ? selected?.id ?? null : null });
    } : undefined,
  });

  const handAriaShortcuts = [
    appSettings.shortcuts["tool-hand"],
    "Space",
    "ArrowUp",
    "ArrowDown",
    "ArrowLeft",
    "ArrowRight",
    "Shift+F10",
    "ContextMenu",
  ]
    .filter(Boolean)
    .join(" ");
  const canvasLiveSummaryId = useId();
  const shownBrushName = studioEraserDisplayName(props.brush, studioBrushDisplayName(props.brush, activeCatalogBrushName, bt), bt) ?? activeCatalogBrushName;
  const activeToolReadable = commentPinArmed
    ? bt("핀 댓글 배치", "placing a comment")
    : advancedFillActive
      ? bt("채우기", "paint bucket")
      : tool === "select"
        ? bt("선택 도구", "select")
        : tool === "hand"
          ? bt("손 이동 도구", "hand")
          : drawMode === "eraser"
            ? say("지우개({name})", "eraser ({name})", { name: shownBrushName || bt("지우개", "eraser") })
            : drawMode === "shape"
              ? bt("도형 그리기", "shapes")
              : drawMode === "pixel"
                ? bt("픽셀 펜", "pixel pen")
                : say("펜({name})", "pen ({name})", { name: shownBrushName || bt("매끈한 펜", "smooth pen") });
  const roundedCanvasWidth = Math.max(1, Math.round(Number.isFinite(strokeWidth) ? strokeWidth : 4));
  const roundedCanvasOpacity = Math.max(
    1,
    Math.min(100, Math.round((Number.isFinite(brushOpacity) ? brushOpacity : 1) * 100)),
  );
  const roundedCanvasStabilizer = Math.max(0, Math.round(Number.isFinite(stabilizer) ? stabilizer : 0));
  const activeOptionsReadable =
    tool === "draw"
      ? say(", 두께 {size}px, 불투명도 {opacity}%, 손떨림 보정 {correction}단계", ", size {size}px, opacity {opacity}%, line correction {correction}", { size: roundedCanvasWidth, opacity: roundedCanvasOpacity, correction: roundedCanvasStabilizer })
      : "";
  const canvasLiveSummary = say("현재 컷 {page} / {pages}, 활성 도구 {tool}{options}, 배율 {zoom}%", "Page {page} of {pages}, tool {tool}{options}, zoom {zoom}%", { page: activePageIndex + 1, pages: Math.max(1, pages.length), tool: activeToolReadable, options: activeOptionsReadable, zoom: Math.max(1, Math.round((Number.isFinite(effScale) ? effScale : 1) * 100)) });

  return (
    <div
      className={cn(
        "relative min-h-0 min-w-0 flex-1 lg:min-w-[16rem]",
        "flex flex-col overflow-hidden",
        canvasOnlyMode && "overflow-hidden",
        mobileImmersive && "overflow-hidden"
      )}
      data-studio-logical-w={canvasW}
      data-studio-logical-h={props.canvasH}
    >
      <Suspense
        fallback={
          !clarity?.active && (!isMobile || studioSelectionCommandsInOptionRow(clarity))
            ? <div aria-hidden="true" data-studio-canvas-status-rail-fallback="true" className="mb-2 h-[2.6875rem] shrink-0" />
            : null
        }
      >
      <StudioCanvasStatusRail
        activeGroupName={activeCanvasGroupName}
        mobileImmersive={mobileImmersive}
        objectSelecting={tool === "select"}
        hasAutosave={hasAutosave}
        autosaveDocumentLeadership={autosaveDocumentLeadership}
        autosaveLiveJam={autosaveLiveJam}
        autosaveRestoreBlockedReason={autosaveRestoreBlockedReason}
        selectionCount={canvasSelectionEls.length}
        selectionGroupName={completeSelectionGroup?.name ?? null}
        selectionLockState={selectionLockState}
        groupSelectionDisabledReason={groupSelectionDisabledReason}
        lockSelectionDisabledReason={selectionMutationDisabledReason}
        layoutSelectionDisabledReason={selectionMutationDisabledReason}
        alignmentSelectionDisabledReason={alignmentSelectionDisabledReason}
        advancedFillBusy={advancedFillBusy}
        advancedFillPreviewMessage={advancedFillPreview?.message ?? null}
        advancedFillActive={advancedFillActive}
        onDownloadAutosaveBackup={downloadAutosaveBackup}
        onRestoreAutosave={restoreAutosave}
        onClearAutosave={clearAutosave}
        onGroupSelection={groupSelectedElements}
        onUngroupSelection={
          completeSelectionGroup ? ungroupSelectedElements : undefined
        }
        onToggleSelectionLock={toggleSelectedElementsLocked}
        onReorderSelection={reorderSelectedElements}
        onAlignSelection={alignSelected}
        onZoomToSelection={zoomToSelection}
        onFlipSelection={flipSelected}
        showBubbleMerge={showBubbleMerge}
        bubbleMergeDisabledReason={bubbleMergeReason}
        onMergeBubbles={mergeSelectedBubbles}
        onMergeCuts={showCutMerge ? mergeSelectedCuts : undefined}
        onDuplicateSelection={duplicateSelected}
        onRemoveSelection={removeSelected}
        onClearSelection={clearCanvasSelection}
        onCancelAdvancedFillPreview={cancelAdvancedFillPreview}
        onApplyAdvancedFillPreview={applyAdvancedFillPreview}
        onCancelAdvancedFillCalculation={toggleAdvancedFill}
      />
      </Suspense>
      {/* 색맹 시뮬레이션용 숨김 SVG filter defs — filter id 는 문서 전역 참조라 위치 무관, 정적이라 무조건 마운트 */}
      <StudioColorBlindFilterDefs />
      {renderStudioCanvasStageHud({
        activeCatalogBrushName: shownBrushName,
        activePage,
        activePageIndex,
        appSettings,
        brushOpacity,
        canvasOnlyMode,
        drawMode,
        drawShape,
        enterCanvasOnlyMode,
        eraserPresetActive,
        fitCanvasToWidth,
        isMobile,
        liveDrawPressureStore,
        mobileImmersive,
        pageSequenceOpen,
        pressureCurve,
        quickShapeActive,
        scale,
        selected,
        setCanvasOnlyMode,
        setPageSequenceOpen,
        setStudioUiDensity,
        setZoom,
        setZoomLocked,
        shapeFill,
        stabilizer,
        stabilizerMode,
        strokeWidth,
        symmetryType,
        t,
        toggleWheelCanvasMode,
        tool,
        uiDensityMode,
        viewBusyReason,
        viewTransformSuppressed,
        zoom,
        zoomInAtLimit,
        zoomInUnavailableReason,
        zoomLocked,
        zoomOutAtLimit,
        zoomOutUnavailableReason,
      })}
      {/* 고정높이 스크롤 뷰포트: 줌·긴 캔버스 시 내부 스크롤, 컨트롤은 바깥에 고정 */}
      { }
      <div
        ref={wrapRef}
        data-studio-canvas-viewport
        data-studio-canvas-input-state={props.canvasInputStatus}
        aria-busy={studioCanvasInputBusy(props.canvasInputStatus)}
        data-studio-hand-navigation="pointer-capture-v2"
        data-studio-horizontal-wheel-navigation="shift-wheel-v1"
        data-studio-hand-shortcut={
          appSettings.shortcuts["tool-hand"] || undefined
        }
        data-studio-viewport-cursor={viewportCursorClassName.replace(
          "cursor-",
          ""
        )}
        data-studio-draw-dock-safe-area={
          tool === "draw" && !canvasOnlyMode ? "true" : undefined
        }
        data-studio-mobile-dock-safe-area={isMobile ? "true" : undefined}
        // 스크롤 뷰포트를 키보드 포커스 가능하게 해 방향키 스크롤 허용(WCAG scrollable-region) — focusable 은 의도적.
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={0}
        role="group"
        aria-keyshortcuts={handAriaShortcuts}
        aria-describedby={props.canvasInputStatus && props.canvasInputStatus !== "ready" ? `${canvasLiveSummaryId} ${inputNoticeId}` : canvasLiveSummaryId}
        aria-label={studioCanvasWheelAriaLabel(appSettings.mouse.wheel)}
        onDragLeave={onWrapDragLeave}
        onDragOver={onWrapDragOver}
        onDrop={onWrapDrop}
        className={cn(
          // Canvas fills remaining viewport under thin menubar+toolbelt (~6.5rem).
          "relative min-h-0 flex-1 overflow-auto overscroll-contain rounded-none border-0 outline-none [scrollbar-gutter:stable]",
          "group/asset-drop data-[studio-asset-drop-active=true]:outline-2 data-[studio-asset-drop-active=true]:-outline-offset-4 data-[studio-asset-drop-active=true]:outline-dashed data-[studio-asset-drop-active=true]:outline-accent",
          "bg-[oklch(0.145_0.008_70)]",
          "[background-image:linear-gradient(oklch(0.162_0.008_70)_1px,transparent_1px),linear-gradient(90deg,oklch(0.162_0.008_70)_1px,transparent_1px)]",
          "[background-size:24px_24px]",
          "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent focus-visible:shadow-[inset_0_0_0_1px_oklch(0.72_0.14_55/0.45)] lg:max-h-none",
          canvasOnlyMode && "min-h-0 flex-1 max-h-none",
          mobileImmersive
            ? "min-h-0 flex-1 max-h-none rounded-xl"
            : "min-h-0 flex-1 max-h-none pb-[max(var(--studio-mobile-dock-measured-height,0px),env(safe-area-inset-bottom))] md:pb-0",
          viewportCursorClassName,
          "data-[studio-hand-pan-armed=true]:select-none data-[studio-hand-pan-armed=true]:cursor-grab data-[studio-hand-pan-active=true]:!cursor-grabbing",
          (isSpacePressed || tool === "hand") && "select-none"
        )}
      >
        <span
          id={canvasLiveSummaryId}
          className="sr-only"
          data-studio-canvas-a11y-summary="true"
        >
          {canvasLiveSummary}
        </span>
        {renderStudioCanvasStickyBanners({
          activeLayerId: selected?.id ?? null,
          activePage,
          canvasFlipH,
          canvasRotation,
          closeViewToolWithFocus,
          collaborationDocumentUnavailable,
          inputNoticeId,
          commentPinArmed,
          commitPages,
          dismissQuickStart,
          effScale,
          fitCanvasToViewport,
          fitCanvasToWidth,
          followingStudioSessionId,
          mobileImmersive: mobileImmersive && !canvasOnlyMode,
          navigate,
          pages,
          remixId,
          resetView,
          rotateCanvasView,
          selectionCount: canvasSelectionEls.length,
          setActualPixelView,
          setCurrentPageId,
          setFollowingStudioSessionId,
          setSelectedId,
          setTeamPanelOpen,
          setTool,
          setZoom,
          sourceHydrationPending,
          stopStudioCommentPlacementSession,
          studioCrdtOperationSyncReady,
          t,
          toggleHorizontalCanvasView,
          viewTool,
          viewportRef: wrapRef,
          workHydrationFailed,
    workHydrationError,
    onRetrySourceHydration,
          workHydrationUnsupportedFormat,
          workId,
          zoom,
          zoomToSelection,
        })}

        <StudioCinematicCanvasWelcome
          pageKey={activePage.id}
          initiallyCollapsed={Boolean(clarity?.active && props.isMobile) || !studioUiDensityAllows(uiDensityMode, "workflow-guide")}
          onOpenTutorial={() => openFeatureTutorial(null)}
          onDrawNow={() => { dismissQuickStart(); stableHandlers.activateCanvasTool("draw", "pen"); wrapRef.current?.focus({ preventScroll: true }); }}
          visible={shouldShowStudioCinematicCanvasWelcome({
            canvasStartGuideReady,
            elementCount: elements.length,
            sourceHydrationPending,
            workHydrationFailed,
            collaborationDocumentUnavailable,
            joinedStudioLiveJam,
          })}
        />

        <StudioCanvasViewportStageHost
          viewport={props}
          live={live}
          interaction={interaction}
          bindZoomHost={bindZoomHost}
        />
      </div>
      {documentGuide?.projectId && live.pixiMountParent && !props.isExporting && !props.masterEditMode && !existingSourceNotice && !workHydrationFailed ? (
        <Suspense fallback={null}>
          <StudioDocumentViewAreaGuide key={documentGuide.projectId} projectId={documentGuide.projectId}
            host={live.pixiMountParent} viewport={props} transform={live.pixiSceneDocumentTransform}
            onClose={() => documentGuide.select(null)} />
        </Suspense>
      ) : null}
      {!existingSourceNotice && <StudioCanvasInputNotice status={props.canvasInputStatus} id={inputNoticeId} />}
      <StudioCanvasViewportHudOverlays
        viewport={props}
        interaction={interaction}
      />
      <StudioViewInspectorHud
        viewportRef={wrapRef}
        zoom={zoom}
        canvasRotation={canvasRotation}
        canvasFlipH={canvasFlipH}
        selectionCount={canvasSelectionEls.length}
        viewDisabledReason={viewBusyReason}
        onZoomToSelection={zoomToSelection}
        onFitCanvasToViewport={fitCanvasToViewport}
        onFitCanvasToWidth={fitCanvasToWidth}
        onActualPixels={setActualPixelView}
        onResetView={resetView}
        onRotateLeft={() => rotateCanvasView("left")}
        onRotateRight={() => rotateCanvasView("right")}
        onToggleFlip={toggleHorizontalCanvasView}
      />
      <StudioCanvasFeedbackLayer viewportRef={wrapRef} zoom={effScale} onFitCanvasToViewport={fitCanvasToViewport} />
    </div>
  );
});
