import { r3c07StatusText } from "./studio-panel-extended-status-i18n";
import { Suspense, useId, useMemo, useState } from "react";

import { collectStudioDocumentColors } from "./project/document-colors";
import { isEffectivelyLocked } from "./layer/layers";
import { studioSelectedLayer } from "./layer/studio-layer-opacity";
import {
  applyStudioMultiSelectionStrokeColor,
  applyStudioMultiSelectionStrokeOpacity,
  applyStudioMultiSelectionStrokeWidth,
  resolveStudioMultiSelectionStrokeColor,
  resolveStudioMultiSelectionStrokeOpacity,
  resolveStudioMultiSelectionStrokeWidth,
  STUDIO_MULTI_SELECTION_STROKE_WIDTH_MIN,
  STUDIO_MULTI_SELECTION_STROKE_WIDTH_STEP,
} from "./workspace/multi-selection-color";
import { StudioMultiTextStyleControls } from "./lettering/StudioMultiTextStyleControls";
import { StudioColorField } from "./color/StudioColorField";
import { StudioInspectorBatchRenameSection } from "./StudioInspectorBatchRenameSection";
import { StudioInspectorSelectionActions } from "./StudioInspectorOrderAlignSection";
import { StudioInspectorMutationLockNotice } from "./StudioInspectorUtilityPanels";

import { useT } from "@/shared/lib/i18n";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";

import type { El } from "./studio-element-model";
import type { StudioInspectorAsideModel } from "./useStudioInspectorAsideModel";

// 필터 목록과 룩을 함께 불러오므로 그림을 골랐을 때만 받는다.
const StudioMultiImageToneControls = lazyRetry(
  () => import("./image-adjustments/StudioMultiImageToneControls").then((mod) => ({ default: mod.StudioMultiImageToneControls })),
  "StudioMultiImageToneControls",
);

/** 다중 선택 명령과 공통 글자 서식을 같은 편집 권한·실행 취소 경계에서 적용한다. */
export function StudioInspectorMultiSelectionSection({
  model,
}: {
  model: StudioInspectorAsideModel;
}) {
  const t = useT();
  const bt = useBilingual("studio.multiSelection");
  const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) => formatI18nTemplate(bt(ko, en), values);
  const {
    alignSelected,
    announceDrawingShortcut,
    commit,
    commitCoalesced,
    elements,
    ensureRecentColorsLoaded,
    finishPatchElCoalescing,
    groups,
    disarmAllPixelTools,
    duplicateSelected,
    inspectorInteractionPolicy,
    inspectorTransientOwners,
    marqueeIds,
    recentColors,
    rememberColor,
    removeSelected,
    reorder,
    requestInspectorColorSample,
  } = model;
  const documentColors = useMemo(
    () => collectStudioDocumentColors(elements),
    [elements],
  );
  // 잠긴 요소(자기 자신 또는 소속 그룹이 잠김)는 정렬·이동처럼 일괄 스타일에서도 바뀌지 않는다.
  // 인스펙터 잠금 게이트는 단일 선택만 보므로 여기서 대상에서 뺀다.
  const targetOptions = useMemo(
    () => ({ isLocked: (element: El) => isEffectivelyLocked(element, groups) }),
    [groups],
  );
  const strokeColorState = useMemo(
    () => resolveStudioMultiSelectionStrokeColor(elements, marqueeIds, targetOptions),
    [elements, marqueeIds, targetOptions],
  );
  const strokeWidthState = useMemo(
    () => resolveStudioMultiSelectionStrokeWidth(elements, marqueeIds, targetOptions),
    [elements, marqueeIds, targetOptions],
  );
  // 레이어를 통째로 고르면 위의 불투명도 칸은 레이어 한 장에 걸린다. 획마다 가진 불투명도는 여기서 바꾼다.
  const strokeOpacity = useMemo(() => {
    const selected = new Set(marqueeIds);
    const isLayer = studioSelectedLayer(elements.filter(({ id }) => selected.has(id)), elements, groups) !== null;
    return isLayer ? resolveStudioMultiSelectionStrokeOpacity(elements, marqueeIds, targetOptions) : null;
  }, [elements, groups, marqueeIds, targetOptions]);
  const strokeOpacityPercent = Math.round((strokeOpacity?.value ?? 1) * 100);
  const hasImages = useMemo(() => {
    const selected = new Set(marqueeIds);
    return elements.some((element) => element.type === "image" && selected.has(element.id));
  }, [elements, marqueeIds]);
  const selectionKey = [...marqueeIds].sort().join(",");
  // 슬라이더 위쪽 끝은 선택이 바뀔 때(또는 더 굵은 선이 생길 때)만 올려 잡는다. 끌 때마다 "지금 가장 굵은 선"으로 다시
  // 계산하면 끄는 동안 값이 줄어드는 것을 따라 위쪽 끝도 줄어, 굵은 선이 의도보다 가늘어지고 다시 올릴 수도 없게 된다.
  const [sliderCap, setSliderCap] = useState({ key: selectionKey, max: strokeWidthState.max });
  let sliderMax = sliderCap.max;
  if (sliderCap.key !== selectionKey || strokeWidthState.max > sliderCap.max) {
    sliderMax = sliderCap.key !== selectionKey ? strokeWidthState.max : Math.max(sliderCap.max, strokeWidthState.max);
    setSliderCap({ key: selectionKey, max: sliderMax });
  }
  const strokeWidthId = useId();
  const strokeOpacityId = useId();
  const strokeColorHistoryKey = `color:multi:${selectionKey}:stroke`;
  const strokeWidthHistoryKey = `width:multi:${selectionKey}:stroke`;
  const applyStrokeWidth = (width: number): void => {
    const next = applyStudioMultiSelectionStrokeWidth(elements, marqueeIds, width, sliderMax, targetOptions);
    if (next.every((element, index) => element === elements[index])) return;
    if (commitCoalesced) {
      commitCoalesced(next, strokeWidthHistoryKey);
      return;
    }
    commit(next);
  };
  const applyStrokeOpacity = (percent: number): void => {
    const next = applyStudioMultiSelectionStrokeOpacity(elements, marqueeIds, percent / 100, targetOptions);
    if (next.every((element, index) => element === elements[index])) return;
    if (commitCoalesced) commitCoalesced(next, `opacity:multi:${selectionKey}:stroke`);
    else commit(next);
  };
  const applyStrokeColor = (color: string | null, preview: boolean): void => {
    const next = applyStudioMultiSelectionStrokeColor(elements, marqueeIds, color, targetOptions);
    if (next.every((element, index) => element === elements[index])) return;
    if (preview && commitCoalesced) {
      commitCoalesced(next, strokeColorHistoryKey);
      return;
    }
    commit(next);
  };

  if (marqueeIds.length < 2) return null;

  return (
    <section
      data-testid="studio-inspector-context-multi-selection"
      data-studio-multi-selection-count={marqueeIds.length}
      aria-label={say("{count}개 선택 묶음 작업", "Actions for {count} selected items", { count: marqueeIds.length })}
      className="rounded-xl border border-line bg-panel/40 p-3"
    >
      <div className="mb-2 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-extrabold tracking-tight text-fg">{bt("선택 묶음 작업", "Selected items")}</p>
          <p className="mt-0.5 text-xs leading-relaxed text-fg-3">
            {t("studio.multiTextStyle.selectionDescription", "글자 색과 크기, 선 색상, 배치, 순서, 이름 바꾸기를 선택한 요소 전체에 한 번에 적용해요.")}
          </p>
        </div>
        <span className="shrink-0 rounded-full bg-accent/15 px-2 py-0.5 text-xs font-bold tabular-nums text-accent">
          {say("{count}개", "{count}", { count: marqueeIds.length })}
        </span>
      </div>

      <StudioInspectorMutationLockNotice
        gate={inspectorInteractionPolicy.selection}
        hasActiveSession={inspectorTransientOwners.length > 0}
        onExit={disarmAllPixelTools}
      />

      <fieldset
        disabled={inspectorInteractionPolicy.selection.disabled}
        title={inspectorInteractionPolicy.selection.reason}
        className="m-0 min-w-0 border-0 p-0 disabled:[&_button]:cursor-not-allowed disabled:[&_button]:opacity-50"
      >
        <legend className="sr-only">{bt("다중 선택 공통 스타일과 빠른 작업", "Shared style and quick actions for the selection")}</legend>
        <StudioMultiTextStyleControls model={model} documentColors={documentColors} />
        {hasImages ? <Suspense fallback={null}><StudioMultiImageToneControls model={model} /></Suspense> : null}
        {strokeColorState.targets.length > 0 ? (
          <div
            className="mb-3 space-y-1.5 rounded-xl border border-line/55 bg-card/55 p-2.5"
            data-testid="studio-multi-selection-stroke-color"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-fg-3">
                {bt("공통 선 스타일", "Shared line style")}
              </p>
              <span className="text-xs tabular-nums text-fg-3">
                {say("{count}개 요소", "Items: {count}", { count: strokeColorState.targets.length })}
              </span>
            </div>
            <StudioColorField
              label={bt("선 색상", "Line color")}
              value={strokeColorState.value}
              purpose="stroke"
              recentColors={recentColors}
              documentColors={documentColors}
              allowNone
              noneLabel={bt("선 없음", "No line")}
              mixed={strokeColorState.mixed}
              onChange={(color) => applyStrokeColor(color, false)}
              onPreview={(color) => applyStrokeColor(color, true)}
              onUseColor={rememberColor}
              onLoadRecentColors={ensureRecentColorsLoaded}
              onInteractionEnd={finishPatchElCoalescing}
              onRequestCanvasEyedropper={
                requestInspectorColorSample
                  ? () =>
                      requestInspectorColorSample((color) => {
                        applyStrokeColor(color, false);
                        rememberColor(color);
                      })
                  : undefined
              }
            />
            {strokeWidthState.value !== null ? (
              <div
                className="flex min-h-11 items-center justify-between gap-2"
                data-testid="studio-multi-selection-stroke-width"
              >
                <label htmlFor={strokeWidthId} className="text-xs font-semibold text-fg-2">
                  {bt("선 두께", "Line width")}
                </label>
                <span className="flex items-center gap-2">
                  <input
                    id={strokeWidthId}
                    type="range"
                    min={STUDIO_MULTI_SELECTION_STROKE_WIDTH_MIN}
                    max={sliderMax}
                    step={STUDIO_MULTI_SELECTION_STROKE_WIDTH_STEP}
                    value={Math.min(sliderMax, strokeWidthState.value)}
                    aria-valuetext={
                      strokeWidthState.mixed
                        ? bt("서로 다른 두께", "Different widths")
                        : strokeWidthState.implicit
                          ? bt("기본 두께", "Default width")
                          : say("{width}픽셀", "{width} pixels", { width: strokeWidthState.value.toFixed(1) })
                    }
                    onChange={(event) => applyStrokeWidth(Number(event.target.value))}
                    onPointerUp={finishPatchElCoalescing}
                    onKeyUp={finishPatchElCoalescing}
                    onBlur={finishPatchElCoalescing}
                    className="h-2 w-24 cursor-pointer accent-accent sm:w-28"
                  />
                  <output htmlFor={strokeWidthId} className="w-14 text-right text-xs tabular-nums text-fg-3">
                    {strokeWidthState.mixed ? bt("섞임", "Mixed") : strokeWidthState.implicit ? bt("기본", "Default") : `${strokeWidthState.value.toFixed(1)}px`}
                  </output>
                </span>
              </div>
            ) : null}
            {strokeOpacity ? (
              <div className="flex min-h-11 items-center justify-between gap-2" data-testid="studio-multi-selection-stroke-opacity">
                <label htmlFor={strokeOpacityId} className="text-xs font-semibold text-fg-2">
                  {bt("획 불투명도", "Stroke opacity")}
                </label>
                <span className="flex items-center gap-2">
                  <input
                    id={strokeOpacityId}
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={strokeOpacityPercent}
                    aria-valuetext={strokeOpacity.mixed ? bt("서로 다른 불투명도", "Different opacities") : `${strokeOpacityPercent}%`}
                    onChange={(event) => applyStrokeOpacity(Number(event.target.value))}
                    onPointerUp={finishPatchElCoalescing}
                    onKeyUp={finishPatchElCoalescing}
                    onBlur={finishPatchElCoalescing}
                    className="h-2 w-24 cursor-pointer accent-accent sm:w-28"
                  />
                  <output htmlFor={strokeOpacityId} className="w-14 text-right text-xs tabular-nums text-fg-3">
                    {strokeOpacity.mixed ? bt("섞임", "Mixed") : `${strokeOpacityPercent}%`}
                  </output>
                </span>
              </div>
            ) : null}
            <p className="text-xs leading-snug text-fg-3">
              {strokeColorState.mixed
                ? bt("선 상태가 서로 달라요. 새 색을 고르면 선택한 요소에 똑같이 적용돼요.", "The lines differ. Pick a color to use it for every selected item.")
                : strokeColorState.includesNone
                  ? bt("선이 없는 요소예요. 색을 고르면 3px 두께의 선으로 시작해요.", "These items have no line. Pick a color to start with a 3px line.")
                  : bt("선택한 요소 전체의 선 색상을 함께 바꿔요.", "Changes the line color of everything selected.")}
            </p>
            {strokeColorState.lockedCount > 0 ? (
              <p className="text-xs leading-snug text-fg-3" data-testid="studio-multi-selection-locked-note">
                {say("잠긴 요소 {count}개는 선 스타일이 바뀌지 않아요. 잠금을 풀면 함께 바꿀 수 있어요.", "Locked items keep their line style ({count}). Unlock them to change them too.", { count: strokeColorState.lockedCount })}
              </p>
            ) : null}
          </div>
        ) : strokeColorState.lockedCount > 0 ? (
          <p className="mb-3 text-xs leading-snug text-fg-3" data-testid="studio-multi-selection-locked-note">
            {r3c07StatusText("studio.panelStatus.r3c07.inspectorMultiSelection.lockedNote", "선택한 선 요소가 모두 잠겨 있어 선 스타일을 바꿀 수 없어요. 잠금을 풀면 바꿀 수 있어요.")}
          </p>
        ) : null}
        <StudioInspectorSelectionActions
          selectionCount={marqueeIds.length}
          reorder={reorder}
          alignSelected={alignSelected}
          duplicateSelected={duplicateSelected}
          removeSelected={removeSelected}
        />
        <StudioInspectorBatchRenameSection
          elements={elements}
          selectedIds={marqueeIds}
          groups={groups}
          commit={(next) => !inspectorInteractionPolicy.selection.disabled && commit(next)}
          announce={announceDrawingShortcut}
        />
      </fieldset>
    </section>
  );
}
