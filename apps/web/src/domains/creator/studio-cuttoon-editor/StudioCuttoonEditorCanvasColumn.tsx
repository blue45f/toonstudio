/* Extracted render tree from StudioCuttoonEditor.
 * Session props are an `any` bag matching the original editor closure. */
"use no memo";
// React Compiler 옵트아웃: 가변 호스트 백(h) 을 렌더마다 재대입해 공유하는 추출 패턴이라,
// 컴파일러가 h 참조 동일성만 보고 JSX/계산을 캐시하면 첫 렌더에서 UI 가 영구 동결된다
// (탭 전환 등 커밋된 상태 변경이 화면에 반영되지 않음).
import { Suspense, useState } from "react";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { StudioBrushHud } from "../brush/StudioBrushHud";
import { isStudioBrushCursorMode } from "../canvas/studio-canvas-cursor";
import { StudioCanvasViewport } from "../canvas/StudioCanvasViewport";
import { studioPageCanvasWidth } from "../canvas/studio-page-canvas-size";
import { StudioCommentThreadPopover, StudioPointCommentComposer, StudioCanvasRulerBars } from "../studio-page-lazy-ui";
import { STUDIO_TRANSIENT_PEN_INK_SURFACE_ENABLED } from "../studio-page-shell-runtime";
import { StudioScrollViewportSubscriber } from "../StudioScrollViewportSubscriber";
import { StudioDrawingPracticeBar } from "../StudioDrawingPracticeBar";
import { StudioLessonMissionBarSlot } from "./StudioLessonMissionBarSlot";
import { StudioPixelSelectionHud } from "../StudioPixelSelectionHud";
import { SELECTION_EXPAND_DEFAULT, expandContractSelection, setSelectionFeather, toggleSelectionInvert, type PixelSelection } from "../studio-selection-tools";
import { cn } from "@/shared/lib/utils";
import type { CharacterExpressionId, CharacterInlineQuickState, CharacterPoseId } from "../comic/StudioCharacterInlineQuickBar";
import type { El, ImageEl } from "../studio-element-model";
import type { StudioCuttoonEditorViewSession } from "./StudioCuttoonEditorViewSession";

const LazyStudioEdgeQuickSlidersAndHoldEyedropper = lazyRetry(
  () => import("../drawing/StudioEdgeQuickSlidersAndHoldEyedropper").then((mod) => ({ default: mod.StudioEdgeQuickSlidersAndHoldEyedropper })),
  "StudioEdgeQuickSlidersAndHoldEyedropper",
);

const LazyStudioCharacterInlineQuickBar = lazyRetry(
  () => import("../comic/StudioCharacterInlineQuickBar").then((mod) => ({ default: mod.StudioCharacterInlineQuickBar })),
  "StudioCharacterInlineQuickBar",
);

const CHAR_NAME_RE = /캐릭터|character|인물|주인공|포저|poser|vrm/iu;
type QuickPreset = { expressionId: CharacterExpressionId; poseId: CharacterPoseId; outfitId: string; flipX: boolean };
const DEFAULT_QUICK: QuickPreset = { expressionId: "neutral", poseId: "standing", outfitId: "casual-daily", flipX: false };

function isCharacterEl(el: El | null, bibleChars: readonly { name: string }[]): boolean {
  if (!el || el.type !== "image" || el.bg3dScene || el.bg3dLtBundleId) return false;
  if (el.vrmScene || (typeof el.src === "string" && el.src.includes("vrm-poser"))) return true;
  const name = typeof el.name === "string" ? el.name.trim() : "";
  return name.length > 0 && (CHAR_NAME_RE.test(name) || bibleChars.some((c) => c.name.trim() === name));
}

const validToken = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 256 && v.trim() === v;

export function StudioCuttoonEditorCanvasColumn(s: StudioCuttoonEditorViewSession) {
  const {
    activeCatalogBrush, activeDialogueLocale, activeGroupId, activePage, activePageIndex,
    activeServerAiProviderLabel, activeSurfaceReviewLocked, advancedFillActive, advancedFillArmed,
    advancedFillBusy, advancedFillPreview, advancedRulers, aiNoticeOpen, animTimeline,
    appSettings, appSettingsInitialTab, appSettingsOpen, appSettingsPersistenceState,
    authorizedWorkAssetScopeId, autosaveRestoreBlockedReason, bgGrad, brush, brushCursorRef,
    brushOpacity, bubbleShapeActiveHandleIndex, bubbleShapeArmed, bubbleShapeDraft,
    bubbleShapeHandles, cancelStudioPointCommentComposer, canvasFlipH, canvasGuides, canvasH,
    canvasInteractionBlocked, canvasOnlyMode, canvasRotation, changeStudioCommentThreadReplyDraft,
    changeStudioCommentThreadResolution, characterBible, closeStudioCommentThreadPopover,
    collaborationDocumentLocked, collaborationDocumentUnavailable, collaborationLockMessage,
    joinedStudioLiveJam, color, colorBlindPreview, colorWheelOpen, commentPinArmed, cropArmed,
    cropRect, dialogueBatchOpen, dialogueTranslateOpen, dodgeBurnArmed, dodgeBurnRadius,
    draftPreviewDynamicLayerRef, draftPreviewNormalLayerRef, draftPreviewStore, drawMode,
    drawShape, drawingRef, drawingPracticeDocument, drawingPracticeSourceDataUrl,
    drawingPracticeSourceState, drawingPracticeCompareActive, previewDrawingPracticeView,
    commitDrawingPracticeView, cancelDrawingPracticePreview, setDrawingPracticeCompareActive,
    finishDrawingPractice, retryDrawingPractice, resetDrawingPracticePlacement,
    removeDrawingPractice, openDrawingPracticeReferencePanel, editing, effScale, elementById,
    elements, eyedropperActive, filterMaskCursorRef, filterMaskDragPreview, filterMaskPaintArmed,
    filterMaskPaintMode, filterMaskRadius, followingStudioSessionId, frameAnimEl, frameAnimOpen,
    frameAnimTargetId, gpuCanvasShadowVisibleRef, gpuLiveInkPinnedRef, gridSize, groups, guides,
    hardCanvasInteractionBlock, canvasInputStatus, hasAutosave, healCloneArmed, healCloneCursorRef,
    healCloneDragPreview, healCloneRadius, healCloneSourceAnchor, healCloneSourceCursorRef,
    healCloneTool, historyBrushArmed, historyBrushCursorRef, historyBrushDragPreview,
    historyBrushRadius, historyBrushSourceIndex, historyPanelOpen, inkMeshLivePreviewRuntime,
    isExporting, isMobile, isPanning, isSpacePressed, isometricAngleDeg, isometricCellSize,
    isometricGridActive, isometricOriginX, isometricOriginY, layerMaskCursorRef,
    layerMaskDragPreview, layerMaskPaintArmed, layerMaskPaintMode, layerMaskRadius,
    liquifyArmed, liquifyPreviewImageRef, liquifyRadius, liveDraftDirectRef, liveDraftLayerRef,
    liveDraftVisualRef, liveDrawPressureStore, liveDynamicBrushOverlayRenderer,
    liveInkOverlayRenderer, liveInkOverlayRendererRef, liveInkPredictionRenderer,
    liveRetainedMediaOverlayRenderer, liveStampOverlayRenderer, liveWetInkOverlayRenderer,
    livingInkOverlayVisibleRef, localHiddenElementIds, mainLayerRef, marqueeIds,
    marqueeRectNodeRef, master, masterEditMode, masterPanelOpen, mobileImmersive,
    mobileKeyboardInset, navigate, navigateStudioCommentPinCluster, nodeEditActiveHandleIndex,
    nodeEditArmed, nodeEditDraft, nodeEditHandles, nodeEditTool, nodeRefsRef, onionSkin,
    openStudioCommentInbox, openStudioCommentThreadInReview, pageEditLocked, pageGrade,
    pageGradeCss, pageSequenceOpen, pages, pagesHi, pagesHistory,
    studioRevisionProjectGenerationRef, paintRetouchStrokeLineRef, panelGutter, panelSplitArmed,
    panelSplitPreview, patchEl, perspectiveEyeLevelY, perspectiveLockHorizon,
    perspectiveRulerActive, drawingPerspectiveGuideSegments, drawingPerspectiveGuideVanishingPoints,
    pixelDragPreview, pixelOverlayFrame, pixelOverlaySel, pixelToolArmed, pointCommentComposer,
    polyLassoHover, polyLassoSession, pressureCurve, puppetWarpArmed, puppetWarpBusy,
    puppetWarpPins, quickMaskArmed, quickMaskBrushMode, quickMaskDragPreview, quickMaskRadius,
    quickMaskTintCanvas, quickMaskTintColor, quickMaskTintOpacity, quickShapeActive, saving,
    scale, scrollPos, scrollViewportStore, selected, selectedId, setAppSettingsInitialTab,
    setAppSettingsOpen, setBg3dOpen, setCanvasGuides, setCanvasOnlyMode, setContextMenu,
    setDialogueBatchOpen, setDialogueTranslateOpen, setError, setEyedropperActive,
    setFollowingStudioSessionId, setFrameAnimOpen, setFrameAnimTargetId, setHistoryPanelOpen,
    setLeftPanelOpenWithOverride, setMarqueeIds, setMasterEditMode, setMasterPanelOpen,
    setOnionSkin, setPageSequenceOpen, setPointCommentComposer, setCharacterShaperOpen,
    setPuppetWarpPins, setQuickShapeActive, setQuickStartOpen, setSelectedId,
    setSharedDocumentNotice, setShortcutsOpen, setStudioRasterHandoffCandidate,
    setSymmetryCenterX, setSymmetryCenterY, setTeamPanelOpen, setTimelineFocusedTrackId,
    setTimelineOpen, setTimelinePlayhead, setTimelinePlaying, setTool, setTranslateDraft,
    setTranslateGlossary, setTranslateTargetLocale, setTutorialHubOpen, setUserGuides, setZoom,
    setZoomLocked, shapeFill, sharedGutters, shortcutsOpen, showGrid, showQuickStart, showRulers,
    showWebtoonGuides, smartGuides, smudgeArmed, smudgeCursorRef, smudgeRadius,
    sourceHydrationPending, stabilizer, stabilizerMode, stageRef, strokeGuideRef, strokeWidth,
    studioBlendPreview, studioBrushR8GrainRenderElements, studioCanvasCommentPins,
    studioCanvasViewportHandlers, studioCanvasWorkAssetRenderProjection, studioCommentActor,
    studioCommentInteractionNotice, studioCommentPinReanchorDisabledReason,
    studioCommentPinReanchorableThreadIds, studioCommentSyncError,
    studioCommentThreadPopoverScreenProjectionHandlers, studioCommentThreadPopoverTarget,
    studioCommentThreadSession, studioCommentThreadSessionView, studioCrdtDocument,
    studioCrdtOperationSyncReady, studioFilterMaskMasterRenderElements, studioFilterPreview,
    studioFilterSession, studioLegacyCommentThreadIdSet, studioLiveJam, studioLiveRoomRef,
    studioOnCanvasSurfaceHandlers, studioPointCommentScreenProjectionHandlers,
    studioRasterAuthorizedAuthorityKey, studioRasterHandoffBlocked, studioRasterHandoffGates,
    studioRasterHiddenOperationIds, studioRasterOverlayElements, studioTeamCommentCapabilities,
    studioTeamCommentsSyncing, studioTeamCommentsWorkId, studioWorkAssetRenderPlaceholders,
    submitStudioCommentThreadReply, submitStudioPointComment, symmetryCenterX, symmetryCenterY,
    symmetryRadialCount, symmetryType, textAiConfigured, timelapseCapturing,
    timelineFocusedTrackId, timelineOpen, timelinePlayhead, timelinePlaying, timelinePreviewFrame,
    tipAngle, tipRoundness, title, tool, trRef, translateBusy, translateDraft, translateError,
    translateGlossary, translateProgress, translateTargetLocale, tutorialHubOpen, tutorialInitialId,
    uiDensityMode, userGuides, vanishingPoints, viewTool, viewTransformSuppressed,
    webGpuPreviewAuthorized, webGpuPreviewStrokes, webGpuViewportSurface, webtoonGuides,
    webtoonTheme, wetMixArmed, wetMixRadius, workHydrationFailed, workHydrationError,
    onRetrySourceHydration, workHydrationUnsupportedFormat, workId, workspaceControlSide,
    wrapRef, zoom, zoomHostRef, zoomLocked, autosaveDocumentLeadership, bg,
    drawingShortcutNoticeStore, remixId, studioLiveGesturePreviewAdapter,
    studioRasterHandoffBaseKey, studioRasterVisibleDocumentRect,
  } = s;

  const [charBarManual, setCharBarManual] = useState(false);
  const [charDismissKey, setCharDismissKey] = useState<string | null>(null);
  const [charOverrides, setCharOverrides] = useState<Record<string, QuickPreset>>({});

  const bibleChars = characterBible?.characters ?? [];
  const charElActive = isCharacterEl(selected, bibleChars);
  const selKey = selected?.id ?? "__canvas_char__";
  const charBarActive = !isExporting && !canvasOnlyMode && (charBarManual || (charElActive && charDismissKey !== selKey));
  const charBarLocked = Boolean(activeSurfaceReviewLocked || pageEditLocked || collaborationDocumentLocked || masterEditMode || saving);
  const targetImage = selected?.type === "image" ? selected : null;
  const vrmPreset = targetImage?.vrmScene?.presetSelection;
  const savedQuick = charOverrides[selKey];
  const charState: CharacterInlineQuickState = {
    characterId: selected?.id ?? bibleChars[0]?.id ?? "canvas-character",
    characterName: (targetImage ? targetImage.name?.trim() || targetImage.vrmScene?.model?.name?.trim() : undefined) || bibleChars[0]?.name?.trim() || "캐릭터",
    expressionId: savedQuick?.expressionId ?? (validToken(vrmPreset?.expressionId) ? (vrmPreset.expressionId as CharacterExpressionId) : DEFAULT_QUICK.expressionId),
    poseId: savedQuick?.poseId ?? (validToken(vrmPreset?.poseId) ? (vrmPreset.poseId as CharacterPoseId) : DEFAULT_QUICK.poseId),
    outfitId: savedQuick?.outfitId ?? DEFAULT_QUICK.outfitId,
    flipX: targetImage ? Boolean(targetImage.flipped) : (savedQuick?.flipX ?? false),
  };

  function updateQuick(patch: Partial<QuickPreset>) {
    const next: QuickPreset = {
      expressionId: patch.expressionId ?? charState.expressionId,
      poseId: patch.poseId ?? charState.poseId,
      outfitId: patch.outfitId ?? charState.outfitId,
      flipX: patch.flipX ?? charState.flipX,
    };
    setCharOverrides((prev) => ({ ...prev, [selKey]: next }));
    if (charBarLocked || !targetImage || typeof patchEl !== "function") return;
    const elPatch: Partial<ImageEl> = {};
    if (patch.flipX !== undefined) elPatch.flipped = patch.flipX;
    if (targetImage.vrmScene?.kind === "studio-vrm-scene" && (patch.expressionId !== undefined || patch.poseId !== undefined)) {
      const presetSelection: { poseId?: string; expressionId?: string } = {};
      if (validToken(next.poseId)) presetSelection.poseId = next.poseId;
      if (validToken(next.expressionId)) presetSelection.expressionId = next.expressionId;
      if (Object.keys(presetSelection).length > 0) elPatch.vrmScene = { ...targetImage.vrmScene, presetSelection };
    }
    if (Object.keys(elPatch).length > 0) patchEl(targetImage.id, elPatch as Partial<El>);
  }
  return (
          <div
            id="studio-canvas-workspace"
            role="region"
            aria-label="캔버스 작업영역"
            tabIndex={-1}
            className={cn(
              "relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden",
              showRulers && !canvasOnlyMode && "lg:pl-[22px] lg:pt-[22px]"
            )}
            data-studio-canvas-ruler-layout={
              showRulers && !canvasOnlyMode ? "inset-top-left" : "off"
            }
          >
          {showRulers && !canvasOnlyMode ? (
            <Suspense fallback={null}>
              {/* 룰러 눈금은 스크롤 오프셋을 프레임 단위로 따라가야 한다. 스토어를 구독해
                  이 서브트리만 다시 그리고, 페이지 커밋은 만들지 않는다. */}
              <StudioScrollViewportSubscriber
                store={scrollViewportStore}
                render={(viewport) => (
                  <StudioCanvasRulerBars
                    visible
                    scale={effScale}
                    scrollLeft={viewport.left}
                    scrollTop={viewport.top}
                    canvasWidth={studioPageCanvasWidth(activePage)}
                    canvasHeight={canvasH}
                    guides={canvasGuides}
                    onAddGuide={(axis, pos) => {
                      setCanvasGuides((g: { horizontal: number[]; vertical: number[] }) => ({
                        ...g,
                        [axis === "h" ? "horizontal" : "vertical"]: [
                          ...g[axis === "h" ? "horizontal" : "vertical"],
                          pos,
                        ],
                      }));
                    }}
                  />
                )}
              />
            </Suspense>
          ) : null}
          <StudioCanvasViewport
          canvasSelectionResizeCancelSignal={s.canvasSelectionResizeCancelSignal}
          liveDynamicBrushOverlayRenderer={liveDynamicBrushOverlayRenderer}
          liveWetInkOverlayRenderer={liveWetInkOverlayRenderer}
          inkMeshLivePreviewRuntime={inkMeshLivePreviewRuntime}
          liveInkPredictionRenderer={liveInkPredictionRenderer}
          liveRetainedMediaOverlayRenderer={liveRetainedMediaOverlayRenderer}
          liveStampOverlayRenderer={liveStampOverlayRenderer}
          bubbleShapeActiveHandleIndex={bubbleShapeActiveHandleIndex}
          draftPreviewStore={draftPreviewStore}
          liveDrawPressureStore={liveDrawPressureStore}
          liveInkOverlayRenderer={liveInkOverlayRenderer}
          nodeEditActiveHandleIndex={nodeEditActiveHandleIndex}
          activeDialogueLocale={activeDialogueLocale}
          activeCatalogBrushName={activeCatalogBrush.name}
          activePage={activePage}
          activePageIndex={activePageIndex}
          activeSurfaceReviewLocked={activeSurfaceReviewLocked}
          activeServerAiProviderLabel={activeServerAiProviderLabel}
          advancedFillActive={advancedFillActive}
          advancedFillArmed={advancedFillArmed}
          advancedFillBusy={advancedFillBusy}
          advancedFillPreview={advancedFillPreview}
          advancedRulers={advancedRulers}
          aiNoticeOpen={aiNoticeOpen}
          animTimeline={animTimeline}
          appSettings={appSettings}
          appSettingsInitialTab={appSettingsInitialTab}
          appSettingsOpen={appSettingsOpen}
          appSettingsPersistenceState={appSettingsPersistenceState}
          authorizedWorkAssetScopeId={authorizedWorkAssetScopeId}
          autosaveRestoreBlockedReason={autosaveRestoreBlockedReason}
          bg={bg}
          bgGrad={bgGrad}
          brush={brush}
          brushCursorRef={brushCursorRef}
          strokeGuideRef={strokeGuideRef}
          brushOpacity={brushOpacity}
          bubbleShapeArmed={bubbleShapeArmed}
          bubbleShapeDraft={bubbleShapeDraft}
          bubbleShapeHandles={bubbleShapeHandles}
          canvasFlipH={canvasFlipH}
          canvasRotation={canvasRotation}
          canvasH={canvasH} canvasStartGuideReady={s.canvasStartGuideReady}
          canvasOnlyMode={canvasOnlyMode}
          canvasInteractionBlocked={canvasInteractionBlocked && !s.scopedCanvasDrawingAvailable}
          canvasScrollViewport={scrollPos}
          scrollViewportStore={scrollViewportStore}
          hardCanvasInteractionBlock={hardCanvasInteractionBlock} canvasInputStatus={canvasInputStatus}
          collaborationDocumentLocked={collaborationDocumentLocked}
          collaborationDocumentUnavailable={collaborationDocumentUnavailable}
          collaborationLockMessage={collaborationLockMessage}
          joinedStudioLiveJam={joinedStudioLiveJam}
          closeViewToolWithFocus={studioCanvasViewportHandlers.closeViewToolWithFocus}
          colorBlindPreview={colorBlindPreview}
          commentPinArmed={commentPinArmed}
          commentQuickReplyActive={
            studioCommentThreadSession.surface === "pin-quick-reply"
            && studioCommentThreadPopoverTarget !== null
          }
          cropArmed={cropArmed}
          cropRect={cropRect}
          dialogueBatchOpen={dialogueBatchOpen}
          dialogueTranslateOpen={dialogueTranslateOpen}
          drawingRef={drawingRef}
          drawingShortcutNoticeStore={drawingShortcutNoticeStore}
          drawingPractice={drawingPracticeDocument}
          drawingPracticeSourceDataUrl={drawingPracticeSourceDataUrl}
          drawingPracticeCompareActive={drawingPracticeCompareActive}
          drawMode={drawMode}
          drawShape={drawShape}
          editing={editing}
          eyedropperActive={eyedropperActive}
          effScale={effScale}
          elementById={elementById}
          elements={studioBrushR8GrainRenderElements}
          studioLiveGesturePreviewAuthoritativeElementIds={elements.map((element: { id: string }) => element.id)}
          studioFilterPageComposite={
            studioFilterSession?.target === "page-composite" &&
            studioFilterPreview?.elementId === studioFilterSession.elementId &&
            studioFilterSession.pageId === activePage.id && studioFilterSession.historyIndex === pagesHi &&
            !masterEditMode
              ? studioFilterSession.image
              : null
          }
          studioBlendPreview={studioBlendPreview}
          studioFilterPreview={studioFilterPreview}
          followingStudioSessionId={followingStudioSessionId}
          frameAnimEl={frameAnimEl}
          frameAnimOpen={frameAnimOpen}
          frameAnimTargetId={frameAnimTargetId}
          gpuCanvasShadowVisibleRef={gpuCanvasShadowVisibleRef}
          gpuLiveInkPinnedRef={gpuLiveInkPinnedRef}
          livingInkOverlayVisibleRef={livingInkOverlayVisibleRef}
          gridSize={gridSize}
          groups={groups}
          guides={guides}
          hasAutosave={hasAutosave}
          autosaveDocumentLeadership={autosaveDocumentLeadership}
          autosaveLiveJam={studioLiveJam}
          healCloneArmed={healCloneArmed}
          healCloneCursorRef={healCloneCursorRef}
          healCloneDragPreview={healCloneDragPreview}
          healCloneRadius={healCloneRadius}
          healCloneSourceAnchor={healCloneSourceAnchor}
          healCloneSourceCursorRef={healCloneSourceCursorRef}
          healCloneTool={healCloneTool}
          historyBrushArmed={historyBrushArmed}
          historyBrushCursorRef={historyBrushCursorRef}
          historyBrushDragPreview={historyBrushDragPreview}
          historyBrushRadius={historyBrushRadius}
          historyBrushSourceIndex={historyBrushSourceIndex}
          historyPanelOpen={historyPanelOpen}
          isExporting={isExporting}
          isMobile={isMobile}
          isometricAngleDeg={isometricAngleDeg}
          isometricCellSize={isometricCellSize}
          isometricGridActive={isometricGridActive}
          isometricOriginX={isometricOriginX}
          isometricOriginY={isometricOriginY}
          isPanning={isPanning}
          isSpacePressed={isSpacePressed}
          filterMaskCursorRef={filterMaskCursorRef}
          filterMaskDragPreview={filterMaskDragPreview}
          filterMaskPaintArmed={filterMaskPaintArmed}
          filterMaskPaintMode={filterMaskPaintMode}
          filterMaskRadius={filterMaskRadius}
          layerMaskCursorRef={layerMaskCursorRef}
          layerMaskDragPreview={layerMaskDragPreview}
          layerMaskPaintArmed={layerMaskPaintArmed}
          layerMaskPaintMode={layerMaskPaintMode}
          layerMaskRadius={layerMaskRadius}
          quickMaskArmed={quickMaskArmed}
          quickMaskBrushMode={quickMaskBrushMode}
          quickMaskDragPreview={quickMaskDragPreview}
          quickMaskRadius={quickMaskRadius}
          quickMaskTintCanvas={quickMaskTintCanvas}
          quickMaskTintColor={quickMaskTintColor}
          quickMaskTintOpacity={quickMaskTintOpacity}
          localHiddenElementIds={localHiddenElementIds}
          liveDraftDirectRef={liveDraftDirectRef}
          draftPreviewDynamicLayerRef={draftPreviewDynamicLayerRef}
          draftPreviewNormalLayerRef={draftPreviewNormalLayerRef}
          liveDraftLayerRef={liveDraftLayerRef}
          liveDraftVisualRef={liveDraftVisualRef}
          liveInkOverlayRendererRef={liveInkOverlayRendererRef}
          mainLayerRef={mainLayerRef}
          marqueeIds={marqueeIds}
          activeGroupId={activeGroupId}
          marqueeRectNodeRef={marqueeRectNodeRef}
          master={master}
          masterEditMode={masterEditMode}
          masterPanelOpen={masterPanelOpen}
          masterRenderEls={studioFilterMaskMasterRenderElements}
          mobileImmersive={mobileImmersive}
          mobileKeyboardInset={mobileKeyboardInset}
          navigate={navigate}
          nodeEditArmed={nodeEditArmed}
          nodeEditDraft={nodeEditDraft}
          nodeEditHandles={nodeEditHandles}
          nodeEditTool={nodeEditTool}
          nodeRefsRef={nodeRefsRef}
          onionSkin={onionSkin}
          pageGrade={pageGrade}
          pageGradeCss={pageGradeCss}
          pages={pages}
          pageSequenceOpen={pageSequenceOpen}
          pagesHi={pagesHi}
          pagesHistory={pagesHistory}
          studioRevisionProjectGeneration={studioRevisionProjectGenerationRef.current}
          panelGutter={panelGutter}
          panelSplitArmed={panelSplitArmed}
          panelSplitPreview={panelSplitPreview}
          perspectiveRulerActive={perspectiveRulerActive}
          drawingPerspectiveGuideSegments={drawingPerspectiveGuideSegments}
          drawingPerspectiveGuideVanishingPoints={drawingPerspectiveGuideVanishingPoints}
          pixelDragPreview={pixelDragPreview}
          pixelOverlayFrame={pixelOverlayFrame}
          pixelOverlaySel={pixelOverlaySel}
          pixelToolArmed={pixelToolArmed}
          polyLassoHover={polyLassoHover}
          polyLassoSession={polyLassoSession}
          pressureCurve={pressureCurve}
          puppetWarpArmed={puppetWarpArmed}
          puppetWarpBusy={puppetWarpBusy}
          puppetWarpPins={puppetWarpPins}
          quickShapeActive={quickShapeActive}
          remixId={remixId}
          saving={saving}
          scale={scale} setScale={s.setScale} autoFitMaximumScale={s.isFullscreen || s.maximized || s.mobileImmersive || s.canvasOnlyMode ? 4 : 1}
          selected={selected}
          selectedId={selectedId}
          setAppSettingsInitialTab={setAppSettingsInitialTab}
          setAppSettingsOpen={setAppSettingsOpen}
          setBg3dOpen={setBg3dOpen}
          setCanvasOnlyMode={setCanvasOnlyMode}
          setContextMenu={setContextMenu}
          setCurrentPageId={studioCanvasViewportHandlers.setCurrentPageId}
          setDialogueBatchOpen={setDialogueBatchOpen}
          setDialogueTranslateOpen={setDialogueTranslateOpen}
          setError={setError}
          setEyedropperActive={setEyedropperActive}
          setFollowingStudioSessionId={setFollowingStudioSessionId}
          setFrameAnimOpen={setFrameAnimOpen}
          setFrameAnimTargetId={setFrameAnimTargetId}
          setHistoryPanelOpen={setHistoryPanelOpen}
          setLeftPanelOpen={setLeftPanelOpenWithOverride}
          setMarqueeIds={setMarqueeIds}
          setMasterEditMode={setMasterEditMode}
          setMasterPanelOpen={setMasterPanelOpen}
          setOnionSkin={setOnionSkin}
          setPageSequenceOpen={setPageSequenceOpen}
          setCharacterShaperOpen={setCharacterShaperOpen}
          setPuppetWarpPins={setPuppetWarpPins}
          setQuickShapeActive={setQuickShapeActive}
          setQuickStartOpen={setQuickStartOpen}
          setRightPanelOpen={studioCanvasViewportHandlers.setRightPanelOpen}
          setSelectedId={setSelectedId}
          setSharedDocumentNotice={setSharedDocumentNotice}
          setShortcutsOpen={setShortcutsOpen}
          setStudioRasterHandoffCandidate={setStudioRasterHandoffCandidate}
          setSymmetryCenterX={setSymmetryCenterX}
          setSymmetryCenterY={setSymmetryCenterY}
          setTeamPanelOpen={setTeamPanelOpen}
          setTimelineFocusedTrackId={setTimelineFocusedTrackId}
          setTimelineOpen={setTimelineOpen}
          setTimelinePlayhead={setTimelinePlayhead}
          setTimelinePlaying={setTimelinePlaying}
          setTool={setTool}
          setTranslateDraft={setTranslateDraft}
          setTranslateGlossary={setTranslateGlossary}
          setTranslateTargetLocale={setTranslateTargetLocale}
          setTutorialHubOpen={setTutorialHubOpen}
          setUserGuides={setUserGuides}
          setZoom={setZoom}
          shapeFill={shapeFill}
          shortcutsOpen={shortcutsOpen}
          showGrid={showGrid}
          showQuickStart={showQuickStart}
          showWebtoonGuides={showWebtoonGuides}
          smartGuides={smartGuides}
          sharedGutters={sharedGutters}
          smudgeArmed={smudgeArmed}
          dodgeBurnArmed={dodgeBurnArmed}
          dodgeBurnRadius={dodgeBurnRadius}
          wetMixArmed={wetMixArmed}
          wetMixRadius={wetMixRadius}
          liquifyArmed={liquifyArmed}
          liquifyRadius={liquifyRadius}
          smudgeCursorRef={smudgeCursorRef}
          paintRetouchStrokeLineRef={paintRetouchStrokeLineRef}
          liquifyPreviewImageRef={liquifyPreviewImageRef}
          smudgeRadius={smudgeRadius}
          sourceHydrationPending={sourceHydrationPending}
          stabilizer={stabilizer}
          stabilizerMode={stabilizerMode}
          stageRef={stageRef}
          strokeWidth={strokeWidth}
          tipAngle={tipAngle}
          tipRoundness={tipRoundness}
          studioCanvasCommentPins={studioCanvasCommentPins}
          studioCommentPinReanchorableThreadIds={studioCommentPinReanchorableThreadIds}
          studioCommentPinReanchorDisabledReason={studioCommentPinReanchorDisabledReason}
          studioCrdtDocument={studioCrdtDocument}
          studioCrdtOperationSyncReady={studioCrdtOperationSyncReady}
          studioLiveGesturePreviewAdapter={studioLiveGesturePreviewAdapter}
          studioLiveRoomRef={studioLiveRoomRef}
          studioRasterAuthorizedAuthorityKey={studioRasterAuthorizedAuthorityKey}
          studioRasterHandoffBaseKey={studioRasterHandoffBaseKey}
          studioRasterHandoffBlocked={studioRasterHandoffBlocked}
          studioRasterHandoffGates={studioRasterHandoffGates}
          studioRasterHiddenOperationIds={studioRasterHiddenOperationIds}
          studioRasterOverlayElements={studioRasterOverlayElements}
          studioRasterVisibleDocumentRect={studioRasterVisibleDocumentRect}
          studioWorkAssetRenderPlaceholders={studioWorkAssetRenderPlaceholders}
          studioWorkAssetRenderProjection={studioCanvasWorkAssetRenderProjection}
          symmetryCenterX={symmetryCenterX}
          symmetryCenterY={symmetryCenterY}
          symmetryRadialCount={symmetryRadialCount}
          symmetryType={symmetryType}
          textAiConfigured={textAiConfigured}
          timelapseCapturing={timelapseCapturing}
          timelineFocusedTrackId={timelineFocusedTrackId}
          timelineOpen={timelineOpen}
          timelinePlayhead={timelinePlayhead}
          timelinePlaying={timelinePlaying}
          timelinePreviewFrame={timelinePreviewFrame}
          title={title}
          tool={tool}
          viewTool={viewTool}
          viewTransformSuppressed={viewTransformSuppressed}
          translateBusy={translateBusy}
          translateDraft={translateDraft}
          translateError={translateError}
          translateGlossary={translateGlossary}
          translateProgress={translateProgress}
          translateTargetLocale={translateTargetLocale}
          trRef={trRef}
          tutorialHubOpen={tutorialHubOpen}
          tutorialInitialId={tutorialInitialId}
          uiDensityMode={uiDensityMode}
          userGuides={userGuides}
          vanishingPoints={vanishingPoints}
          perspectiveEyeLevelY={perspectiveEyeLevelY}
          perspectiveLockHorizon={perspectiveLockHorizon}
          webGpuPreviewAuthorized={webGpuPreviewAuthorized}
          webGpuPreviewStrokes={webGpuPreviewStrokes}
          webGpuViewportSurface={webGpuViewportSurface}
          transientPenInkSurfaceEnabled={STUDIO_TRANSIENT_PEN_INK_SURFACE_ENABLED}
          webtoonGuides={webtoonGuides}
          webtoonTheme={webtoonTheme}
          workHydrationFailed={workHydrationFailed}
        workHydrationError={workHydrationError}
        onRetrySourceHydration={onRetrySourceHydration}
          workHydrationUnsupportedFormat={workHydrationUnsupportedFormat}
          workId={workId}
          wrapRef={wrapRef}
          zoom={zoom}
          zoomLocked={zoomLocked}
          setZoomLocked={setZoomLocked}
          zoomHostRef={zoomHostRef}
          stableHandlers={studioCanvasViewportHandlers}
        />

        {drawingPracticeDocument && !isExporting ? (
          <StudioDrawingPracticeBar
            document={drawingPracticeDocument} sourceState={drawingPracticeSourceState} compareActive={drawingPracticeCompareActive}
            disabled={activeSurfaceReviewLocked || pageEditLocked || collaborationDocumentLocked || masterEditMode || saving}
            onPreviewView={previewDrawingPracticeView} onCommitView={commitDrawingPracticeView} onCancelPreview={cancelDrawingPracticePreview}
            onCompareChange={setDrawingPracticeCompareActive} onOpenReferencePanel={openDrawingPracticeReferencePanel}
            onFinish={finishDrawingPractice} onRetry={retryDrawingPractice} onResetPlacement={resetDrawingPracticePlacement} onRemove={removeDrawingPractice}
          />
        ) : null}

        {!isExporting ? <StudioLessonMissionBarSlot /> : null}

        <StudioBrushHud
          visible={tool === "draw" && isStudioBrushCursorMode(drawMode) && !canvasOnlyMode && (!canvasInteractionBlocked || s.scopedCanvasDrawingAvailable === true) && !isExporting && !colorWheelOpen}
          strokeWidth={strokeWidth} brushOpacity={brushOpacity} color={color} eraserActive={drawMode === "eraser"}
          handedness={workspaceControlSide === "left" ? "left" : "right"} canvasHostRef={wrapRef} stableHandlers={studioOnCanvasSurfaceHandlers}
        />
        {tool === "draw" && !canvasOnlyMode && (!canvasInteractionBlocked || s.scopedCanvasDrawingAvailable === true) && !isExporting ? (
          <Suspense fallback={null}>
            <LazyStudioEdgeQuickSlidersAndHoldEyedropper
              visible strokeWidth={strokeWidth} brushOpacity={brushOpacity} currentColor={color}
              handedness={workspaceControlSide === "left" ? "left" : "right"}
              palmRejectionEnabled={appSettings.touch.palmRejection} touchTapPreferences={appSettings.touch} canvasHostRef={wrapRef}
              showStylusHoverCursor={false}
              onStrokeWidthChange={studioOnCanvasSurfaceHandlers.onStrokeWidthChange}
              onOpacityChange={studioOnCanvasSurfaceHandlers.onOpacityChange}
              onPickColor={(hex) => s.setColor(hex)} onUndo={s.undo} onRedo={s.redo}
            />
          </Suspense>
        ) : null}
        <StudioPixelSelectionHud
          visible={
            !!pixelOverlaySel
            && selected?.type === "image"
            && !canvasOnlyMode
            && !canvasInteractionBlocked
            && !isExporting
            && !quickMaskArmed
          }
          selection={pixelOverlaySel}
          operation={s.pixelCombine}
          busy={s.pixelBusy}
          readOnly={activeSurfaceReviewLocked || pageEditLocked}
          stableHandlers={studioOnCanvasSurfaceHandlers}
          onOperationChange={s.setPixelCombine}
          onExpand={() => {
            s.commitPixelSelectionState(
              (selection: PixelSelection | null) => expandContractSelection(selection, SELECTION_EXPAND_DEFAULT),
              "transform",
            );
          }}
          onContract={() => {
            s.commitPixelSelectionState(
              (selection: PixelSelection | null) => expandContractSelection(selection, -SELECTION_EXPAND_DEFAULT),
              "transform",
            );
          }}
          onSmooth={() => {
            void import("../studio-selection-refinement")
              .then(({ smoothPixelSelection }) => {
                s.commitPixelSelectionState(
                  (selection: PixelSelection | null) => smoothPixelSelection(selection, { passes: 2, strength: 0.26 }),
                  "transform",
                );
              })
              .catch(() => undefined);
          }}
          onFeatherChange={(featherPx) => {
            s.commitPixelSelectionState(
              (selection: PixelSelection | null) => selection ? setSelectionFeather(selection, featherPx) : selection,
              "feather",
              "hud-feather",
            );
          }}
          onInvert={() => {
            s.commitPixelSelectionState(
              (selection: PixelSelection | null) => selection ? toggleSelectionInvert(selection) : selection,
              "invert",
            );
          }}
          onClear={() => {
            s.clearPolyLassoDraft?.();
            s.commitPixelSelectionState(null, "clear");
          }}
        />
        {!isExporting && !canvasOnlyMode ? (
          <div data-studio-shortcut-boundary="true" className={cn("pointer-events-none absolute right-3 z-[35] flex max-w-[calc(100%-1.5rem)] flex-col items-end gap-2", showRulers ? "top-7" : "top-3")}>
            <button
              type="button"
              data-testid="studio-canvas-character-bar-toggle"
              aria-pressed={charBarActive}
              aria-expanded={charBarActive}
              aria-controls="studio-canvas-character-quickbar-host"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                if (charBarActive) { setCharBarManual(false); if (charElActive) setCharDismissKey(selKey); }
                else { setCharDismissKey(null); setCharBarManual(true); }
              }}
              className={cn(
                "pointer-events-auto inline-flex min-h-11 min-w-11 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold shadow-sm [word-break:keep-all] transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                charBarActive ? "border-accent bg-accent text-on-accent" : "border-line bg-panel/95 text-fg hover:bg-raised",
              )}
            >
              <span>{charBarActive ? "캐릭터 퀵바 닫기" : "캐릭터 퀵바"}</span>
            </button>
            {charBarActive ? (
              <div id="studio-canvas-character-quickbar-host" className="pointer-events-auto max-w-full">
                <Suspense fallback={null}>
                  <LazyStudioCharacterInlineQuickBar
                    state={charState}
                    anchor={null}
                    disabled={charBarLocked}
                    onChangeExpression={(expressionId) => updateQuick({ expressionId })}
                    onChangePose={(poseId) => updateQuick({ poseId })}
                    onChangeOutfit={(outfitId) => updateQuick({ outfitId })}
                    onToggleFlipX={(flipX) => updateQuick({ flipX })}
                    onReset={() => updateQuick(DEFAULT_QUICK)}
                  />
                </Suspense>
              </div>
            ) : null}
          </div>
        ) : null}
        {pointCommentComposer ? (
          <Suspense fallback={null}>
            <StudioPointCommentComposer
              key={pointCommentComposer.commentId}
              anchor={pointCommentComposer.anchor}
              authorName={studioCommentActor.displayName}
              screenPoint={pointCommentComposer.screenPoint}
              getScreenPoint={studioPointCommentScreenProjectionHandlers.getScreenPoint}
              onCancel={cancelStudioPointCommentComposer}
              onOpenReview={() => {
                setPointCommentComposer(null);
                openStudioCommentInbox();
              }}
              onSubmit={submitStudioPointComment}
            />
          </Suspense>
        ) : null}

        {studioCommentThreadPopoverTarget
        && studioCommentThreadSession.surface === "pin-quick-reply"
        && studioCommentThreadSessionView.selectedThread ? (
          <Suspense fallback={null}>
            <StudioCommentThreadPopover
              key={studioCommentThreadPopoverTarget.pinKey}
              thread={studioCommentThreadSessionView.selectedThread}
              screenPoint={studioCommentThreadPopoverTarget.screenPoint}
              anchorElement={studioCommentThreadPopoverTarget.anchorElement}
              getScreenPoint={
                studioCommentThreadPopoverScreenProjectionHandlers.getScreenPoint
              }
              fallbackFocusTarget={wrapRef.current}
              unread={studioCommentThreadSessionView.selectedUnread}
              replyBody={studioCommentThreadSessionView.selectedDraft?.body ?? ""}
              submitting={studioCommentThreadSession.submittingMutationId !== null}
              syncing={studioTeamCommentsSyncing}
              syncError={studioCommentInteractionNotice ?? studioCommentSyncError}
              capabilities={{
                reply: studioTeamCommentsWorkId
                  ? studioTeamCommentCapabilities?.comment === true
                    && !studioLegacyCommentThreadIdSet.has(
                      studioCommentThreadSessionView.selectedThread.id
                    )
                  : !collaborationDocumentLocked,
                resolve: studioTeamCommentsWorkId
                  ? studioTeamCommentCapabilities?.resolve === true
                    && !studioLegacyCommentThreadIdSet.has(
                      studioCommentThreadSessionView.selectedThread.id
                    )
                  : !collaborationDocumentLocked,
              }}
              mutationDisabledReason={
                studioLegacyCommentThreadIdSet.has(
                  studioCommentThreadSessionView.selectedThread.id
                )
                  ? "이전 문서에 보관된 댓글이라 전체 검토함에서 읽기 전용으로 확인할 수 있어요."
                  : studioCommentThreadSessionView.replyBlockedReason === "draft-target-mismatch"
                    ? "다른 댓글에 작성 중인 답글이 있어요. 해당 핀에서 먼저 마무리해 주세요."
                    : undefined
              }
              clusterIndex={studioCommentThreadSessionView.selectedClusterIndex}
              clusterCount={studioCommentThreadSessionView.clusterThreads.length}
              unreadClusterCount={studioCommentThreadSessionView.unreadClusterCount}
              onNavigateCluster={navigateStudioCommentPinCluster}
              onReplyBodyChange={changeStudioCommentThreadReplyDraft}
              onSubmitReply={submitStudioCommentThreadReply}
              onResolveChange={changeStudioCommentThreadResolution}
              onOpenReview={openStudioCommentThreadInReview}
              onClose={closeStudioCommentThreadPopover}
            />
          </Suspense>
        ) : null}
          </div>
  );
}
