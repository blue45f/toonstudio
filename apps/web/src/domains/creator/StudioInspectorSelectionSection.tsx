import { lazyRetry } from "@/shared/lib/lazy-retry";
import { Suspense, useId, useMemo } from "react";

import { StudioBlendModeListbox } from "./layer/StudioBlendModeListbox";
import { STUDIO_LAYER_BLEND_MODE_OPTIONS } from "./studio-blend-preview";

import {
  planCutOutsideDrawRestrictionPatches,
  planWebtoonCutQuickAlign,
  summarizeCutContainedClipState,
} from "./canvas/studio-frame-cut-production";
import { hasCustomBubbleShape } from "./lettering/studio-bubble-custom-shape";
import { normalizeExtraTails } from "./lettering/studio-bubble-path";
import { listTextFlowShapes } from "./lettering/studio-text-shape-flow";
import { StudioBalancedLinesSwitch } from "./lettering/StudioBalancedLinesSwitch";
import { StudioTextAlignButtons } from "./lettering/StudioTextAlignButtons";
import { localizeStudioRasterToolAvailability } from "./render/studio-raster-tool-reason-localization";
import { StudioSelectionBrushControl } from "./brush/StudioSelectionBrushControl";
import { collectStudioDocumentColors } from "./project/document-colors";
import { selectionReason } from "./selection/selection-reason-copy";
import { containingPanel } from "./workspace/element-geometry";
import { elementLabel } from "./workspace/element-label";
import { executeStudioInspectorArmedToggle } from "./inspector/inspector-tool-transition";
import { inspectorName } from "./inspector/inspector-label-names";
import { groupOfItem } from "./layer/layers";
import { canToggleStudioElementClip, isStudioElementClipped, studioClipPatch } from "./layer/studio-clip-base";
import {
  StudioBubbleTailControls,
  StudioBubbleAnchorPanel,
  StudioExtendedBlendPanel,
} from "./studio-page-lazy-ui";
import { normalizeSkewPatch } from "./workspace/skew";
import { TypographyConceptIcon } from "./components/StudioDrawingConceptIcons";
import { StudioColorField } from "./color/StudioColorField";
import { StudioInspectorBubbleAppearanceControls } from "./StudioInspectorBubbleAppearanceControls";
import { StudioInspectorBubbleShapeControls } from "./inspector/StudioInspectorBubbleShapeControls";
import { StudioInspectorFocusSpeedFrameControls } from "./StudioInspectorFocusSpeedFrameControls";
import { StudioInspectorSelectedImageTools } from "./StudioInspectorImageToolsSection";
import { StudioInspectorOrderAlignSection } from "./StudioInspectorOrderAlignSection";
import { StudioInspectorSection } from "./StudioInspectorSection";
import {
  StudioInspectorShapeSection,
  StudioInspectorTextFillSection,
} from "./StudioInspectorShapeSection";
import { StudioInspectorTypographySection } from "./StudioInspectorTypographySection";
import { StudioInspectorMutationLockNotice } from "./StudioInspectorUtilityPanels";
import { StudioPanelLoading } from "./StudioLazySurfaceFallback";
import { StudioRasterToolRecoveryPanel } from "./StudioRasterToolRecoveryPanel";
import { StudioSkewPanel } from "./workspace/StudioSkewPanel";
import { STUDIO_LAYER_BLEND_I18N_KO } from "./layer/studio-layer-blend-i18n";

import type { El } from "./studio-element-model";
import type { StudioInspectorAsideModel } from "./useStudioInspectorAsideModel";
import type { StudioInspectorTabA11y } from "./inspector/inspector-tab-a11y";


import { useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const StudioAuthoringSourceInspector = lazyRetry(() => import("./inspector/StudioAuthoringSourceInspector").then((module) => ({ default: module.StudioAuthoringSourceInspector })), "StudioAuthoringSourceInspector");

export function StudioInspectorSelectionSection({
  model,
  tabA11y,
}: {
  model: StudioInspectorAsideModel;
  tabA11y: StudioInspectorTabA11y;
}) {
  const tPanelLoading = useT();
  const bt = useBilingual("studio.selectionInspector");
  const {
    activeImageInspectorTab,
    activeSurfaceReviewLocked,
    addBubbleShapePointFromInspector,
    addLayerGroup,
    alignSelected,
    announceDrawingShortcut,
    applyExtendedBlendMergeDown,
    applyPaperVectorRefinement,
    assignElementToGroup,
    webtoonTheme,
    bubbleAnchorPickActive,
    bubbleShapeArmed,
    bubbleShapeEditActive,
    bubbleShapeHandles,
    bubbleShapeSelectedPointIndex,
    cancelPaperVectorRefinement,
    canvasH,
    canvasW,
    collaborationDocumentLocked,
    color,
    currentPageId,
    detachBubbleAnchor,
    disarmAllPixelTools,
    duplicateSelected,
    elementById,
    elements,
    ensureRecentColorsLoaded,
    extendedBlendBusy,
    extendedBlendMode,
    extendedBlendOpacity,
    extendedBlendUnavailableReason,
    fitBubbleToText,
    fitSelectedToFrame,
    groups,
    handleRasterRecovery,
    inspectorContentMode,
    inspectorInteractionPolicy,
    inspectorTransientOwners,
    masterEditMode,
    nodeEditHandles,
    nodeEditTool,
    nodeSmoothStrength,
    panelGutter,
    panelSplitActive,
    panelSplitHint,
    panelSplitRatio,
    paperVectorRefinementBusy,
    paperVectorRefinementUnavailableReason,
    patchEl,
    patchElCoalesced,
    finishPatchElCoalescing,
    requestInspectorColorSample,
    rasterAvailabilityForTab,
    recentColors,
    rememberColor,
    removeBubbleShapePointFromInspector,
    removeSelected,
    reorder,
    replaceDrawWithHokusaiNaturalMedia,
    prepareNativeBrushDocumentConversion,
    selected,
    selectedBubbleTailGeometry,
    selectedContentMutationLocked,
    setBubbleShapeEditActive,
    setExtendedBlendMode,
    setExtendedBlendOpacity,
    setStudioBlendPreview,
    setNodeEditTool,
    setNodeSmoothStrength,
    setPanelGutter,
    setPanelSplitActive,
    setPanelSplitHint,
    setPanelSplitRatio,
    setSharedDocumentNotice,
    setTool,
    splitCut,
    splitFrameSelected,
    studioFilterPreparationBusy,
    t,
    toggleBubbleAnchorPick,
  } = model;
  const blendModeLabelId = useId();
  // "lighter"만 i18n 키로 읽고 나머지는 카탈로그 라벨 그대로 쓴다(기존 select와 동일 문구).
  const blendModeOptions = STUDIO_LAYER_BLEND_MODE_OPTIONS.map((option) =>
    option.id === "lighter"
      ? { ...option, label: tPanelLoading("studio.layerBlend.addGlow", STUDIO_LAYER_BLEND_I18N_KO["studio.layerBlend.addGlow"]) }
      : option,
  );
  const inspectorDocumentColors = useMemo(
    () => collectStudioDocumentColors(elements),
    [elements],
  );
  const previewColorPatch = (id: string, patch: Partial<El>, key: string): void => {
    if (patchElCoalesced) patchElCoalesced(id, patch, key);
    else patchEl(id, patch);
  };
  return (
    <>
          {inspectorContentMode === "selection" && selected && (
            <div
              data-testid="studio-inspector-context-selection"
              className="rounded-xl border border-line bg-panel/40 p-3"
            >
              <StudioInspectorMutationLockNotice
                gate={inspectorInteractionPolicy.selection}
                hasActiveSession={inspectorTransientOwners.length > 0}
                onExit={disarmAllPixelTools}
              />
              {inspectorInteractionPolicy.selection.disabled && activeImageInspectorTab ? (
                <div className="mb-3">
                  <StudioRasterToolRecoveryPanel
                    entries={rasterAvailabilityForTab(activeImageInspectorTab).map((entry) =>
                      localizeStudioRasterToolAvailability(entry, t),
                    )}
                    busy={studioFilterPreparationBusy}
                    onRecover={handleRasterRecovery}
                  />
                </div>
              ) : null}
              {(selected.type === "draw" || (selected.type === "image" && model.selectedReadableImageSource)) && (
                <StudioSelectionBrushControl key={JSON.stringify([currentPageId, selected.id])}
                  element={selected} readableSrc={model.selectedReadableImageSource} selection={model.pixelSel}
                  canvasWidth={canvasW} canvasHeight={canvasH} color={color} onApply={model.applySavedBrush} onAnnounce={announceDrawingShortcut}
                />
              )}
              {paperVectorRefinementBusy && inspectorInteractionPolicy.selection.disabled ? (
                <button
                  type="button"
                  aria-label={bt("잠긴 경로 정리 취소", "Cancel path cleanup on the locked layer")}
                  onClick={cancelPaperVectorRefinement}
                  className="mb-3 min-h-11 w-full rounded-lg border border-danger/35 bg-danger/10 px-3 py-2 text-xs font-semibold text-danger"
                >
                  {bt("경로 정리 취소", "Cancel path cleanup")}
                </button>
              ) : null}
              <fieldset
                disabled={inspectorInteractionPolicy.selection.disabled}
                title={inspectorInteractionPolicy.selection.reason}
                className="m-0 min-w-0 border-0 p-0 disabled:[&_button]:cursor-not-allowed disabled:[&_button]:opacity-50 disabled:[&_input]:cursor-not-allowed disabled:[&_input]:opacity-55 disabled:[&_select]:cursor-not-allowed disabled:[&_select]:opacity-55 disabled:[&_textarea]:cursor-not-allowed disabled:[&_textarea]:opacity-55"
              >
                <legend className="sr-only">{bt("선택 요소 편집 설정", "Settings for the selected element")}</legend>
                <p className="mb-2 text-xs font-semibold text-fg-3">{bt("선택한 요소", "Selected element")}</p>
                <Suspense fallback={<StudioPanelLoading label={tPanelLoading("studio.canvas.panelLoading.workPanel", "작업 패널을 여는 중...")} />}>

              {((selected.type === "image" && selected.proceduralSvg) || (selected.type === "frame" && selected.editableFrame)) && (
                <StudioAuthoringSourceInspector element={selected} pageId={currentPageId} disabled={inspectorInteractionPolicy.selection.disabled} onApply={model.applyStudioAuthoringSource} />
              )}
              {selected.type === "draw" && (
                <StudioInspectorShapeSection
                  selected={selected}
                  patchEl={patchEl}
                  nodeEditTool={nodeEditTool}
                  nodeEditHandles={nodeEditHandles}
                  nodeSmoothStrength={nodeSmoothStrength}
                  paperVectorRefinementBusy={paperVectorRefinementBusy}
                  paperVectorRefinementUnavailableReason={paperVectorRefinementUnavailableReason}
                  color={color}
                  canvasW={canvasW}
                  canvasH={canvasH}
                  currentPageId={currentPageId}
                  masterEditMode={masterEditMode}
                  collaborationDocumentLocked={collaborationDocumentLocked}
                  activeSurfaceReviewLocked={activeSurfaceReviewLocked}
                  selectedContentMutationLocked={selectedContentMutationLocked}
                  setNodeEditTool={setNodeEditTool}
                  setNodeSmoothStrength={setNodeSmoothStrength}
                  setTool={setTool}
                  disarmAllPixelTools={disarmAllPixelTools}
                  announceDrawingShortcut={announceDrawingShortcut}
                  applyPaperVectorRefinement={applyPaperVectorRefinement}
                  cancelPaperVectorRefinement={cancelPaperVectorRefinement}
                  replaceDrawWithHokusaiNaturalMedia={replaceDrawWithHokusaiNaturalMedia}
                  prepareNativeBrushDocumentConversion={prepareNativeBrushDocumentConversion}
                  recentColors={recentColors}
                  documentColors={inspectorDocumentColors}
                  ensureRecentColorsLoaded={ensureRecentColorsLoaded}
                  rememberColor={rememberColor}
                  previewColorPatch={previewColorPatch}
                  onFinishColorPreview={finishPatchElCoalescing}
                  onRequestColorSample={requestInspectorColorSample}
                />
              )}

              {(selected.type === "text" || selected.type === "bubble") && (
                <StudioColorField
                  label={bt("글자색", "Text color")}
                  value={selected.type === "text" ? selected.fill : selected.textFill}
                  purpose="text"
                  recentColors={recentColors}
                  documentColors={inspectorDocumentColors}
                  onChange={(color) =>
                    patchEl(
                      selected.id,
                      (selected.type === "text"
                        ? { fill: color ?? "#16100c" }
                        : { textFill: color ?? "#16100c" }) as Partial<El>,
                    )
                  }
                  onPreview={(color) =>
                    previewColorPatch(
                      selected.id,
                      (selected.type === "text" ? { fill: color } : { textFill: color }) as Partial<El>,
                      `color:${selected.id}:text`,
                    )
                  }
                  onUseColor={rememberColor}
                  onLoadRecentColors={ensureRecentColorsLoaded}
                  onInteractionEnd={finishPatchElCoalescing}
                  onRequestCanvasEyedropper={
                    requestInspectorColorSample
                      ? () =>
                          requestInspectorColorSample((color) => {
                            patchEl(
                              selected.id,
                              (selected.type === "text"
                                ? { fill: color }
                                : { textFill: color }) as Partial<El>,
                            );
                            rememberColor(color);
                          })
                      : undefined
                  }
                />
              )}

              {selected.type === "text" && (
                <StudioInspectorTextFillSection
                  selected={selected}
                  patchEl={patchEl}
                />
              )}
              {selected.type === "bubble" && (
                <StudioInspectorSection sectionId="element.bubble" loadingLabel={tPanelLoading("studio.canvas.panelLoading.bubbleSettings", "말풍선 설정을 여는 중...")}>
              {selected.type === "bubble" && (
                <StudioInspectorBubbleAppearanceControls
                  recentColors={recentColors}
                  documentColors={inspectorDocumentColors}
                  selected={selected}
                  webtoonTheme={webtoonTheme}
                  onEnsureRecentColorsLoaded={ensureRecentColorsLoaded}
                  onPatch={(patch) => patchEl(selected.id, patch as Partial<El>)}
                  onPreviewPatch={(patch, key) =>
                    previewColorPatch(
                      selected.id,
                      patch as Partial<El>,
                      `color:${selected.id}:${key}`,
                    )
                  }
                  onFinishColorPreview={finishPatchElCoalescing}
                  onRequestColorSample={requestInspectorColorSample}
                  onRememberColor={rememberColor}
                />
              )}
              {selected.type === "bubble" && (
                <StudioInspectorBubbleShapeControls
                  active={bubbleShapeArmed}
                  editActive={bubbleShapeEditActive}
                  mutationLocked={inspectorInteractionPolicy.selection.disabled}
                  onAddPoint={addBubbleShapePointFromInspector}
                  onDisarmPixelTools={disarmAllPixelTools}
                  onPatch={(patch) => patchEl(selected.id, patch as Partial<El>)}
                  onRemovePoint={removeBubbleShapePointFromInspector}
                  onSetEditActive={setBubbleShapeEditActive}
                  pointCount={bubbleShapeHandles.length}
                  selected={selected}
                  selectedPointIndex={bubbleShapeSelectedPointIndex}
                  webtoonTheme={webtoonTheme}
                />
              )}
              {selected.type === "bubble" &&
                selected.variant !== "shout" &&
                selected.variant !== "box" &&
                !hasCustomBubbleShape(selected.customShapePoints) && (
                <Suspense fallback={null}>
                  <StudioBubbleTailControls
                    tail={selected.tail ?? "left"}
                    direction={selected.tailDirection ?? "bottom"}
                    ratio={selected.tailXRatio ?? 0.35}
                    length={selected.tailHeight ?? 30}
                    base={selectedBubbleTailGeometry?.tailSpec?.base ?? selected.tailBase ?? 18}
                    bend={selected.tailBend ?? 0}
                    bubbleWidth={selected.width}
                    bubbleHeight={selected.height}
                    extraTails={normalizeExtraTails(selected.extraTails)}
                    anchored={Boolean(selected.tailAnchorId || selected.tailAnchorPoint)}
                    allowMultiple={selected.variant !== "double"}
                    onPatchPrimary={(patch) => patchEl(selected.id, patch as Partial<El>)}
                    onChangeExtraTails={(tails) =>
                      patchEl(selected.id, {
                        extraTails: tails.length > 0 ? [...tails] : undefined,
                      } as Partial<El>)
                    }
                  />
                </Suspense>
              )}
              {selected.type === "bubble" &&
                selected.variant !== "shout" &&
                selected.variant !== "box" &&
                !hasCustomBubbleShape(selected.customShapePoints) &&
                (selected.tail ?? "left") !== "none" && (
                <Suspense fallback={null}>
                  <StudioBubbleAnchorPanel
                    anchorId={selected.tailAnchorId ?? null}
                    anchorPoint={selected.tailAnchorPoint ?? null}
                    anchorTargetLabel={
                      selected.tailAnchorId
                        ? (() => {
                            const t = elementById.get(selected.tailAnchorId);
                            return t ? elementLabel(t) : null;
                          })()
                        : null
                    }
                    pickActive={bubbleAnchorPickActive}
                    onTogglePick={toggleBubbleAnchorPick}
                    onDetach={detachBubbleAnchor}
                  />
                </Suspense>
              )}
                </StudioInspectorSection>
              )}
              {(selected.type === "text" || selected.type === "bubble") && (
                <StudioInspectorTypographySection
                  selected={selected}
                  flowShapes={listTextFlowShapes(elements)}
                  patchEl={patchEl}
                  recentColors={recentColors}
                  documentColors={inspectorDocumentColors}
                  onEnsureRecentColorsLoaded={ensureRecentColorsLoaded}
                  onRememberColor={rememberColor}
                  previewColorPatch={previewColorPatch}
                  onFinishColorPreview={finishPatchElCoalescing}
                  onRequestColorSample={requestInspectorColorSample}
                />
              )}
              {/* 안이 전부 비면 헤더만 남으므로, 하나라도 그려질 때만 섹션을 낸다. */}
              {selected.type !== "frame" &&
                (selected.type === "image" ||
                  selected.type === "bubble" ||
                  containingPanel(selected, elements)) && (
              <StudioInspectorSection sectionId="element.constraints" loadingLabel={tPanelLoading("studio.canvas.panelLoading.layoutConstraints", "배치 제약을 여는 중...")}>
              {containingPanel(selected, elements) && (
                <label className="flex items-center justify-between gap-2 text-sm text-fg-2">
                  {bt("패널 안에 가두기", "Keep inside cut")}
                  <input
                    type="checkbox"
                    checked={!selected.noClip}
                    onChange={(e) => patchEl(selected.id, { noClip: !e.target.checked } as Partial<El>)}
                    className="size-4 accent-accent"
                  />
                </label>
              )}
              {selected.type === "image" && (
                <button
                  type="button"
                  onClick={() => void fitSelectedToFrame()}
                  className="mt-2 w-full rounded-lg border border-line bg-card py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised"
                  title={bt("이미지를 비율 그대로 패널에 꽉 채워요. 패널이 없으면 캔버스에 채워요.", "Scale the image to fill its cut without stretching it. If it isn't in a cut, it fills the canvas.")}
                >
                  {containingPanel(selected, elements) ? bt("패널에 꽉 채우기", "Scale to fill cut") : bt("캔버스에 꽉 채우기", "Scale to fill canvas")}
                </button>
              )}
              {(selected.type === "image" || selected.type === "bubble") && (
                <label className="flex items-center justify-between gap-2 text-sm text-fg-2">
                  {bt("비율 잠금 (변형 시 종횡비 유지)", "Lock aspect ratio")}
                  <input
                    type="checkbox"
                    checked={!!selected.lockAspect}
                    onChange={(e) => patchEl(selected.id, { lockAspect: e.target.checked } as Partial<El>)}
                    className="size-4 accent-accent cursor-pointer"
                  />
                </label>
              )}
              </StudioInspectorSection>
              )}
              {(selected.type === "text" || selected.type === "bubble") && (
                /* 문단 — 정렬·세로 쓰기·자간·행간·높이 맞춤. 정렬은 예전에 타이포그래피 섹션에도
                   한 번 더 있었다(같은 속성 두 번 노출, 감사 §5.4). 이제 여기 한 곳뿐이다. */
                <StudioInspectorSection sectionId="element.text-align" loadingLabel={tPanelLoading("studio.canvas.panelLoading.paragraphSettings", "문단 설정을 여는 중...")}>
                <div className="space-y-2">
                  <StudioTextAlignButtons el={selected} onChange={(patch) => patchEl(selected.id, patch)} />
                  <label className="flex items-center justify-between gap-2 text-sm text-fg-2 cursor-pointer">
                    {bt("세로 쓰기 (세로 연출)", "Vertical text")}
                    <input
                      type="checkbox"
                      checked={!!selected.vertical}
                      data-inspector-priority="advanced"
                      data-inspector-control-id="paragraph.vertical"
                      onChange={(e) => patchEl(selected.id, { vertical: e.target.checked } as Partial<El>)}
                      className="size-4 accent-accent"
                    />
                  </label>
                  <StudioBalancedLinesSwitch el={selected} onChange={(patch) => patchEl(selected.id, patch)} />
                  {selected.type === "text" && (
                    <>
                      <label className="flex items-center justify-between gap-2 text-sm text-fg-2" title={bt("글자와 글자 사이의 가로 간격을 넓히거나 좁혀요", "Widen or tighten the space between letters")}>
                        <span className="inline-flex items-center gap-1.5">
                          <TypographyConceptIcon kind="tracking" />
                          <span>{bt("자간", "Letter spacing")}</span>
                        </span>
                        <span className="flex items-center gap-2">
                          <input
                            type="range"
                            min={-2}
                            max={12}
                            step={0.5}
                            value={selected.letterSpacing ?? 0}
                            data-inspector-priority="advanced"
                            data-inspector-control-id="paragraph.letterSpacing"
                            onChange={(e) => patchEl(selected.id, { letterSpacing: Number(e.target.value) } as Partial<El>)}
                            className="w-24 accent-accent cursor-pointer sm:w-28 h-2"
                          />
                          <span className="w-7 text-right text-xs tabular-nums text-fg-3">{selected.letterSpacing ?? 0}</span>
                        </span>
                      </label>
                      <label className="flex items-center justify-between gap-2 text-sm text-fg-2" title={bt("줄과 줄 사이의 세로 간격을 넓히거나 좁혀요", "Widen or tighten the space between lines")}>
                        <span className="inline-flex items-center gap-1.5">
                          <TypographyConceptIcon kind="leading" />
                          <span>{bt("행간", "Line spacing")}</span>
                        </span>
                        <span className="flex items-center gap-2">
                          <input
                            type="range"
                            min={0.8}
                            max={2}
                            step={0.1}
                            value={selected.lineHeight ?? 1}
                            data-inspector-priority="advanced"
                            data-inspector-control-id="paragraph.lineHeight"
                            onChange={(e) => patchEl(selected.id, { lineHeight: Number(e.target.value) } as Partial<El>)}
                            className="w-24 accent-accent cursor-pointer sm:w-28 h-2"
                          />
                          <span className="w-7 text-right text-xs tabular-nums text-fg-3">{(selected.lineHeight ?? 1).toFixed(1)}</span>
                        </span>
                      </label>
                    </>
                  )}
                  {selected.type === "bubble" && (
                    <button
                      type="button"
                      onClick={() => void fitBubbleToText()}
                      className="w-full rounded-lg border border-line bg-card py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised"
                      title={bt("말풍선 높이를 대사 길이에 맞춰요", "Fit the balloon's height to its text")}
                    >
                      {bt("높이를 텍스트에 맞춤", "Fit height to text")}
                    </button>
                  )}
                </div>
                </StudioInspectorSection>
              )}

              <label
                className="mt-2 flex min-h-11 items-center justify-between gap-2 text-sm text-fg-2"
                title={selected.type === "frame"
                  ? bt("컷은 다른 레이어를 담는 틀이라 아래 레이어에 클리핑할 수 없어요.", "A panel holds other layers, so it can't be clipped to the layer below.")
                  : bt("바로 아래 레이어 영역 안에서만 보이게 잘라요. 채색이나 톤을 가둘 때 써요.", "Shows only where the layer right below has something drawn. Use it to keep color or tone inside the lines.")}
              >
                {inspectorName(bt, "clipping")}
                <input
                  type="checkbox"
                  disabled={!canToggleStudioElementClip(selected)}
                  checked={isStudioElementClipped(selected)}
                  onChange={(e) => patchEl(selected.id, studioClipPatch(selected, e.target.checked))}
                  className="size-4 accent-accent cursor-pointer disabled:cursor-default disabled:opacity-40"
                />
              </label>

              <label className="mt-2 flex items-center justify-between gap-2 text-sm text-fg-2">
                {inspectorName(bt, "group")}
                <select
                  value={groupOfItem(selected, groups)?.id ?? ""}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v === "__new__") addLayerGroup(selected.id);
                    else assignElementToGroup(selected.id, v || undefined);
                  }}
                  className="rounded border border-line bg-card px-2 py-1 text-xs text-fg focus-visible:outline focus-visible:outline-accent cursor-pointer max-w-[8.5rem] truncate"
                >
                  <option value="">{bt("그룹 없음", "No group")}</option>
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>{g.name}</option>
                  ))}
                  <option value="__new__">{bt("+ 새 그룹", "+ New group")}</option>
                </select>
              </label>

              {selected.type !== "frame" && (
                <div className="mt-2 flex items-center justify-between gap-2 text-sm text-fg-2">
                  <span id={blendModeLabelId}>{bt("혼합 모드 (Blend)", "Blend mode")}</span>
                  <StudioBlendModeListbox
                    key={selected.id}
                    labelId={blendModeLabelId}
                    value={selected.blendMode || "source-over"}
                    options={blendModeOptions}
                    onCommit={(mode) => patchEl(selected.id, { blendMode: mode } as Partial<El>)}
                    onPreview={(mode) =>
                      setStudioBlendPreview(
                        mode === null ? null : { elementId: selected.id, mode },
                      )
                    }
                  />
                </div>
              )}

              {selected.type === "image" && (
                <StudioInspectorSection sectionId="element.blend-extended" loadingLabel={tPanelLoading("studio.canvas.panelLoading.extendedBlend", "확장 블렌드를 여는 중...")}>
                <Suspense fallback={null}>
                  <StudioExtendedBlendPanel
                    mode={extendedBlendMode}
                    opacity={extendedBlendOpacity}
                    busy={extendedBlendBusy}
                    unavailableReason={
                      inspectorInteractionPolicy.selection.reason ??
                      selectionReason(bt, extendedBlendUnavailableReason)
                    }
                    onModeChange={setExtendedBlendMode}
                    onOpacityChange={setExtendedBlendOpacity}
                    onApply={() => void applyExtendedBlendMergeDown()}
                  />
                </Suspense>
                </StudioInspectorSection>
              )}

              {/* 위치·크기·회전·불투명도는 StudioFigmaDesignPanel 한 곳에서
                  같은 커밋 규칙으로 다룬다. 여기에는 자유 변형의 별도 축인
                  기울이기만 남겨 서로 다른 최소값과 히스토리가 충돌하지 않게 한다. */}
              {(selected.type === "image" || selected.type === "text" || selected.type === "sticker") && (
                <StudioInspectorSection
                  sectionId="element.layout"
                  loadingLabel={tPanelLoading("studio.canvas.panelLoading.tiltTool", "기울이기를 여는 중...")}
                >
                    <StudioSkewPanel
                      value={{ skewX: selected.skewX, skewY: selected.skewY }}
                      onPatch={(patch) => patchEl(selected.id, normalizeSkewPatch(patch) as Partial<El>)}
                      onReset={() => patchEl(selected.id, { skewX: undefined, skewY: undefined } as Partial<El>)}
                    />
                </StudioInspectorSection>
              )}

              {(selected.type === "focusLines"
                || selected.type === "speedLines"
                || selected.type === "frame") ? (
                <StudioInspectorSection
                  sectionId={selected.type === "frame" ? "element.cut-frame" : "element.effect-lines"}
                  loadingLabel={selected.type === "frame"
                    ? tPanelLoading("studio.canvas.panelLoading.panelSplitTool", "컷 분할 도구를 여는 중...")
                    : tPanelLoading("studio.canvas.panelLoading.effectLines", "집중선·속도선을 여는 중...")}
                >
                {(() => {
                  const frameClipSummary =
                    selected.type === "frame"
                      ? summarizeCutContainedClipState(selected, elements)
                      : null;
                  return (
                    <StudioInspectorFocusSpeedFrameControls
                      selected={selected}
                      panelGutter={panelGutter}
                      panelSplitActive={panelSplitActive}
                      panelSplitHint={panelSplitHint}
                      panelSplitRatio={panelSplitRatio}
                      onPatch={(patch) => patchEl(selected.id, patch)}
                      onPanelSplitRatioChange={setPanelSplitRatio}
                      onSplitFrame={splitFrameSelected}
                      onCommitKnifeSplit={({ targetFrameId, frames }) => splitCut({ cutId: targetFrameId, way: { kind: "shapes", shapes: frames } })}
                      onTogglePanelSplit={() => {
                        setPanelSplitHint(null);
                        executeStudioInspectorArmedToggle(panelSplitActive, {
                          disarm: disarmAllPixelTools,
                          setActive: setPanelSplitActive,
                        });
                      }}
                      onPanelGutterChange={(value) => {
                        if (collaborationDocumentLocked) return;
                        setPanelGutter(value);
                        setSharedDocumentNotice(null);
                      }}
                      containedChildCount={frameClipSummary?.totalInside ?? 0}
                      cutOutsideDrawRestricted={frameClipSummary?.allRestrictedInsideCut ?? true}
                      onChangeCutOutsideDrawRestriction={
                        selected.type === "frame"
                          ? (restrict) => {
                              if (collaborationDocumentLocked) return;
                              for (const item of planCutOutsideDrawRestrictionPatches(
                                selected,
                                elements,
                                restrict,
                              )) {
                                patchEl(item.id, item.patch);
                              }
                            }
                          : undefined
                      }
                      onQuickAlignCut={
                        selected.type === "frame"
                          ? (mode) => {
                              if (collaborationDocumentLocked) return;
                              patchEl(
                                selected.id,
                                planWebtoonCutQuickAlign(selected, mode, canvasW, panelGutter) as Partial<El>,
                              );
                            }
                          : undefined
                      }
                      canUndoCutAction={Boolean(model.canUndoDocument)}
                      onUndoCutAction={model.undoDocument}
                    />
                  );
                })()}
                </StudioInspectorSection>
              ) : null}

              <StudioInspectorSelectedImageTools model={model} tabA11y={tabA11y} />

              <StudioInspectorOrderAlignSection
                reorder={reorder}
                alignSelected={alignSelected}
                duplicateSelected={duplicateSelected}
                removeSelected={removeSelected}
              />
                </Suspense>
              </fieldset>
            </div>
          )}
    </>
  );
}
