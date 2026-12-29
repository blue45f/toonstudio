import { STUDIO_INSPECTOR_LAYER_SPLIT_MIN_WIDTH } from "./project/workspace-layout-metrics";
import { Suspense, useId, useMemo } from "react";

import { isEffectivelyHidden } from "./layer/layers";
import { studioLayerOpacity, studioSelectedLayer } from "./layer/studio-layer-opacity";
import {
  resolveStudioFigmaSelectionLayoutMetrics,
  selectStudioFigmaDesignTargets,
} from "./selection/selection-transform-advanced";
import { StudioPathBooleanPanel } from "./studio-page-lazy-ui";
import {
  resolveStudioSelectMatchingOptions,
  selectStudioMatchingElementIds,
  type StudioSelectMatchingCriterion,
} from "./workspace/select-matching";
import { createStudioInspectorTabA11y } from "./inspector/inspector-tab-a11y";
import { StudioFigmaDesignPanel } from "./StudioAutolayoutDesignPanel";
import { StudioInspectorAsideShell } from "./StudioInspectorAsideShell";
import { StudioInspectorContextRouteSync } from "./StudioInspectorContextRouteSync";
import { StudioInspectorDrawingSection } from "./StudioInspectorDrawingSection";
import { StudioInspectorEmptyCoachSection } from "./StudioInspectorEmptyCoachSection";
import { StudioAiDrawingLayerLauncher } from "./ai/drawing-layer/StudioAiDrawingLayerLauncher";
import { StudioCutProductionLauncher } from "./cut-production/StudioCutProductionLauncher";
import { StudioInspectorMultiSelectionSection } from "./StudioInspectorMultiSelectionSection";
import { StudioInspectorSelectionSection } from "./StudioInspectorSelectionSection";
import { StudioInspectorUnselectedImageTools } from "./StudioInspectorUnselectedImageTools";
import { StudioStrokeToBalloonCard } from "./lettering/StudioStrokeToBalloonCard";
import { StudioSelectionMatchingPanel } from "./selection/StudioSelectionMatchingPanel";
import { useStudioInspectorAsideModel } from "./useStudioInspectorAsideModel";
import { preloadStudioPageVectorOps } from "./vector/studio-page-vector-ops-loader";

import type { StudioInspectorAsideProps } from "./StudioInspectorAsideTypes";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export function StudioInspectorAsideBody(props: StudioInspectorAsideProps) {
  const model = useStudioInspectorAsideModel(props);
  const bt = useBilingual("studio.selectionInspector");
  const tabA11y = createStudioInspectorTabA11y(useId());
  const {
    inspectorContentMode,
    inspectorLayout,
    selected,
    elements,
    groups,
    localHiddenElementIds,
    marqueeIds,
    inspectorInteractionPolicy,
    changeInspectorLayout,
    startEditText,
    applyFigmaSelectionLayoutPatch,
    zoomToSelection,
    flipSelected,
    rotateSelectedQuarter,
    shearSelected,
    selectLayersFromNavigator,
    announceDrawingShortcut,
    pathBooleanBusy,
    pathBooleanInspectorUnavailableReason,
    applyPathBooleanCombine,
    applyPathBooleanCombineSync,
  } = model;
  const editTextName = selected?.type === "bubble" ? bt("대사 편집", "Edit dialogue") : bt("글자 편집", "Edit text");
  const hasMultiSelection =
    inspectorContentMode === "selection" && marqueeIds.length > 1;
  const figmaDesignTargets = inspectorContentMode === "selection"
    ? selectStudioFigmaDesignTargets(elements, marqueeIds, selected)
    : [];
  // The precision resolver promotes group W/H and relative rotation on top of the conservative
  // Figma-style metrics, so the numeric panel and the atomic group planner agree on capability.
  const selectionMetrics = resolveStudioFigmaSelectionLayoutMetrics(figmaDesignTargets);
  // 레이어를 통째로 골랐으면 불투명도 칸은 레이어 한 장의 값이다.
  const selectedLayer = studioSelectedLayer(figmaDesignTargets, elements, groups);
  const figmaSelectionMetrics = selectionMetrics && selectedLayer
    ? { ...selectionMetrics, opacity: studioLayerOpacity(selectedLayer, groups), opacityMixed: false }
    : selectionMetrics;
  const matchingSourceId =
    figmaDesignTargets.length === 1 ? figmaDesignTargets[0]!.id : null;
  const visibleMatchingElements = useMemo(
    () => matchingSourceId
      ? elements.filter(
          (element) =>
            !localHiddenElementIds.has(element.id)
            && !isEffectivelyHidden(element, groups),
        )
      : [],
    [elements, groups, localHiddenElementIds, matchingSourceId],
  );
  const matchingOptions = useMemo(
    () => matchingSourceId
      ? resolveStudioSelectMatchingOptions(visibleMatchingElements, matchingSourceId, bt)
      : [],
    [bt, matchingSourceId, visibleMatchingElements],
  );

  const selectMatchingElements = (criterion: StudioSelectMatchingCriterion) => {
    if (!matchingSourceId) return;
    const ids = selectStudioMatchingElementIds(
      visibleMatchingElements,
      matchingSourceId,
      criterion,
    );
    if (ids.length < 2) return;
    const option = matchingOptions.find((candidate) => candidate.criterion === criterion);
    selectLayersFromNavigator(ids);
    announceDrawingShortcut(bt("{name} {count}개 선택", "{name}: {count} selected")
      .replace("{name}", option?.label ?? bt("같은 항목", "Matching items")).replace("{count}", String(ids.length)));
  };

  return (
    <StudioInspectorAsideShell model={model} tabA11y={tabA11y}>
      <StudioInspectorContextRouteSync
        activeImageTool={model.requestedImageTool ?? model.inspectorTransientOwners.find((owner) =>
          owner === "fill" || owner === "retouch" || owner === "mask" || owner === "transform")}
        contentMode={inspectorContentMode}
        layout={inspectorLayout}
        selectedType={selected?.type ?? null}
        onChange={changeInspectorLayout}
      />
      <div
        id={tabA11y.primary.properties.panelId}
        role="tabpanel"
        aria-labelledby={tabA11y.primary.properties.tabId}
        hidden={inspectorLayout.primary !== "properties"}
        className={
          inspectorContentMode === "drawing"
            ? !model.isMobile && model.rightResize.width >= STUDIO_INSPECTOR_LAYER_SPLIT_MIN_WIDTH
              ? "min-h-64 shrink-0 lg:flex lg:flex-col"
              : "min-h-0 lg:flex lg:flex-1 lg:flex-col"
            : "space-y-2"
        }
      >
          {inspectorContentMode === "selection"
            && !hasMultiSelection
            && selected
            && (selected.type === "text"
              || selected.type === "bubble"
              || selected.type === "sticker") ? (
            <button
              type="button"
              disabled={inspectorInteractionPolicy.selection.disabled}
              title={inspectorInteractionPolicy.selection.reason}
              aria-label={editTextName}
              data-studio-inspector-primary-text-edit="true"
              data-inspector-priority="essential"
              data-inspector-control-id="element.edit-text"
              onClick={() => startEditText(selected.id)}
              className={buttonClass({
                size: "md",
                variant: "solid",
                className: "min-h-11 w-full justify-between px-3 text-left",
              })}
            >
              <span>{editTextName}</span>
              <span className="text-xs font-semibold opacity-80">{bt("내용 수정", "Change wording")}</span>
            </button>
          ) : null}
          {inspectorContentMode === "selection" && matchingSourceId ? (
            <StudioSelectionMatchingPanel
              key={matchingSourceId}
              options={matchingOptions}
              onSelect={selectMatchingElements}
            />
          ) : null}
          {inspectorContentMode === "selection" && (
            <div>
              <StudioFigmaDesignPanel
                metrics={figmaSelectionMetrics}
                layerName={selectedLayer?.name}
                pageWidth={model.canvasW}
                disabled={inspectorInteractionPolicy.selection.disabled}
                disabledReason={inspectorInteractionPolicy.selection.reason}
                onChange={applyFigmaSelectionLayoutPatch}
                onZoomToSelection={zoomToSelection}
                onFlipHorizontal={() => flipSelected("horizontal")}
                onFlipVertical={() => flipSelected("vertical")}
                onRotateQuarter={rotateSelectedQuarter}
                onShear={shearSelected}
              />
            </div>
          )}
          {inspectorContentMode === "selection" && !hasMultiSelection && selected?.type === "draw" && !model.masterEditMode ? (
            <StudioStrokeToBalloonCard
              stroke={selected}
              elements={model.elements}
              groups={model.groups}
              leftovers={model.strokeLeftovers(selected)}
              disabled={inspectorInteractionPolicy.selection.disabled}
              disabledReason={inspectorInteractionPolicy.selection.reason}
              onReplace={model.replaceStrokeWithBalloon}
            />
          ) : null}
          {!hasMultiSelection ? (
            <StudioInspectorSelectionSection model={model} tabA11y={tabA11y} />
          ) : (
            <StudioInspectorMultiSelectionSection model={model} />
          )}
          {inspectorContentMode === "selection" && marqueeIds.length === 2 && (
            <div
              aria-label={bt("도형 결합", "Combine shapes")}
              className="rounded-xl border border-line bg-panel/40 p-3"
              onPointerEnter={preloadStudioPageVectorOps}
              onPointerDown={preloadStudioPageVectorOps}
              onFocus={preloadStudioPageVectorOps}
            >
              <Suspense fallback={null}>
                <StudioPathBooleanPanel
                  busy={pathBooleanBusy}
                  unavailableReason={pathBooleanInspectorUnavailableReason}
                  onApply={(op) => applyPathBooleanCombine(op)}
                  fastCombineSection={applyPathBooleanCombineSync
                    ? { onApply: (op) => applyPathBooleanCombineSync(op) }
                    : null}
                />
              </Suspense>
            </div>
          )}
          <StudioAiDrawingLayerLauncher model={model} />
          <StudioCutProductionLauncher model={model} />
          <StudioInspectorEmptyCoachSection model={model} />
          <StudioInspectorDrawingSection model={model} />
          <StudioInspectorUnselectedImageTools model={model} tabA11y={tabA11y} />
      </div>
    </StudioInspectorAsideShell>
  );
}