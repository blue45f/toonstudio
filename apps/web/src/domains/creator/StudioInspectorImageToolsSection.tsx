import { lazyRetry } from "@/shared/lib/lazy-retry";
import { Suspense } from "react";
import { useStudioAutoColorLayerPairHost } from "./fill/useStudioAutoColorLayerPairHost";
import { runStudioAutoColorWorkflowWorker } from "./fill/studio-auto-color-workflow-runner";
import { useStudioPersonalImageRoute } from "./ai/studio-ai-personal-image-route";
import { StudioRadianceExportButton } from "./canvas/StudioRadianceExportButton";
import { DEFAULT_STUDIO_ADVANCED_FILL_SETTINGS } from "./fill/advanced-fill-settings";
import { fillText } from "./fill/advanced-fill-text";
import { isCropRectNoop, initialCropRect, cropAspectRatio, applyCropAspect } from "./selection/crop";
import { uid } from "./workspace/studio-id";
import { studioWorkspaceDocumentIdentity } from "./project/workspace-route";
import { imageToolReason } from "./inspector/image-tool-reasons";
import { executeStudioInspectorArmedChange, executeStudioInspectorArmedToggle } from "./inspector/inspector-tool-transition";
import { studioBrushInHand } from "./inspector/studio-brush-in-hand";
import { useI18n } from "@/shared/lib/i18n";
import { LIQUIFY_RADIUS_RANGE, LIQUIFY_STRENGTH_RANGE } from "./filter/liquify-contract";
import { updateStudioLiquifyStrokeDynamics, useStudioLiquifyStrokeDynamics } from "./liquify/studio-liquify-stroke-dynamics-store";
import { studioLiquifyAdjustHandler, useStudioLiquifyAdjustPercent } from "./liquify/studio-liquify-adjust-store";
import {
  StudioAiColorizePanel,
  StudioOnnxLineExtractPanel, StudioColorPalettePanel, StudioFloodFillPanel, StudioAutoColorHintsPanel,
  StudioLineCleanupPanel, StudioSelectionToolsPanel, StudioQuickMaskPanel,
  StudioSmudgePanel, StudioDodgeBurnPanel, StudioWetMixPanel, StudioLiquifyPanel, StudioHealClonePanel,
  StudioHistoryBrushPanel, StudioLayerMaskPanel, StudioFilterMaskPanel, StudioCropPanel, StudioPuppetWarpPanel,
} from "./studio-page-lazy-ui";
import { isPuppetWarpNoop, removePuppetPin, resetPuppetPinPositions, rotatePuppetPin, togglePuppetPinLock } from "./workspace/puppet-warp";
import {
  setSelectionFeather, toggleSelectionInvert, emptyPixelSelection, removeLastSubpath, selectAllPixels,
  expandContractSelection, rotateSelection, flipSelection, translateSelection, scaleSelection, isSelectionUsable,
} from "./studio-selection-tools";
import { StudioGapRepairPenControl } from "./selection/StudioGapRepairPenControl";
import { StudioSelectionFrameScale } from "./selection/StudioSelectionFrameScale";
import { useStudioSelectionBorderDraw } from "./selection/useStudioSelectionBorderDraw";
import { StudioBgRemoveButton } from "./StudioBgRemoveButton";
import { StudioRasterVectorizeButton } from "./StudioRasterVectorizeButton";
import { StudioAiColorizeExtras } from "./ai/StudioAiColorizeExtras";
import { StudioPanelLoading } from "./StudioLazySurfaceFallback";
import { StudioMagicWandPanel } from "./selection/StudioMagicWandPanel";
import { StudioOnnxInspectorImageTools } from "./ai/StudioOnnxInspectorImageTools";
import { StudioInspectorImageAdjustments } from "./image-adjustments/StudioInspectorImageAdjustments";
import { StudioFreeImageLayerEditLauncher } from "./ai/StudioFreeImageLayerEditLauncher";
import { StudioSelectionWorkbenchPanel } from "./StudioSelectionWorkbenchPanel";
import { StudioRasterToolRecoveryPanel, StudioInspectorFilterLauncher, StudioInspectorPixelSelectionLauncher } from "./StudioRasterToolRecoveryPanel";

import type { El } from "./studio-element-model";
import type { StudioInspectorAsideModel } from "./useStudioInspectorAsideModel";
import type { StudioInspectorTabA11y } from "./inspector/inspector-tab-a11y";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const StudioAdvancedRasterTransformSection = lazyRetry(() =>
  import("./transform/StudioAdvancedRasterTransformSection").then((m) => ({ default: m.StudioAdvancedRasterTransformSection })), "StudioAdvancedRasterTransformSection");
const StudioColorizeMaskHostSection = lazyRetry(() =>
  import("./fill/studio-colorize-mask-host").then((m) => ({ default: m.StudioColorizeMaskHostSection })), "StudioColorizeMaskHostSection");

export function StudioInspectorSelectedImageTools({
  model,
  tabA11y,
}: {
  model: StudioInspectorAsideModel;
  tabA11y: StudioInspectorTabA11y;
}) {
  const bt = useBilingual("studio.imageTools");
  const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) => formatI18nTemplate(bt(ko, en), values);
  const {
    activatePixelSelectionToolFromInspector, activeImageInspectorTab, activeInspectorPixelSelectionTool,
    addFilterMask, addLayerMask, advancedFillActive, advancedFillBusy, advancedFillPreview,
    advancedFillReferenceLayerCount, advancedFillSettings, advancedFillColorDropView, advancedFillStatus,
    advancedFillUnsupportedReason, advancedFillVisibleRasterCount, aiColorizeBusy, aiColorizeError,
    aiColorizeExtras, aiColorizePrompt, aiSettings, applyContentAwareFill, applyCropToSelectedImage,
    applyPixelSelectionAdjust, applyPixelSelectionContentTransform, applySelectionFrameScale, applyPuppetWarpToSelectedImage,
    autoColorCanvasSeedHit, autoColorCanvasSeedHits, autoColorScribbleCanvasArmed,
    clearHealCloneSource, clearPolyLassoDraft, color, colorRangeFuzziness, colorRangePickActive,
    colorRangePreviewEnabled, colorRangeSamples, commit, commitPixelSelectionState, commitQuickMask,
    createLayerMaskFromSelection, cropAspect, cropBusy, cropRect, deleteFilterMask, deleteLayerMask,
    disarmAllPixelTools, dodgeBurnActive, dodgeBurnExposure, dodgeBurnHardness,
    dodgeBurnMode, dodgeBurnRadius, dodgeBurnRange, dodgeBurnSponge, elements,
    enterQuickMask, exitQuickMask, extractPixelSelectionToLayer, filterMaskBusy,
    filterMaskHardness, filterMaskPaintActive, filterMaskPaintMode, filterMaskRadius, filterMaskStrength,
    handleRasterRecovery, healCloneAligned, healCloneBusy, healCloneHardness, healCloneOpacity,
    healCloneRadius, healCloneSourceAnchor, healCloneTool, historyBrushActive, historyBrushBusy,
    historyBrushHardness, historyBrushOpacity, historyBrushRadius, historyBrushSourceSrc, historyPanelOpen,
    inspectorInteractionPolicy, inspectorLayout, invertFilterMask, invertLayerMask, invertQuickMask,
    layerMaskBusy, layerMaskHardness, layerMaskPaintActive, layerMaskPaintMode, layerMaskRadius,
    layerMaskStrength, liquifyActive, liquifyBusy, liquifyMode, liquifyRadius, liquifyStrength,
    onAutoColorPlanImageSize, onCancelColorize, onColorizeSelected, onQuickMaskTintColorChange, onQuickMaskTintOpacityChange,
    onTogglePixelMagneticLasso, openFeatureTutorial, openStudioFilter, openStudioLayerLift, patchEl,
    pixelBrushRadius, pixelBusy, pixelCombine, pixelMagneticLasso, pixelSel, pixelSelectionCanRedo,
    pixelSelectionCanUndo, pixelSelectionCanRestore, pixelTool, polyLassoSession, puppetWarpActive, puppetWarpBusy, puppetWarpPins,
    quickMaskActive, quickMaskBrushMode, quickMaskHardness, quickMaskOpacity, quickMaskRadius,
    quickMaskTintColor, quickMaskTintOpacity, quickSelectTolerance, rasterAvailability,
    redoPixelSelectionState, resetPixelSelectionState, runColorRangeApply, selected,
    selectedImageHasActiveFilters, selectedReadableImageSource, selectedWorkAssetDestructiveEditReason,
    setAdvancedFillPreview, setAdvancedFillStatus, setAiColorizePrompt, setAutoColorCanvasSeedHit,
    setAutoColorCanvasSeedHits, setAutoColorScribbleCanvasArmed, setColor, setColorRangeFuzziness,
    setColorRangePreviewEnabled, setColorRangeSamples, setCropAspect, setCropRect, setDodgeBurnExposure,
    setDodgeBurnHardness, setDodgeBurnMode, setDodgeBurnRadius, setDodgeBurnRange, setDodgeBurnSponge,
    setFilterMaskHardness, setFilterMaskPaintActive, setFilterMaskPaintMode,
    setFilterMaskRadius, setFilterMaskStrength, setHealCloneAligned, setHealCloneHardness,
    setHealCloneOpacity, setHealCloneRadius, setHealCloneTool, setHistoryBrushActive,
    setHistoryBrushHardness, setHistoryBrushOpacity, setHistoryBrushRadius, setHistoryBrushSourceIndex,
    setHistoryBrushSourceSrc, setHistoryPanelOpen, setLayerMaskHardness, setLayerMaskPaintActive,
    setLayerMaskPaintMode, setLayerMaskRadius, setLayerMaskStrength, setLiquifyMode, setLiquifyRadius,
    setLiquifyStrength, setPixelBrushRadius, setPixelCombine, setPuppetWarpActive, setPuppetWarpPins,
    setQuickMaskBrushMode, setQuickMaskHardness, setQuickMaskOpacity, setQuickMaskRadius,
    setQuickSelectTolerance, setSelectedId, setSmudgeRadius, setSmudgeStrength, setWandTolerance,
    setWetMixHardness, setWetMixPickup, setWetMixRadius, setWetMixStrength, setWetMixWetness,
    shouldMountImageInspectorTab, smudgeActive, smudgeRadius, smudgeStrength,
    studioFilterPreparationBusy, studioLayerLiftDisabledReason, toggleAdvancedFill, toggleDodgeBurnTool,
    toggleFilterMaskEnabled, toggleLayerMaskEnabled, toggleLiquifyTool,
    toggleSmudgeTool, toggleWetMixTool, undoPixelSelectionState, updateAdvancedFillSettings,
    wandTolerance, wetMixActive, wetMixHardness, wetMixPickup, wetMixRadius, wetMixStrength, wetMixWetness,
  } = model;
  const korean = useI18n((state) => state.lang).startsWith("ko");
  const autoColorLayerPair = useStudioAutoColorLayerPairHost(model);
  const personalImageRoute = useStudioPersonalImageRoute();
  const liquifyStrokeDynamics = useStudioLiquifyStrokeDynamics();
  const drawSelectionBorder = useStudioSelectionBorderDraw(model);
  const liquifyAdjustPercent = useStudioLiquifyAdjustPercent(selected?.type === "image" ? selected.src : undefined);
  // 효과 양 0% 상태는 원본 그대로라 복원·매끄럽게 할 변위가 없다(효과 양만 다시 올릴 수 있다).
  const refineLiquifyWarp = liquifyAdjustPercent > 0 ? model.refineLiquifyStroke : undefined;
  const puppetMultiCount = Math.max(1, model.marqueeIds.filter((id) => model.elements.some((el) => el.id === id && el.type === "image")).length);
  if (!selected) return null;
  return (
    <>
              {(selected.type === "image" || selected.type === "draw") && (
                <div
                  id={tabA11y.imagePanels.selected}
                  role="tabpanel"
                  aria-labelledby={tabA11y.imageTabs[inspectorLayout.image]}
                  hidden={activeImageInspectorTab === null}
                  className="space-y-3"
                >
                  {selected.type === "image" && (
                    <>
                      {selectedWorkAssetDestructiveEditReason ? (
                        <p
                          role="status"
                          className="rounded-lg border border-accent/35 bg-accent/10 px-3 py-2 text-xs leading-relaxed text-fg-2"
                        >
                          {say("{reason} 원본을 바꾸지 않는 새 채색 레이어 생성은 계속 사용할 수 있어요.", "{reason} You can still add a new color layer that leaves the original alone.", { reason: imageToolReason(selectedWorkAssetDestructiveEditReason, korean) ?? "" })}
                        </p>
                      ) : null}
                      {shouldMountImageInspectorTab("quick") ? (
                      <div className="space-y-3" hidden={activeImageInspectorTab !== "quick"}>
                        <Suspense fallback={<StudioPanelLoading labelKey="studio.canvas.panelLoading.quickImageTools" labelFallback="빠른 이미지 도구를 여는 중..." />}>
                          {!selectedWorkAssetDestructiveEditReason ? (
                            <>
                              <StudioRadianceExportButton src={selected.src} />
                              <StudioBgRemoveButton
                                src={selected.src} onResult={(dataUrl) => patchEl(selected.id, { src: dataUrl })}
                                onOpenByok3d={() => { model.setMobileSheet(null); model.setMenu("aiAssist"); }}
                                onOpenLayerLift={openStudioLayerLift}
                                layerLiftDisabledReason={imageToolReason(studioLayerLiftDisabledReason, korean)}
                              />
                              <StudioAiColorizePanel
                                configured={personalImageRoute}
                                prompt={aiColorizePrompt}
                                onPromptChange={setAiColorizePrompt}
                                busy={aiColorizeBusy}
                                error={aiColorizeError}
                                onColorize={onColorizeSelected}
                                onCancel={onCancelColorize} onPickColor={setColor} referenceTargetKey={autoColorLayerPair.targetKey}
                              />
                              <StudioAiColorizeExtras
                                wiring={aiColorizeExtras}
                                prompt={aiColorizePrompt}
                                onPromptChange={setAiColorizePrompt}
                                configured={personalImageRoute}
                                busy={aiColorizeBusy}
                                selectedId={selected.id}
                                selectedSrc={selected.src}
                              />
                              <StudioOnnxInspectorImageTools key={selected.id} model={model} />
                              {selectedReadableImageSource ? (
                                <StudioRasterVectorizeButton
                                  src={selectedReadableImageSource}
                                  image={selected}
                                  onInsert={(vectorElements) => {
                                    const committed = commit([...elements, ...vectorElements]);
                                    if (committed && vectorElements[0]) setSelectedId(vectorElements[0].id);
                                    return committed;
                                  }}
                                />
                              ) : null}
                            </>
                          ) : null}
                          {selected.stockImageCredit && (
                            <p className="rounded-md border border-line bg-card/50 px-2 py-1 text-xs leading-relaxed text-fg-3">
                              {bt("출처:", "Photo by")}{" "}
                              <a
                                href={selected.stockImageCredit.photographerProfileUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="underline hover:text-fg-2"
                              >
                                {selected.stockImageCredit.photographerName}
                              </a>{" "}
                              ·{" "}
                              <a
                                href={selected.stockImageCredit.unsplashPhotoPageUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="underline hover:text-fg-2"
                              >
                                Unsplash
                              </a>
                            </p>
                          )}
                          {selectedReadableImageSource ? (
                            <StudioColorPalettePanel
                              src={selectedReadableImageSource}
                              onPickColor={(hex) => setColor(hex)}
                            />
                          ) : null}
                        </Suspense>
                      </div>
                      ) : null}
                    </>
                  )}
                  {shouldMountImageInspectorTab("fill") ? (
                  <div className="space-y-3" hidden={activeImageInspectorTab !== "fill"}>
                    <Suspense fallback={<StudioPanelLoading labelKey="studio.canvas.panelLoading.fillAndLineTools" labelFallback="채우기·선화 도구를 여는 중..." />}>
                      <StudioFloodFillPanel
                        active={advancedFillActive}
                        busy={advancedFillBusy}
                        fillColor={color}
                        settings={advancedFillSettings}
                        colorDropGesture={advancedFillColorDropView}
                        referenceLayerCount={advancedFillReferenceLayerCount}
                        visibleRasterCount={advancedFillVisibleRasterCount}
                        selectedIsReference={selected?.type === "image" ? selected.fillReference === true : false}
                        targetUnsupportedReason={
                          inspectorInteractionPolicy.selection.reason ??
                          advancedFillUnsupportedReason ??
                          (!rasterAvailability("paint-bucket").entry.enabled
                            ? rasterAvailability("paint-bucket").entry.reason
                            : null)
                        }
                        statusMessage={advancedFillStatus}
                        diagnostics={advancedFillPreview?.diagnostics}
                        onToggleActive={toggleAdvancedFill}
                        onFillColorChange={setColor}
                        onSettingsChange={updateAdvancedFillSettings}
                        onToggleSelectedReference={() => {
                          if (selected?.type === "image") {
                            setAdvancedFillPreview(null);
                            patchEl(selected.id, { fillReference: !selected.fillReference } as Partial<El>);
                            setAdvancedFillStatus(
                              selected.fillReference
                                ? fillText("채우기 참조를 해제했어요.", "No longer a fill reference.")
                                : fillText("이 래스터를 채우기 참조 선화로 지정했어요.", "This image is now the reference line art for fills."),
                            );
                          }
                        }}
                        onResetSettings={() => updateAdvancedFillSettings({ ...DEFAULT_STUDIO_ADVANCED_FILL_SETTINGS })}
                        canUndoFill={Boolean(model.canUndoDocument)} onUndoFill={model.undoDocument}
                      />
                      {rasterAvailability("paint-bucket").entry.mode !== "direct-raster" ? (
                        <StudioRasterToolRecoveryPanel
                          entries={[rasterAvailability("paint-bucket", advancedFillBusy)]}
                          onRecover={handleRasterRecovery}
                        />
                      ) : null}
                      {selected.type === "image" ? (
                        <>
                          {selectedReadableImageSource ? (
                          <>
                          <StudioAutoColorHintsPanel key={JSON.stringify([model.studioRoute && studioWorkspaceDocumentIdentity(model.studioRoute), model.masterEditMode, model.currentPageId])}
                            imageSrc={selectedReadableImageSource}
                            {...autoColorLayerPair}
                            onWorkflowActiveChange={model.onAutoColorWorkflowActiveChange}
                            scribbleCanvasArmed={autoColorScribbleCanvasArmed}
                            onScribbleCanvasArmedChange={
                              setAutoColorScribbleCanvasArmed
                                ? (next) =>
                                    executeStudioInspectorArmedChange(next, {
                                      disarm: disarmAllPixelTools,
                                      setActive: setAutoColorScribbleCanvasArmed,
                                    })
                                : undefined
                            }
                            canvasSeedHit={autoColorCanvasSeedHit}
                            canvasSeedHits={autoColorCanvasSeedHits}
                            onCanvasSeedHitConsumed={() => {
                              setAutoColorCanvasSeedHit?.(null);
                              setAutoColorCanvasSeedHits?.(null);
                            }}
                            onPlanImageSize={onAutoColorPlanImageSize}
                            onRun={runStudioAutoColorWorkflowWorker}
                            onApplyResult={
                              selectedWorkAssetDestructiveEditReason
                                ? undefined
                                : (dataUrl) => patchEl(selected.id, { src: dataUrl })
                            }
                            onApplyNewLayer={
                              ({ dataUrl, name }) => {
                                if (selected.type !== "image") return false;
                                const paintEl = {
                                  id: uid(),
                                  type: "image" as const,
                                  src: dataUrl,
                                  x: selected.x, y: selected.y,
                                  width: selected.width, height: selected.height,
                                  rotation: selected.rotation ?? 0,
                                  opacity: 1,
                                  name: name || bt("채색", "Color"),
                                  groupId: selected.groupId,
                                };
                                const index = elements.findIndex((el) => el.id === selected.id);
                                if (index < 0) return false;
                                const next = elements.slice();
                                next.splice(index + 1, 0, paintEl);
                                if (!commit(next)) return false;
                                setSelectedId(paintEl.id);
                              }
                            }
                          />
                          <StudioColorizeMaskHostSection
                            selected={selected}
                            imageSrc={selectedReadableImageSource}
                            activeColor={color}
                            elements={elements}
                            patchEl={patchEl}
                            commit={commit}
                            setSelectedId={setSelectedId}
                            canvasArmed={autoColorScribbleCanvasArmed}
                            onArmCanvasHints={setAutoColorScribbleCanvasArmed ? (next) => executeStudioInspectorArmedChange(next, { disarm: disarmAllPixelTools, setActive: setAutoColorScribbleCanvasArmed }) : undefined}
                            canvasSeedHit={autoColorCanvasSeedHit}
                            canvasSeedHits={autoColorCanvasSeedHits}
                            onCanvasSeedHitConsumed={() => {
                              setAutoColorCanvasSeedHit?.(null);
                              setAutoColorCanvasSeedHits?.(null);
                            }}
                            onPlanImageSize={onAutoColorPlanImageSize}
                          />
                          </>
                          ) : (
                            <p role="status" className="rounded-lg border border-line bg-card/50 px-3 py-2 text-xs text-fg-3">
                              {bt("검증된 이미지 데이터를 준비하는 중이에요.", "Getting the image ready.")}
                            </p>
                          )}
                          {!selectedWorkAssetDestructiveEditReason ? (
                            <StudioLineCleanupPanel model={model} src={selected.src} onResult={(dataUrl) => patchEl(selected.id, { src: dataUrl })} />
                          ) : null}
                          <StudioOnnxLineExtractPanel model={model} />
                        </>
                      ) : null}
                    </Suspense>
                  </div>
                  ) : null}
                  {shouldMountImageInspectorTab("quick") ? (
                  <div className="space-y-3" hidden={activeImageInspectorTab !== "quick"}>
                    <Suspense fallback={<StudioPanelLoading labelKey="studio.canvas.panelLoading.imageAdjustments" labelFallback="이미지 보정을 여는 중..." />}>
                      <StudioInspectorFilterLauncher
                        availability={rasterAvailability("filter", studioFilterPreparationBusy)}
                        busy={studioFilterPreparationBusy}
                        onRecover={handleRasterRecovery}
                        onSelect={openStudioFilter}
                      />
                      {selected.type === "image" &&
                      rasterAvailability("filter").entry.enabled ? (
                        <StudioInspectorImageAdjustments key={JSON.stringify([model.currentPageId, selected.id])} model={model} />
                      ) : null}
                    </Suspense>
                  </div>
                  ) : null}
                  {shouldMountImageInspectorTab("retouch") ? (
                  <div className="space-y-3" hidden={activeImageInspectorTab !== "retouch"}>
                    <Suspense fallback={<StudioPanelLoading labelKey="studio.canvas.panelLoading.selectionRetouchTools" labelFallback="선택·리터치 도구를 여는 중..." />}>
                      {selected.type === "image" &&
                      rasterAvailability("pixel-marquee").entry.enabled ? (
                      <>
                        <StudioInspectorPixelSelectionLauncher
                          availability={rasterAvailability("pixel-marquee")}
                          activeTool={activeInspectorPixelSelectionTool}
                          busy={pixelBusy}
                          heading={bt("정원 마퀴", "Circle selection")}
                          toolIds={["circle"]}
                          onPickTool={activatePixelSelectionToolFromInspector}
                          onRecover={handleRasterRecovery}
                        />
                        {!model.masterEditMode && !selectedWorkAssetDestructiveEditReason && !selected.isAnimatedGif && (selected.frames?.length ?? 0) <= 1 && (
                          <StudioGapRepairPenControl active={Boolean(model.gapRepairPenActive)} disabled={pixelBusy || inspectorInteractionPolicy.selection.disabled}
                            radius={pixelBrushRadius} onRadiusChange={setPixelBrushRadius} onToggle={() => activatePixelSelectionToolFromInspector("brush", "gap-repair")} />
                        )}
                        <StudioSelectionFrameScale disabled={pixelBusy || inspectorInteractionPolicy.selection.disabled} onScaleAlong={(scaleX, scaleY, angle) => { void applySelectionFrameScale(scaleX, scaleY, angle); }} />
                        <StudioSelectionToolsPanel
                          selection={pixelSel}
                          activeTool={model.gapRepairPenActive || pixelTool === "wand" || pixelTool === "quick-select" ? null : pixelTool}
                          combineMode={pixelCombine}
                          busy={pixelBusy}
                          brushRadius={pixelBrushRadius}
                          polyLassoPointCount={polyLassoSession?.points.length ?? 0}
                          onBrushRadiusChange={setPixelBrushRadius}
                          onPickTool={(t) => {
                            clearPolyLassoDraft();
                            if (t) {
                              activatePixelSelectionToolFromInspector(t);
                              return;
                            }
                            disarmAllPixelTools();
                          }}
                          onCombineModeChange={setPixelCombine}
                          onFeatherChange={(px) => commitPixelSelectionState((selection) => selection ? setSelectionFeather(selection, px) : selection, "feather", "feather")}
                          onToggleInvert={() => commitPixelSelectionState((selection) => toggleSelectionInvert(selection ?? emptyPixelSelection()), "invert")}
                          magneticLasso={pixelMagneticLasso}
                          onToggleMagnetic={onTogglePixelMagneticLasso}
                          canUndoSelection={pixelSelectionCanUndo} canRestoreClearedSelection={pixelSelectionCanRestore ?? false}
                          canRedoSelection={pixelSelectionCanRedo}
                          onUndoSelection={undoPixelSelectionState}
                          onRedoSelection={redoPixelSelectionState}
                          onUndoSubpath={() => commitPixelSelectionState((selection) => selection ? removeLastSubpath(selection) : selection, "remove-subpath")}
                          onClearSelection={() => {
                            clearPolyLassoDraft();
                            commitPixelSelectionState(null, "clear");
                          }}
                          onSelectAll={() => {
                            clearPolyLassoDraft();
                            commitPixelSelectionState((selection) => selectAllPixels(selection), "select-all");
                          }}
                          onExpand={(amount) => commitPixelSelectionState((selection) => expandContractSelection(selection, amount), "transform")}
                          onContract={(amount) => commitPixelSelectionState((selection) => expandContractSelection(selection, -amount), "transform")}
                          onRotate={(degrees) => {
                            const aspect = selected.width > 0
                              ? selected.height / selected.width
                              : 1;
                            commitPixelSelectionState((selection) => rotateSelection(selection, degrees, { aspect }) ?? selection, "transform");
                          }}
                          onFlip={(axis) => commitPixelSelectionState((selection) => flipSelection(selection, axis) ?? selection, "transform")}
                          onTranslate={(dx, dy) => commitPixelSelectionState((selection) => translateSelection(selection, dx, dy) ?? selection, "move")}
                          onScale={(factor) => {
                            const aspect = selected.width > 0
                              ? selected.height / selected.width
                              : 1;
                            commitPixelSelectionState((selection) => scaleSelection(selection, factor, { aspect }) ?? selection, "transform");
                          }}
                          onContentTransform={(t) => void applyPixelSelectionContentTransform(t)}
                          onApplyAdjust={(plan) => void applyPixelSelectionAdjust(plan)}
                          onContentAwareFill={() => void applyContentAwareFill()}
                          onCopyToNewLayer={() => void extractPixelSelectionToLayer("copy")}
                          onCutToNewLayer={() => void extractPixelSelectionToLayer("cut")}
                          onSeparateObject={() => void extractPixelSelectionToLayer("cut")}
                          onKeepBackgroundOnly={() => void extractPixelSelectionToLayer("background-copy")}
                          colorRangeSamples={colorRangeSamples}
                          colorRangeFuzziness={colorRangeFuzziness}
                          colorRangePickArmed={colorRangePickActive}
                          colorRangePreviewEnabled={colorRangePreviewEnabled}
                          onColorRangeTogglePick={() => {
                            activatePixelSelectionToolFromInspector("color-range");
                          }}
                          onColorRangeFuzzinessChange={setColorRangeFuzziness}
                          onColorRangeFuzzinessCommit={(v) => {
                            setColorRangeFuzziness(v);
                            if (colorRangePreviewEnabled) void runColorRangeApply({ fuzziness: v, coalesceKey: "color-range-preview" });
                          }}
                          onColorRangeTogglePreview={() => {
                            const next = !colorRangePreviewEnabled;
                            setColorRangePreviewEnabled(next);
                            if (next) void runColorRangeApply({ coalesceKey: "color-range-preview" });
                          }}
                          onColorRangeRemoveSample={(i) => setColorRangeSamples((prev) => prev.filter((_, idx) => idx !== i))}
                          onColorRangeClearSamples={() => setColorRangeSamples([])}
                          onColorRangeApply={() => void runColorRangeApply()}
                          quickSelectActive={pixelTool === "quick-select"}
                          quickSelectTolerance={quickSelectTolerance}
                          onQuickSelectToleranceChange={setQuickSelectTolerance}
                          onToggleQuickSelect={() => {
                            activatePixelSelectionToolFromInspector("quick-select");
                          }}
                        />
                        {!selectedWorkAssetDestructiveEditReason ? <StudioFreeImageLayerEditLauncher key={selected.id} model={model} entry="retouch" /> : null}
                        <StudioSelectionWorkbenchPanel
                          selection={pixelSel}
                          operation={pixelCombine}
                          imageSource={selectedReadableImageSource ?? null}
                          scopeKey={selected.id}
                          savedSelections={selected.savedSelections}
                          onSaveSelections={(savedSelections) => patchEl(selected.id, { savedSelections })}
                          displayWidth={selected.width}
                          displayHeight={selected.height}
                          aspect={selected.width > 0 ? selected.height / selected.width : 1}
                          flipX={selected.flipped === true}
                          flipY={selected.flippedY === true}
                          busy={pixelBusy}
                          onDrawBorder={selectedWorkAssetDestructiveEditReason ? undefined : drawSelectionBorder} drawColor={color}
                          onCommitSelection={(next, intent) => {
                            clearPolyLassoDraft();
                            commitPixelSelectionState(
                              next,
                              intent === "smooth" || intent === "border" || intent === "shrink"
                                ? "transform"
                                : intent === "restore-saved"
                                  ? "other"
                                  : "magic-wand",
                            );
                          }}
                        />
                        <StudioMagicWandPanel
                          active={pixelTool === "wand"} tolerance={wandTolerance} busy={pixelBusy}
                          hasReference={advancedFillReferenceLayerCount > 0 || elements.some(({ type }) => type === "draw")}
                          onToggleActive={() => {
                            activatePixelSelectionToolFromInspector("wand");
                          }}
                          onToleranceChange={setWandTolerance}
                        />
                        <StudioQuickMaskPanel
                          active={quickMaskActive}
                          brushMode={quickMaskBrushMode}
                          radiusPx={quickMaskRadius}
                          hardness={quickMaskHardness}
                          opacity={quickMaskOpacity}
                          tintColor={quickMaskTintColor}
                          tintOpacity={quickMaskTintOpacity}
                          onEnter={enterQuickMask}
                          onCommit={commitQuickMask}
                          onCancel={exitQuickMask}
                          onBrushModeChange={setQuickMaskBrushMode}
                          onRadiusChange={setQuickMaskRadius}
                          onHardnessChange={setQuickMaskHardness}
                          onOpacityChange={setQuickMaskOpacity}
                          onInvert={invertQuickMask}
                          onTintColorChange={onQuickMaskTintColorChange}
                          onTintOpacityChange={onQuickMaskTintOpacityChange}
                        />
                        <StudioSmudgePanel
                          active={smudgeActive}
                          radius={smudgeRadius}
                          strength={smudgeStrength}
                          drawingBrush={studioBrushInHand(model)}
                          onToggleActive={toggleSmudgeTool}
                          onRadiusChange={setSmudgeRadius}
                          onStrengthChange={setSmudgeStrength}
                          onOpenTutorial={() => openFeatureTutorial("smudge")}
                        />
                        <StudioDodgeBurnPanel
                          active={dodgeBurnActive}
                          mode={dodgeBurnMode}
                          range={dodgeBurnRange}
                          sponge={dodgeBurnSponge}
                          radiusPx={dodgeBurnRadius}
                          hardness={dodgeBurnHardness}
                          exposure={dodgeBurnExposure}
                          drawingBrush={studioBrushInHand(model)}
                          onToggleActive={toggleDodgeBurnTool}
                          onModeChange={setDodgeBurnMode}
                          onRangeChange={setDodgeBurnRange}
                          onSpongeChange={setDodgeBurnSponge}
                          onRadiusChange={setDodgeBurnRadius}
                          onHardnessChange={setDodgeBurnHardness}
                          onExposureChange={setDodgeBurnExposure}
                          onOpenTutorial={() => openFeatureTutorial("dodge-burn")}
                        />
                        <StudioWetMixPanel
                          active={wetMixActive}
                          radius={wetMixRadius}
                          strength={wetMixStrength}
                          wetness={wetMixWetness}
                          pickup={wetMixPickup}
                          hardness={wetMixHardness}
                          paintColor={color}
                          drawingBrush={studioBrushInHand(model)}
                          onToggleActive={toggleWetMixTool}
                          onRadiusChange={setWetMixRadius}
                          onStrengthChange={setWetMixStrength}
                          onWetnessChange={setWetMixWetness}
                          onPickupChange={setWetMixPickup}
                          onHardnessChange={setWetMixHardness}
                          onOpenTutorial={() => openFeatureTutorial("wet-mix")}
                        />
                        <StudioLiquifyPanel
                          active={liquifyActive}
                          mode={liquifyMode}
                          radius={Math.min(LIQUIFY_RADIUS_RANGE.max, Math.max(LIQUIFY_RADIUS_RANGE.min, liquifyRadius))}
                          strength={Math.min(LIQUIFY_STRENGTH_RANGE.max, Math.max(LIQUIFY_STRENGTH_RANGE.min, liquifyStrength))}
                          busy={liquifyBusy}
                          onToggleActive={toggleLiquifyTool}
                          onModeChange={setLiquifyMode}
                          onRadiusChange={setLiquifyRadius}
                          onStrengthChange={setLiquifyStrength}
                          distortion={liquifyStrokeDynamics.distortion}
                          momentum={liquifyStrokeDynamics.momentum}
                          onDistortionChange={(distortion) => updateStudioLiquifyStrokeDynamics({ distortion })}
                          onMomentumChange={(momentum) => updateStudioLiquifyStrokeDynamics({ momentum })}
                          onReconstruct={refineLiquifyWarp && (() => refineLiquifyWarp("reconstruct"))}
                          onSmooth={refineLiquifyWarp && (() => refineLiquifyWarp("smooth"))}
                          adjustPercent={liquifyAdjustPercent}
                          onAdjust={model.refineLiquifyStroke && studioLiquifyAdjustHandler(model.refineLiquifyStroke)}
                          onOpenTutorial={() => openFeatureTutorial("liquify")}
                        />
                        <StudioHealClonePanel
                          mode={healCloneTool}
                          radiusPx={healCloneRadius}
                          hardness={healCloneHardness}
                          opacity={healCloneOpacity}
                          aligned={healCloneAligned}
                          hasSource={healCloneSourceAnchor !== null}
                          busy={healCloneBusy}
                          onPickMode={(mode) => {
                            const next = healCloneTool === mode ? null : mode;
                            if (next) {
                              disarmAllPixelTools();
                              resetPixelSelectionState(null); // 픽셀 선택 영역이 남아있으면 heal/clone 오버레이와 시각적으로 겹쳐 헷갈린다.
                            }
                            setHealCloneTool(next);
                          }}
                          onRadiusChange={setHealCloneRadius}
                          onHardnessChange={setHealCloneHardness}
                          onOpacityChange={setHealCloneOpacity}
                          onAlignedChange={setHealCloneAligned}
                          onClearSource={clearHealCloneSource}
                        />
                        <StudioHistoryBrushPanel
                          active={historyBrushActive}
                          radiusPx={historyBrushRadius}
                          hardness={historyBrushHardness}
                          opacity={historyBrushOpacity}
                          hasSource={historyBrushSourceSrc !== null}
                          busy={historyBrushBusy}
                          onToggleActive={() => {
                            executeStudioInspectorArmedToggle(historyBrushActive, {
                              disarm: disarmAllPixelTools,
                              setActive: setHistoryBrushActive,
                            });
                          }}
                          onRadiusChange={setHistoryBrushRadius}
                          onHardnessChange={setHistoryBrushHardness}
                          onOpacityChange={setHistoryBrushOpacity}
                          onClearSource={() => {
                            setHistoryBrushSourceIndex(null);
                            setHistoryBrushSourceSrc(null);
                          }}
                          onOpenHistoryPanel={historyPanelOpen ? undefined : () => setHistoryPanelOpen(true)}
                        />
                      </>
                      ) : (
                        <>
                          <StudioInspectorPixelSelectionLauncher
                            availability={rasterAvailability("pixel-marquee")}
                            activeTool={activeInspectorPixelSelectionTool}
                            busy={pixelBusy}
                            onPickTool={activatePixelSelectionToolFromInspector}
                            onRecover={handleRasterRecovery}
                          />
                          <StudioRasterToolRecoveryPanel
                            entries={[
                              rasterAvailability("smudge"),
                              rasterAvailability("dodge-burn"),
                              rasterAvailability("wet-mix"),
                              rasterAvailability("liquify", liquifyBusy),
                              rasterAvailability("heal", healCloneBusy),
                            ]}
                            busy={studioFilterPreparationBusy}
                            onRecover={handleRasterRecovery}
                          />
                        </>
                      )}
                    </Suspense>
                  </div>
                  ) : null}
                  {shouldMountImageInspectorTab("mask") ? (
                  <div className="space-y-3" hidden={activeImageInspectorTab !== "mask"}>
                    <Suspense fallback={<StudioPanelLoading labelKey="studio.canvas.panelLoading.layerMask" labelFallback="레이어 마스크를 여는 중..." />}>
                      {selected.type === "image" &&
                      rasterAvailability("layer-mask").entry.enabled ? (
                        <>
                          <StudioLayerMaskPanel
                            hasMask={!!selected.maskSrc}
                            enabled={selected.maskEnabled !== false}
                            paintActive={layerMaskPaintActive}
                            paintMode={layerMaskPaintMode}
                            radiusPx={layerMaskRadius}
                            hardness={layerMaskHardness}
                            strength={layerMaskStrength}
                            maskThumbnailSrc={selected.maskSrc ?? null}
                            busy={layerMaskBusy}
                            onAddMask={addLayerMask}
                            onCreateFromSelection={createLayerMaskFromSelection}
                            hasUsableSelection={isSelectionUsable(pixelSel)}
                            onDeleteMask={deleteLayerMask}
                            onToggleEnabled={toggleLayerMaskEnabled}
                            onInvert={invertLayerMask}
                            onTogglePaintActive={() => {
                              executeStudioInspectorArmedToggle(layerMaskPaintActive, {
                                disarm: disarmAllPixelTools,
                                setActive: setLayerMaskPaintActive,
                              });
                            }}
                            onPaintModeChange={setLayerMaskPaintMode}
                            onRadiusChange={setLayerMaskRadius}
                            onHardnessChange={setLayerMaskHardness}
                            onStrengthChange={setLayerMaskStrength}
                          />
                          <StudioFilterMaskPanel
                            hasMask={!!selected.filterMaskSrc}
                            enabled={selected.filterMaskEnabled !== false}
                            hasActiveFilters={selectedImageHasActiveFilters}
                            paintActive={filterMaskPaintActive}
                            paintMode={filterMaskPaintMode}
                            radiusPx={filterMaskRadius}
                            hardness={filterMaskHardness}
                            strength={filterMaskStrength}
                            maskThumbnailSrc={selected.filterMaskSrc ?? null}
                            busy={filterMaskBusy}
                            onAddMask={addFilterMask}
                            onDeleteMask={deleteFilterMask}
                            onToggleEnabled={toggleFilterMaskEnabled}
                            onInvert={invertFilterMask}
                            onTogglePaintActive={() => {
                              executeStudioInspectorArmedToggle(filterMaskPaintActive, {
                                disarm: disarmAllPixelTools,
                                setActive: setFilterMaskPaintActive,
                              });
                            }}
                            onPaintModeChange={setFilterMaskPaintMode}
                            onRadiusChange={setFilterMaskRadius}
                            onHardnessChange={setFilterMaskHardness}
                            onStrengthChange={setFilterMaskStrength}
                          />
                        </>
                      ) : (
                        <StudioRasterToolRecoveryPanel
                          entries={[
                            rasterAvailability("layer-mask", layerMaskBusy || filterMaskBusy),
                          ]}
                          onRecover={handleRasterRecovery}
                        />
                      )}
                    </Suspense>
                  </div>
                  ) : null}
                  {shouldMountImageInspectorTab("transform") ? (
                  <div className="space-y-3" hidden={activeImageInspectorTab !== "transform"}>
                    <Suspense fallback={<StudioPanelLoading labelKey="studio.canvas.panelLoading.imageTransformTools" labelFallback="이미지 변형 도구를 여는 중..." />}>
                      {selected.type === "image" &&
                      rasterAvailability("crop").entry.enabled ? (
                        <>
                          <StudioCropPanel
                            active={!!cropRect}
                            aspect={cropAspect}
                            busy={cropBusy}
                            canApply={!!cropRect && !isCropRectNoop(cropRect)}
                            onToggle={() => {
                              if (cropRect) {
                                setCropRect(null);
                                return;
                              }
                              disarmAllPixelTools();
                              resetPixelSelectionState(null);
                              setCropRect(initialCropRect());
                            }}
                            onAspectChange={(id) => {
                              setCropAspect(id);
                              const ratio = cropAspectRatio(id);
                              if (ratio !== null && selected.height > 0) {
                                setCropRect((r) => (r ? applyCropAspect(r, ratio, selected.width / selected.height) : r));
                              }
                            }}
                            onReset={() => setCropRect(initialCropRect())}
                            onApply={() => void applyCropToSelectedImage()}
                            onCancel={() => setCropRect(null)}
                          />
                          <StudioPuppetWarpPanel
                            active={puppetWarpActive} pins={puppetWarpPins} busy={puppetWarpBusy} canApply={!isPuppetWarpNoop(puppetWarpPins)} selectedLayerCount={puppetMultiCount}
                            onToggle={() => { if (puppetWarpActive) { setPuppetWarpActive(false); setPuppetWarpPins([]); return; } disarmAllPixelTools(); setPuppetWarpActive(true); }}
                            onRemovePin={(id) => setPuppetWarpPins((pins) => removePuppetPin(pins, id))}
                            onResetPositions={() => setPuppetWarpPins((pins) => resetPuppetPinPositions(pins))}
                            onTogglePinLock={(id) => setPuppetWarpPins((pins) => togglePuppetPinLock(pins, id))}
                            onRotatePin={(id, deg) => setPuppetWarpPins((pins) => rotatePuppetPin(pins, id, deg))}
                            onApplyPreset={(_presetId, nextPins) => setPuppetWarpPins(nextPins)}
                            onApply={() => void applyPuppetWarpToSelectedImage()}
                            onCancel={() => { setPuppetWarpActive(false); setPuppetWarpPins([]); }}
                          />
                          <StudioAdvancedRasterTransformSection
                            imageWidth={selected.width}
                            imageHeight={selected.height}
                            imageSrc={selected.src}
                            onCommitImageSrc={(src) => patchEl(selected.id, { src })}
                            disabled={pixelBusy || puppetWarpBusy}
                          />
                        </>
                      ) : (
                        <StudioRasterToolRecoveryPanel
                          entries={[
                            rasterAvailability("crop", cropBusy),
                            rasterAvailability("pixel-transform", pixelBusy),
                            rasterAvailability("puppet-warp", puppetWarpBusy),
                          ]}
                          busy={studioFilterPreparationBusy}
                          onRecover={handleRasterRecovery}
                        />
                      )}
                    </Suspense>
                  </div>
                  ) : null}
                </div>
              )}
    </>
  );
}
