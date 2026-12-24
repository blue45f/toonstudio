import { r3c07StatusText } from "./studio-panel-extended-status-i18n";
import "./inspector/inspector-responsive.css";
import { StudioEditTargetSummary } from "./workspace/StudioEditTargetSummary";
import { StudioPinnedColorPanelSlot } from "./color/StudioPinnedColorPanelSlot";
import { ChevronRight, Loader2, Move, PanelRight } from "lucide-react";
import { Suspense, useRef, useState } from "react";

import { isStudioFillLayer } from "./fill/studio-fill-layer";
import { StudioLayerBorderEffectPanel } from "./layer/StudioLayerBorderEffectPanel";
import { StudioLayerCompsPanel } from "./layer/StudioLayerCompsPanel";
import { EMPTY_LAYER_EFFECTS_STACK } from "./layer/studio-layer-effects-stack";
import { layerNotices } from "./layer/studio-layer-notices";
import { buildPageElementsFromInstantiatedTemplate } from "./layer/studio-layer-template";
import { colorStudioLayerRows } from "./layer/studio-layer-view-color";
import { StudioLayerTonePanel } from "./layer/StudioLayerTonePanel";
import { StudioReferenceCanvasCard } from "./workspace/StudioReferenceCanvasCard";
import { CANVAS_W } from "./studio-assets";
import { containingPanel, elBounds } from "./workspace/element-geometry";
import { elementLabel } from "./workspace/element-label";
import { openStudioHelpCenter } from "./studio-help-center-channel";
import { uid } from "./workspace/studio-id";
import { normalizeStudioInspectorLayout } from "./studio-inspector-layout";
import { useStudioInspectorDockSide } from "./inspector/inspector-dock";
import { requestStudioInspectorFocus } from "./studio-inspector-focus";
import type { StudioLayerEffectsStack } from "./layer/studio-layer-effects-stack";
import type { StudioInspectorTabA11y } from "./inspector/inspector-tab-a11y";
import { executeStudioInspectorRouteTransition } from "./inspector/inspector-tool-transition";
import { isEffectivelyHidden } from "./layer/layers";
import { isIdentityHalftone } from "./studio-halftone";
import { countActiveImageLayerEffects, formatInspectorCollapsedActiveBadge } from "./studio-inspector-density";
import { studioMobileSheetSizeStyle } from "./hardware/mobile-sheet-snap";
import { resolveStudioTemplateGutterCapability } from "./project/template-gutter-layout";
import {
  DEFAULT_STUDIO_INSPECTOR_FLOATING_LAYOUT,
  loadStudioDetachablePanelState,
  saveStudioDetachablePanelState,
} from "./workspace/detachable-panels";
import { isDrawingSectionFocusTarget } from "./brush/studio-drawing-palette-focus";
import { StudioLayerNavigator } from "./studio-page-lazy-ui";
import { STUDIO_WORKSPACE_RIGHT_PANEL_WIDTH } from "./studio-workspaces";
import { STUDIO_INSPECTOR_LAYER_SPLIT_MIN_WIDTH } from "./project/workspace-layout-metrics";
import { StudioCommandSearchHost } from "./StudioCommandSearchHost";
import { StudioDetachablePanelSlot } from "./workspace/StudioDetachablePanelSlot";
import { StudioInspectorCanvasControls } from "./StudioInspectorCanvasControls";
import { StudioInspectorNavigator } from "./inspector/StudioInspectorNavigator";
import { StudioInspectorSceneEditActions } from "./studio-cuttoon-editor/StudioInspectorSceneEditActions";
import { useStudioDrawingClarity } from "./studio-cuttoon-editor/StudioDrawingClarityContext";
import {
  StudioInspectorDisabledReasons,
  StudioInspectorPageGradeSurface,
  StudioInspectorPublishPanel,
} from "./StudioInspectorUtilityPanels";
import { StudioMinimapViewportBox } from "./canvas/StudioMinimapViewportBox";
import { StudioMobileSheetHandle } from "./hardware/StudioMobileSheetHandle";

import { collectLayerBlendModeMap, resolveRestorableDeletedLayerElements, snapshotDeletedLayerElements, type RecentlyDeletedTrashEntry } from "./layer/studio-layer-quick-maintenance";
import type { StudioLayerNavigatorAction } from "./layer/StudioLayerNavigator";
import type { El } from "./studio-element-model";
import type { StudioInspectorAsideModel } from "./useStudioInspectorAsideModel";
import type { ReactNode } from "react";

import { useIsMobile } from "@/shared/hooks/use-media-query";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { cn } from "@/shared/lib/utils";

const StudioLayerEffectsStackPanel = lazyRetry(
  () => import("./layer/StudioLayerEffectsStackPanel").then((m) => ({ default: m.StudioLayerEffectsStackPanel })),
  "StudioLayerEffectsStackPanel",
);

export function StudioInspectorAsideShell({
  model,
  children,
  tabA11y,
}: {
  model: StudioInspectorAsideModel;
  children: ReactNode;
  tabA11y: StudioInspectorTabA11y;
}) {
  const bt = useBilingual("studio.workPanel");
  // 도킹 방향에 따라 캔버스와 맞닿는 쪽 테두리만 남긴다(왼쪽 도킹이면 오른쪽 테두리).
  const inspectorDockSide = useStudioInspectorDockSide();
  const {
    activeImageRasterPolicy, activateCanvasTool, advancedFillActive, applyBgPreset, applyMagicResizePreset, applyPageGrade,
    applyPaperTintBackground, bg, bgGrad, canvasControlsDisabled, canvasFlipH, canvasH, canvasW = CANVAS_W, canvasRotation,
    changeInspectorLayout, commit, currentPageId, currentTemplate, description, disarmAllPixelTools, drawMode,
    effScale, elements, ensureWebtoonGuidesLoaded, gridSize, groups, handleLayerNavigatorAction, hasPrintFrames,
    inspectorContentMode, inspectorDrawing, inspectorInteractionPolicy, inspectorLayout, inspectorTransientState,
    isMobile, layerNavigatorItems, localHiddenElementIds, magicResizeStrategy, marqueeIds, masterEditMode,
    mobileInspectorSnap, mobileSheet, onMinimapClick, onMinimapKeyDown, openFeatureTutorial, pageGrade,
    pageGradeActive, pageGradePanelOpen, panelGutter, referenceBoardItemCount, referencePanelOpen,
    onOpenReferenceCanvas, onOpenReferenceWindow, paperGrainKind, paperGrainVisible, patchEl, patchPageGrade,
    propsSheetRef, regenerateTemplate, resetPageGrade, rightPanelDisabledReasons, rightResize,
    safeMobileKeyboardInset, saving, scrollViewportStore, selectLayersFromNavigator, selected,
    selectedSupportsImageInspectorTabs, selectedId, setBg, setBgGrad, setCanvasH, setColor, setDescription,
    setGridSize, setMagicResizeStrategy, setMenu, setMobileInspectorSnap, setMobileSheet, setPageGradePanelOpen,
    setPanelGutter, setPaperGrainKind, setPaperGrainVisible, setRightPanelOpen, setSharedDocumentNotice,
    setShowAlignmentGuides, setShowGrid, setShowWebtoonGuides, setSnapEnabled, setTagsText, setTitle,
    setUnselectedImageToolsVisible, unselectedImageToolsVisible, setUserGuides, setWebtoonTheme,
    showAlignmentGuides, showGrid, showWebtoonGuides, snapEnabled, soloLayerId, tagsText, title, titleInputRef, tool,
    pendingSaveIntent, onContinuePendingSave, onClearWorkMetadataError, toggleLayerSolo, toggleLocalHidden,
    userGuides, visibleRightPanelOpen, webtoonGuides, webtoonTheme, withCanvasControlsGuard,
  } = model;
  const selectedEffectsStack = selected?.type === "image"
    ? (selected as { readonly layerEffectsStack?: StudioLayerEffectsStack }).layerEffectsStack
    : undefined;
  const activeLayerEffectCount = selected?.type === "image"
    ? countActiveImageLayerEffects({
      borderEnabled: Boolean(selected.borderEffect?.enabled),
      halftoneEnabled: Boolean(selected.halftone && !isIdentityHalftone(selected.halftone)),
      effectsStack: selectedEffectsStack?.effects,
    })
    : 0;
  const layerCompCount = model.layerComps?.length ?? 0;
  const deletedCacheRef = useRef<Map<string, El>>(new Map());
  const layerBlendModeById = collectLayerBlendModeMap(elements);
  const handleNavigatorActionWithSnapshot = (action: StudioLayerNavigatorAction) => {
    if (action.type === "delete-items") snapshotDeletedLayerElements(deletedCacheRef.current, elements, action.ids);
    handleLayerNavigatorAction(action);
  };
  const handleRestoreDeletedLayerEntry = (entry: RecentlyDeletedTrashEntry) => {
    const restored = resolveRestorableDeletedLayerElements(deletedCacheRef.current, elements, entry);
    if (restored.length > 0 && commit([...elements, ...restored])) {
      restored.forEach((el) => deletedCacheRef.current.delete(el.id));
      model.announceDrawingShortcut(layerNotices.restored(restored.length));
      return;
    }
    if (restored.length === 0) handleLayerNavigatorAction({ type: "create-group", seedIds: [], name: entry.label, activateForDrawing: true });
  };
  const handleCommitLayerBlendMode = (ids: readonly string[], mode: string) => {
    ids.forEach((id) => patchEl(id, { blendMode: mode } as Partial<El>));
  };
  const templateGutterCapability = resolveStudioTemplateGutterCapability(currentTemplate);
  /**
   * 넓은 패널(≥ 420px)에서는 대상 속성 아래에 레이어 목록을 함께 둔다(UX 감사 2026-09-02
   * §5.8 레이어). 웹툰 작업은 레이어 순서와 선택 속성을 반복해 오가는데, 두 탭이 상호 배타라
   * 왕복마다 탭 전환을 청구하고 있었다. 좁은 패널과 모바일 시트는 탭 모델을 그대로 쓴다.
   */
  const layersSplitWithProperties =
    !isMobile
    && inspectorLayout.primary === "properties"
    && rightResize.width >= STUDIO_INSPECTOR_LAYER_SPLIT_MIN_WIDTH;
  const layersPaneMounted = inspectorLayout.primary === "layers" || layersSplitWithProperties;
  const [detached, setDetached] = useState(() =>
    loadStudioDetachablePanelState("inspector")
  );
  // 떠 있는 창은 1024px부터다. 태블릿에서는 떼어 둔 값을 지우지 않고 옆에 붙여 그린다.
  const narrowScreen = useIsMobile();
  const desktopDetached = !isMobile && !narrowScreen && detached;
  // 간단한 그리기 화면의 레이어 시트는 머리 영역을 줄인 만큼 중간 높이(58dvh)로 열어, 시트를 연 채로 원고의 변화가 보이게 한다.
  const clarityActive = useStudioDrawingClarity()?.active === true;
  const tallLayersSheet = inspectorLayout.primary === "layers" && mobileInspectorSnap !== "compact" && !clarityActive;
  const setInspectorDetached = (next: boolean): void => {
    setDetached(next);
    saveStudioDetachablePanelState("inspector", next);
    if (next) setRightPanelOpen(true);
  };
  return (
    <StudioDetachablePanelSlot
      detached={desktopDetached && visibleRightPanelOpen}
      surfaceId="inspector"
      label={bt("작업 패널", "Work panel")}
      defaultLayout={DEFAULT_STUDIO_INSPECTOR_FLOATING_LAYOUT}
      minWidth={400}
      minHeight={520}
      maxWidth={1_040}
      maxHeight={1_100}
      allowedDockEdges={["left", "right"]}
      onClose={() => setRightPanelOpen(false)}
    >
        <section
          id="studio-inspector"
          ref={propsSheetRef}
          role={isMobile ? "dialog" : "region"}
          aria-modal={isMobile && mobileSheet === "props" ? true : undefined}
          data-studio-sheet-id="props"
          data-studio-inspector-primary={inspectorLayout.primary}
          data-studio-inspector-essential-budget="5-9"
          data-studio-panel-detached={desktopDetached ? "true" : undefined}
          data-studio-mobile-sheet={isMobile && mobileSheet === "props" ? "true" : undefined}
          data-studio-sheet-snap={isMobile ? mobileInspectorSnap : undefined}
          data-popup-kind={isMobile && mobileSheet === "props" ? "sheet" : undefined}
          aria-label={bt("작업 패널", "Work panel")}
          tabIndex={-1}
          inert={isMobile && mobileSheet !== "props" ? true : undefined}
          className={cn(
            "flex min-h-0 flex-col gap-2 overscroll-contain [scrollbar-gutter:stable]",
            "fixed inset-x-0 bottom-0 z-[60] overflow-y-auto rounded-t-3xl border border-line bg-panel p-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-2xl transition-[transform,height,max-height] ease-[var(--ease-drawer)] motion-reduce:transition-none [:root[data-input-modality=keyboard]_&]:transition-none",
            "lg:static lg:z-auto lg:max-h-none lg:min-h-0 lg:flex-none lg:self-stretch lg:overflow-y-auto lg:rounded-none lg:border lg:border-y-0 lg:border-line lg:bg-panel/50 lg:p-2 lg:shadow-none lg:transition-none lg:translate-y-0",
            inspectorDockSide === "left" ? "lg:border-l-0" : "lg:border-r-0",
            mobileSheet === "props" ? "translate-y-0 duration-300" : "translate-y-full duration-200",
            desktopDetached && "lg:h-full lg:w-full lg:flex-1 lg:self-auto lg:border-0 lg:bg-transparent lg:p-0",
            !visibleRightPanelOpen && "lg:hidden",
            inspectorDrawing &&
              inspectorLayout.primary === "properties" && !layersSplitWithProperties &&
              "lg:overflow-hidden"
          )}
          style={
            isMobile
              ? {
                  bottom: safeMobileKeyboardInset,
                  ...studioMobileSheetSizeStyle(
                    mobileInspectorSnap,
                    safeMobileKeyboardInset,
                    tallLayersSheet ? "min(38rem, calc(100dvh - env(safe-area-inset-top) - 0.75rem))" : undefined,
                  ),
                }
              : desktopDetached
                ? { width: "100%", minWidth: 0 }
                : { width: rightResize.width, minWidth: STUDIO_WORKSPACE_RIGHT_PANEL_WIDTH.minimum, maxWidth: "100%" }
          }
        >
          <div
            data-studio-inspector-sticky-header="true"
            className="sticky top-0 z-10 -mx-2.5 -mt-2.5 flex shrink-0 flex-col gap-1.5 border-b border-line bg-panel px-2.5 pb-1.5 pt-2.5 lg:-mx-2 lg:-mt-2 lg:px-2 lg:pt-2"
          >
          <StudioCommandSearchHost
            hideTrigger={isMobile}
            pendingRequest={model.commandSearchRequest}
            onRequestHandled={model.onCommandSearchRequestHandled}
            onReadyChange={model.onCommandSearchHostReadyChange}
            onRequestOpen={() => setRightPanelOpen(true)}
            inspectorContext={{
              hasSelection: inspectorContentMode === "selection",
              selectedType:
                inspectorContentMode === "selection" ? selected?.type ?? null : null,
              drawing: inspectorDrawing,
              drawingToolPropertiesAvailable:
                drawMode !== "shape" && drawMode !== "pixel",
              imageToolsAvailable: true,
              insideCut: Boolean(selected && containingPanel(selected, elements)),
            }}
            trailing={
              isMobile ? null : (
                <div className="mr-1 hidden shrink-0 items-center gap-1 lg:flex">
                  <button
                    type="button"
                    data-inspector-priority="chrome"
                    data-inspector-control-id="shell.detach"
                    onClick={() => setInspectorDetached(!detached)}
                    aria-label={detached
                      ? bt("작업 패널을 오른쪽 패널에 붙이기", "Dock the work panel on the right")
                      : bt("작업 패널을 창으로 분리", "Open the work panel in its own window")}
                    aria-pressed={desktopDetached}
                    className="inline-flex min-h-11 min-w-11 items-center gap-1 rounded-lg px-2 text-xs font-medium text-fg-2 [word-break:keep-all] transition-colors hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                    title={detached ? bt("오른쪽 패널에 붙이기", "Dock on the right") : bt("자유 배치 창으로 분리", "Open in its own window")}
                  >
                    {detached ? <PanelRight size={14} aria-hidden /> : <Move size={14} aria-hidden />}
                    {detached ? bt("붙이기", "Dock") : bt("분리", "Undock")}
                  </button>
                  <button
                    type="button"
                    data-inspector-priority="chrome"
                    data-inspector-control-id="shell.collapse"
                    onClick={() => setRightPanelOpen(false)}
                    aria-label={bt("작업 패널 접기", "Collapse the work panel")}
                    className="inline-flex min-h-11 min-w-11 items-center gap-0.5 rounded-lg px-2 text-xs font-medium text-fg-2 [word-break:keep-all] transition-colors hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                    title={bt("작업 패널 접기", "Collapse the work panel")}
                  >
                    {bt("접기", "Collapse")} <ChevronRight size={14} aria-hidden />
                  </button>
                </div>
              )
            }
            onNavigateInspector={(route, focusTarget) => {
              setRightPanelOpen(true);
              const drawingFocusTarget = focusTarget
                ? isDrawingSectionFocusTarget(focusTarget)
                : false;
              if (drawingFocusTarget) activateCanvasTool("draw", "pen");
              // Command Search and other deep links can request an image-tool route while a
              // text/frame (or no) layer is selected. Preserve that explicit intent so the
              // recovery surface mounts instead of advertising a route that appears to do nothing.
              const imageRouteRequested =
                route.primary === "properties" && route.image !== undefined;
              if (imageRouteRequested) {
                if (inspectorDrawing) activateCanvasTool("select");
                if (!selectedSupportsImageInspectorTabs) {
                  setUnselectedImageToolsVisible(true);
                }
              }
              changeInspectorLayout(
                normalizeStudioInspectorLayout({ ...inspectorLayout, ...route }),
              );
              const focusTargetAvailable = focusTarget && (
                drawingFocusTarget
                || focusTarget.startsWith("canvas.")
                || inspectorContentMode === "selection"
              );
              if (focusTargetAvailable) {
                globalThis.requestAnimationFrame?.(() => {
                  requestStudioInspectorFocus(focusTarget);
                });
              }
            }}
            onOpenTutorial={(tutorialId) => openFeatureTutorial(tutorialId)}
            onExpandPalette={(paletteId) => {
              setRightPanelOpen(true);
              activateCanvasTool("draw", "pen");
              changeInspectorLayout(
                normalizeStudioInspectorLayout({
                  ...inspectorLayout,
                  primary: "properties",
                }),
              );
              globalThis.requestAnimationFrame?.(() => {
                requestStudioInspectorFocus(
                  paletteId === "sub-tools"
                    ? "palette.sub-tools"
                    : "palette.tool-properties",
                );
              });
            }}
            onOpenHelp={(_helpNodeId, commandId) =>
              openStudioHelpCenter({
                section: "current-tool",
                toolCommandId: commandId,
              })
            }
          />
          <StudioInspectorNavigator
            layout={inspectorLayout}
            tabA11y={tabA11y}
            selectedType={
              inspectorContentMode === "selection" ? selected?.type ?? null : null
            }
            selectionLabel={
              inspectorContentMode === "selection" && selected
                ? elementLabel(selected)
                : null
            }
            selectionCount={
              inspectorContentMode === "selection"
                ? Math.max(1, marqueeIds.length)
                : 0
            }
            drawing={inspectorDrawing}
            drawingToolPropertiesAvailable={
              drawMode !== "shape" && drawMode !== "pixel"
            }
            imageToolsAvailable={
              marqueeIds.length <= 1 &&
              (selectedSupportsImageInspectorTabs || unselectedImageToolsVisible)
            }
            imageToolsStatusLabel={activeImageRasterPolicy?.statusLabel}
            imageToolsStatusDescription={activeImageRasterPolicy?.description}
            imageToolsStatusTone={
              activeImageRasterPolicy?.state === "ready"
                ? "good"
                : activeImageRasterPolicy?.selectable
                  ? "accent"
                  : activeImageRasterPolicy
                    ? "warn"
                    : undefined
            }
            layerCount={elements.length}
            layersIntegrated={layersSplitWithProperties}
            mobileSheetHandle={isMobile ? (
              <StudioMobileSheetHandle
                active={mobileSheet === "props"}
                kind="props"
                label={bt("작업 패널", "Work panel")}
                onDismiss={() => setMobileSheet(null)}
                onSnapChange={setMobileInspectorSnap}
                sheetRef={propsSheetRef}
                snap={mobileInspectorSnap}
              />
            ) : undefined}
            onRequestClose={() => setMobileSheet(null)}
            onChange={(next) => {
              executeStudioInspectorRouteTransition(
                {
                  current: inspectorLayout,
                  next,
                  transient: inspectorTransientState,
                  drawing: inspectorDrawing,
                },
                {
                  disarm: disarmAllPixelTools,
                  navigate: changeInspectorLayout,
                },
              );
            }}
          />
          </div>
          <StudioInspectorSceneEditActions
            active={
              inspectorLayout.primary === "properties"
              && inspectorContentMode === "selection"
              && marqueeIds.length <= 1
            }
            selected={selected}
            gate={inspectorInteractionPolicy.selection}
            selectedBg3dEditSource={model.selectedBg3dEditSource}
            onEditVrmElement={model.onEditVrmElement}
            setBg3dInitialScene={model.setBg3dInitialScene}
            setBg3dInitialDataUrl={model.setBg3dInitialDataUrl}
            setBg3dInitialElementId={model.setBg3dInitialElementId}
            setBg3dOpen={model.setBg3dOpen}
          />
          {inspectorLayout.primary === "layers" ? null : <StudioInspectorDisabledReasons reasons={rightPanelDisabledReasons} />}
          {inspectorLayout.primary === "properties" ? <StudioEditTargetSummary model={model} /> : null}
          <StudioPinnedColorPanelSlot />
          <StudioInspectorCanvasControls
            background={bg}
            backgroundGradient={bgGrad}
            canvasHeight={canvasH} canvasWidth={canvasW} hasPrintFrames={hasPrintFrames}
            controlsDisabled={canvasControlsDisabled}
            controlsDisabledReason={inspectorInteractionPolicy.page.reason}
            gridSize={gridSize}
            hidden={
              inspectorLayout.primary !== "document" ||
              inspectorLayout.document !== "canvas"
            }
            panelId={tabA11y.document.canvas.panelId}
            panelLabelledBy={`${tabA11y.primary.document.tabId} ${tabA11y.document.canvas.tabId}`}
            magicResizeStrategy={magicResizeStrategy}
            masterEditMode={masterEditMode}
            panelGutter={panelGutter}
            paperGrainKind={paperGrainKind}
            paperGrainVisible={paperGrainVisible}
            showAlignmentGuides={showAlignmentGuides}
            showGrid={showGrid}
            showWebtoonGuides={showWebtoonGuides}
            snapEnabled={snapEnabled}
            templateGutterUnavailableReason={
              templateGutterCapability.supported ? null : templateGutterCapability.reason
            }
            userGuides={userGuides}
            webtoonGuides={webtoonGuides}
            webtoonTheme={webtoonTheme}
            onAddUserGuide={withCanvasControlsGuard((type, pos?: number) =>
              setUserGuides((current) => [
                ...current,
                {
                  id: uid(),
                  type,
                  pos: pos ?? (type === "v" ? canvasW / 2 : canvasH / 2),
                },
              ])
            )}
            onApplyBackgroundPreset={withCanvasControlsGuard(applyBgPreset)}
            onApplyMagicResizePreset={withCanvasControlsGuard(applyMagicResizePreset)}
            onBackgroundChange={withCanvasControlsGuard(setBg)}
            onCanvasHeightDelta={withCanvasControlsGuard((delta: number) =>
              setCanvasH((height) => height + delta)
            )}
            onClearUserGuides={withCanvasControlsGuard(() => setUserGuides([]))}
            onDeleteUserGuide={withCanvasControlsGuard((nextId) =>
              setUserGuides((current) =>
                current.filter((guide) => guide.id !== nextId)
              )
            )}
            onGradientChange={withCanvasControlsGuard(setBgGrad)}
            onGridSizeChange={withCanvasControlsGuard(setGridSize)}
            onMagicResizeStrategyChange={withCanvasControlsGuard(setMagicResizeStrategy)}
            onMoveUserGuide={withCanvasControlsGuard((id, pos: number) =>
              setUserGuides((current) =>
                current.map((guide) =>
                  guide.id === id ? { ...guide, pos } : guide
                )
              )
            )}
            onOpenBackgroundEditor={withCanvasControlsGuard(() => setMenu("bgFill"))}
            onPaperGrainKindChange={withCanvasControlsGuard(setPaperGrainKind)}
            onPaperGrainVisibleChange={withCanvasControlsGuard(setPaperGrainVisible)}
            onApplyPaperTintBackground={withCanvasControlsGuard(applyPaperTintBackground)}
            onPanelGutterChange={withCanvasControlsGuard((nextGutter) => {
              if (!currentTemplate || !templateGutterCapability.supported) return;
              const nextElements = regenerateTemplate(currentTemplate, nextGutter);
              if (!nextElements) return;
              setPanelGutter(nextGutter);
              setSharedDocumentNotice(null);
              commit(nextElements);
            })}
            onShowAlignmentGuidesChange={withCanvasControlsGuard(setShowAlignmentGuides)}
            onShowGridChange={withCanvasControlsGuard(setShowGrid)}
            onShowWebtoonGuidesChange={withCanvasControlsGuard((visible: boolean) => {
              if (visible) ensureWebtoonGuidesLoaded();
              setShowWebtoonGuides(visible);
            })}
            onSnapEnabledChange={withCanvasControlsGuard(setSnapEnabled)}
            onWarmWebtoonGuides={withCanvasControlsGuard(() => ensureWebtoonGuidesLoaded())}
            onWebtoonThemeChange={withCanvasControlsGuard((theme) => {
              setWebtoonTheme(theme);
              setSharedDocumentNotice(null);
            })}
          />
          <StudioInspectorPageGradeSurface
            active={
              inspectorLayout.primary === "document" &&
              inspectorLayout.document === "grade"
            }
            expanded={pageGradePanelOpen}
            panelId={tabA11y.document.grade.panelId}
            panelLabelledBy={`${tabA11y.primary.document.tabId} ${tabA11y.document.grade.tabId}`}
            grade={pageGrade}
            gradeActive={pageGradeActive}
            gate={inspectorInteractionPolicy.page}
            onApplyPreset={applyPageGrade}
            onExpandedChange={setPageGradePanelOpen}
            onPatch={patchPageGrade}
            onReset={resetPageGrade}
          />
          {children}
          <div
            id={tabA11y.primary.layers.panelId}
            // 분할 모드에서는 탭패널이 아니라 대상 탭 아래 붙는 보조 영역이다 — 탭패널로 두면
            // 선택되지 않은 탭이 패널을 하나 더 가리키게 된다.
            role={layersSplitWithProperties ? "region" : "tabpanel"}
            aria-labelledby={layersSplitWithProperties ? undefined : tabA11y.primary.layers.tabId}
            aria-label={layersSplitWithProperties ? bt("레이어", "Layers") : undefined}
            data-studio-inspector-layers-split={layersSplitWithProperties ? "true" : undefined}
            hidden={!layersPaneMounted}
            className={cn(
              "flex shrink-0 flex-col gap-2",
              layersSplitWithProperties && "mt-1 border-t border-line/60 pt-2",
            )}
          >
            {layersPaneMounted ? (
              <>
                {/* Keep the list's viewport independent of the option panels below it.
                    Sharing a fixed height let layer comps shrink the list to zero on mobile.
                    선택 도구 막대가 뜨면 높이를 늘린다. 고정하면 목록이 12px까지 눌렸다. */}
                <div className={cn(
                  "flex shrink-0 flex-col *:flex-1",
                  layersSplitWithProperties
                    ? "min-h-[max(14rem,min(22rem,38dvh))]"
                    : "min-h-[max(18rem,min(31rem,54dvh))] lg:min-h-[max(18rem,calc(100dvh-28rem))]",
                )}>
                  <Suspense
                    fallback={
                      <div
                        role="status"
                        aria-live="polite"
                        className="grid h-full min-h-72 place-items-center rounded-xl border border-line bg-panel/40 px-4 text-center"
                      >
                        <span className="inline-flex items-center gap-2 text-xs font-semibold text-fg-3">
                          <Loader2
                            size={15}
                            className="animate-spin motion-reduce:animate-none"
                            aria-hidden
                          />
                          {r3c07StatusText("studio.panelStatus.r3c07.inspectorAside.layerExplorerLoading", "레이어 탐색기 불러오는 중")}
                        </span>
                      </div>
                    }
                  >
                    <StudioLayerNavigator
                      items={layerNavigatorItems}
                      groups={masterEditMode ? [] : groups}
                      selectedIds={marqueeIds.length > 0 ? marqueeIds : selectedId ? [selectedId] : []}
                      pageKey={`${masterEditMode ? "master" : currentPageId}:${layersSplitWithProperties ? "split" : inspectorLayout.primary}`}
                      livePageId={masterEditMode ? null : currentPageId}
                      readOnly={inspectorInteractionPolicy.global.disabled}
                      groupingDisabled={masterEditMode}
                      localHiddenIds={localHiddenElementIds}
                      onToggleLocalHidden={toggleLocalHidden}
                      soloLayerId={soloLayerId}
                      onToggleLayerSolo={toggleLayerSolo}
                      blendModeById={layerBlendModeById}
                      onCommitBlendMode={handleCommitLayerBlendMode}
                      onRestoreDeletedEntry={handleRestoreDeletedLayerEntry}
                      drawingToolActive={(tool === "draw" || (advancedFillActive && (selected?.type !== "image" || isStudioFillLayer(selected.id)))) && !masterEditMode}
                      onSelectionChange={selectLayersFromNavigator}
                      onAction={handleNavigatorActionWithSnapshot}
                    />
                  </Suspense>
                </div>
                {/* 목록 위에 두면 잠긴 레이어를 고를 때마다 누른 행이 아래로 밀린다. */}
                {inspectorLayout.primary === "layers" ? <StudioInspectorDisabledReasons reasons={rightPanelDisabledReasons} /> : null}
                {/* 비파괴 경계·톤·효과 스택 — 접힌 <details> 요약에 활성 카운트 배지 노출 */}
                {selected?.type === "image" ? (
                  <details
                    data-studio-inspector-collapsible="layer-effects"
                    open={activeLayerEffectCount > 0 || undefined}
                    className="rounded-lg border border-line bg-card/50"
                  >
                    <summary
                      data-inspector-priority="chrome"
                      data-inspector-control-id="layers.effects-disclosure"
                      className="sticky top-0 z-[5] flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg bg-panel px-2.5 py-2 text-xs font-semibold text-fg-2 [word-break:keep-all] hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                    >
                      <span>{bt("레이어 효과 · 톤", "Layer effects · tone")}</span>
                      <span
                        data-studio-collapsed-badge="layer-effects"
                        className="rounded-[6px] border border-line bg-raised px-1.5 py-0.5 font-mono text-xs tabular-nums text-fg-2"
                      >
                        {formatInspectorCollapsedActiveBadge(activeLayerEffectCount, { unitLabel: bt("활성", "Active"), emptyLabel: bt("꺼짐", "Off") })}
                      </span>
                    </summary>
                    <div className="flex flex-col gap-2 p-2 pt-1">
                      <StudioLayerBorderEffectPanel
                        value={selected.borderEffect}
                        disabled={inspectorInteractionPolicy.global.disabled}
                        onChange={(next) => patchEl(selected.id, { borderEffect: next } as Partial<El>)}
                      />
                      <StudioLayerTonePanel
                        value={selected.halftone}
                        disabled={inspectorInteractionPolicy.global.disabled}
                        onChange={(next) => patchEl(selected.id, { halftone: next } as Partial<El>)}
                      />
                      {!inspectorInteractionPolicy.global.disabled ? (
                        <Suspense fallback={null}>
                          <StudioLayerEffectsStackPanel
                            stack={selectedEffectsStack ?? EMPTY_LAYER_EFFECTS_STACK}
                            blendMode={selected.blendMode ?? "source-over"}
                            onCommitBlendMode={(mode) =>
                              patchEl(selected.id, { blendMode: mode } as Partial<El>)
                            }
                            onChange={(nextStack) =>
                              patchEl(selected.id, { layerEffectsStack: nextStack } as Partial<El>)
                            }
                          />
                        </Suspense>
                      ) : null}
                    </div>
                  </details>
                ) : null}
                {/* 레이어 콤프 · 템플릿 */}
                <details
                  data-studio-inspector-collapsible="layer-comps"
                  open={layerCompCount > 0 || undefined}
                  className="rounded-lg border border-line bg-card/50"
                >
                  <summary
                    data-inspector-priority="chrome"
                    data-inspector-control-id="layers.comps-disclosure"
                    className="sticky top-0 z-[5] flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg bg-panel px-2.5 py-2 text-xs font-semibold text-fg-2 [word-break:keep-all] hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                  >
                    <span>{bt("레이어 콤프 · 템플릿", "Layer views · templates")}</span>
                    <span
                      data-studio-collapsed-badge="layer-comps"
                      className="rounded-[6px] border border-line bg-raised px-1.5 py-0.5 font-mono text-xs tabular-nums text-fg-2"
                    >
                      {formatInspectorCollapsedActiveBadge(layerCompCount, { unitLabel: bt("저장", "Saved"), emptyLabel: bt("0개", "0") })}
                    </span>
                  </summary>
                  <div className="p-2 pt-1">
                    <StudioLayerCompsPanel
                      key={currentPageId}
                      comps={model.layerComps ?? []}
                      groups={groups}
                      disabled={masterEditMode || inspectorInteractionPolicy.global.disabled}
                      onCompsChange={model.onChangeLayerComps}
                      onCaptureComp={model.onCaptureLayerComp}
                      layers={elements.map((element) => ({
                        id: element.id,
                        visible: !element.hidden,
                        opacity: element.opacity ?? 1,
                        blendMode: element.blendMode ?? "source-over",
                        groupId: element.groupId,
                      }))}
                      onApplyComp={model.onApplyLayerComp}
                      lineArt={{ elements, groups, width: canvasW, height: canvasH, theme: webtoonTheme, selectedIds: marqueeIds.length > 0 ? marqueeIds : selectedId ? [selectedId] : [] }}
                      onBatchExportPlan={(plan) => void model.onBatchExportLayerComps?.(plan)}
                      onApplyLayerTemplate={(inst, tpl) => {
                        setSharedDocumentNotice(null);
                        const nextEls = buildPageElementsFromInstantiatedTemplate(inst, { width: canvasW, height: canvasH });
                        commit([...elements, ...nextEls], { groups: [...groups, ...inst.groups] });
                        // «파란선 러프»처럼 파란선으로 정한 레이어는 화면에서 파랗게 보인다.
                        colorStudioLayerRows(inst.layers.filter(({ expressionColor }) => expressionColor?.layerColorTint.enabled).map(({ id }) => id), true, nextEls);
                        model.announceDrawingShortcut(`${tpl.name} (${inst.layers.length})`);
                      }}
                    />
                  </div>
                </details>
              </>
            ) : null}
          </div>

          {/* 미니맵 / 네비게이터 */}
          <div
            id={tabA11y.document.navigator.panelId}
            role="tabpanel"
            aria-labelledby={`${tabA11y.primary.document.tabId} ${tabA11y.document.navigator.tabId}`}
            hidden={
              inspectorLayout.primary !== "document" ||
              inspectorLayout.document !== "navigator"
            }
            className="rounded-xl border border-line bg-panel/40 p-3"
          >
            <p className="sticky top-0 z-[5] mb-2 border-b border-line/60 bg-panel py-1 text-xs font-semibold text-fg-2">{bt("미니맵 / 네비게이터", "Minimap / navigator")}</p>
            <div className="flex justify-center bg-canvas/30 rounded-xl p-2 border border-line/50">
              <div
                role="button"
                tabIndex={0}
                aria-label={bt("미니맵: 클릭하거나 끌어서 캔버스 이동, 방향키로 스크롤", "Minimap: click or drag to move the canvas, arrow keys to scroll")}
                onClick={onMinimapClick}
                // Figma/Procreate식 드래그 스크럽: 포인터를 잡은 채 끌면 뷰포트가 연속으로 따라온다.
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                }}
                onPointerMove={(e) => {
                  if (e.buttons !== 1) return;
                  onMinimapClick(e as unknown as React.MouseEvent<HTMLDivElement>);
                }}
                onKeyDown={onMinimapKeyDown}
                style={{
                  width: `${Math.round(Math.min(120, 320 * (canvasW / Math.max(1, canvasH))))}px`,
                  height: `${Math.round(Math.min(320, 120 * (canvasH / canvasW)))}px`,
                  background: bgGrad ? `linear-gradient(${bgGrad[0]}, ${bgGrad[1]})` : bg,
                  position: "relative",
                  cursor: "pointer",
                  overflow: "hidden",
                }}
                className="touch-none rounded border border-line shadow-inner"
              >
                {/* Render panels/frames — hidden 탭패널일 땐 요소별 박스 생성을 건너뛴다
                    (요소 수에 비례하는 커밋당 jsxDEV 비용이 미니맵을 안 보는 동안에도 나가던 것). */}
                {inspectorLayout.primary === "document" && inspectorLayout.document === "navigator"
                  ? elements.map((el) => {
                  if (isEffectivelyHidden(el, groups) || localHiddenElementIds.has(el.id)) return null;
                  const bounds = elBounds(el);
                  const pctX = (bounds.x / canvasW) * 100;
                  const pctY = (bounds.y / canvasH) * 100;
                  const pctW = (bounds.w / canvasW) * 100;
                  const pctH = (bounds.h / canvasH) * 100;

                  // 디자인 토큰만 사용(스톡 Tailwind 팔레트 금지) — 레이어 패널의 색 의미와 정렬.
                  let colorClass = "bg-accent/40";
                  if (el.type === "frame") colorClass = "border border-bad/50 bg-bad/10";
                  else if (el.type === "text") colorClass = "bg-accent-2/50";
                  else if (el.type === "bubble") colorClass = "bg-warn/50";
                  else if (el.type === "draw") colorClass = "bg-good/30";

                  return (
                    <div
                      key={`mini-${el.id}`}
                      className={cn("absolute rounded-sm pointer-events-none", colorClass)}
                      style={{
                        left: `${pctX}%`,
                        top: `${pctY}%`,
                        width: `${pctW}%`,
                        height: `${pctH}%`,
                      }}
                    />
                  );
                })
                  : null}
                {/* Render scroll window box — 액센트 프레임 + 바깥 영역 딤(오버플로 히든 활용).
                    팬 중에도 프레임 정확도를 지켜야 하므로 살아 있는 스크롤 스토어를 구독하는
                    전용 리프로 분리했다(이 박스만 다시 그려지고 인스펙터 렌더는 없다). */}
                <StudioMinimapViewportBox
                  store={scrollViewportStore}
                  canvasHeight={canvasH} canvasWidth={canvasW}
                  effScale={effScale}
                  canvasFlipH={canvasFlipH}
                  canvasRotation={canvasRotation}
                />
              </div>
            </div>

            <div className="mt-3">
              <StudioReferenceCanvasCard
                itemCount={referenceBoardItemCount}
                open={referencePanelOpen}
                onOpenCanvas={onOpenReferenceCanvas}
                onOpenWindow={onOpenReferenceWindow}
              />
            </div>
          </div>
          <StudioInspectorPublishPanel
            active={inspectorLayout.primary === "publish"}
            panelId={tabA11y.primary.publish.panelId}
            panelLabelledBy={tabA11y.primary.publish.tabId}
            autoFocusTitle={
              pendingSaveIntent !== null && (!isMobile || mobileSheet === "props")
            }
            description={description}
            readOnly={inspectorInteractionPolicy.global.disabled}
            tags={tagsText}
            title={title}
            titleInputRef={titleInputRef}
            pendingSaveIntent={pendingSaveIntent}
            saving={saving}
            onContinuePendingSave={onContinuePendingSave}
            onDescriptionChange={(value) => {
              setDescription(value);
              onClearWorkMetadataError();
              setSharedDocumentNotice(null);
            }}
            onTagsChange={(value) => {
              setTagsText(value);
              onClearWorkMetadataError();
              setSharedDocumentNotice(null);
            }}
            onTitleChange={(value) => {
              setTitle(value);
              onClearWorkMetadataError();
              setSharedDocumentNotice(null);
            }}
          />
        </section>
    </StudioDetachablePanelSlot>
  );
}
