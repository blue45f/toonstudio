/**
 * Studio Selection Tools Panel
 * 픽셀 선택 — 사각/타원/자유 올가미/다각형 올가미/브러시 + 합치기/빼기/교집합 +
 * 페더/반전/전체선택/확장·축소/회전·뒤집기 + 부분 조정.
 */
import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Circle, Copy, Eraser, Eye,
  FlipHorizontal2, FlipVertical2, Lasso, Maximize2, Minimize2, Move, Paintbrush, Pentagon,
  Pipette, RotateCcw, RotateCw, Scissors, Redo2, Square, Undo2, Compass, X,
} from "lucide-react";
import { useState } from "react";
import { selectionHintCopy, selectionModeCopy, selectionToolCopy } from "./selection/selection-tool-copy";
import { StudioRegionToolsPanel } from "./selection/StudioRegionToolsPanel";
import { COLOR_RANGE_FUZZINESS_RANGE, type ColorRangeSample } from "./studio-color-range";
import { COLOR_RANGE_FUZZINESS_DEFAULT } from "./selection/studio-color-range-limits";
import { SelectionFeatherEdgeIcon } from "./components/StudioDrawingConceptIcons";
import { StudioSliderRow, StudioToggleChip } from "./studio-panel-ui";
import { QUICK_SELECTION_TOLERANCE_DEFAULT, QUICK_SELECTION_TOLERANCE_RANGE } from "./studio-quick-selection";
import {
  SELECTION_BRIGHTNESS_RANGE, SELECTION_BRUSH_RADIUS_DEFAULT, SELECTION_BRUSH_RADIUS_RANGE,
  SELECTION_OPERATION_MODES, SELECTION_EXPAND_DEFAULT, SELECTION_EXPAND_RANGE, SELECTION_FEATHER_RANGE,
  SELECTION_HUE_RANGE, SELECTION_ROTATE_RANGE, SELECTION_TOOLS, isSelectionUsable, planSelectionAdjust,
  type PixelSelection, type SelectionAdjustPlan, type SelectionOperationMode,
  type SelectionContentTransform, type SelectionToolKind,
} from "./studio-selection-tools";
import { StudioToolHintTarget } from "./inspector/StudioToolHint";
import { frozenStatus3Text } from "./studio-authoring-tools-status-i18n";

import type { StudioToolHintPreviewKind } from "./inspector/tool-hint-preview-kind";
import type { StudioToolHintSpec } from "./studio-tool-hints";
import type { ReactElement } from "react";

import { buttonClass as baseButtonClass } from "@/shared/components/ui/button-utils";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

function buttonClass(options: Parameters<typeof baseButtonClass>[0] = {}): string {
  return cn(
    baseButtonClass(options),
    "pointer-coarse:min-h-11 pointer-coarse:min-w-11"
  );
}

const TOOL_ICONS: Record<SelectionToolKind, typeof Square> = {
  rect: Square,
  ellipse: Circle,
  lasso: Lasso,
  "poly-lasso": Pentagon,
  brush: Paintbrush,
};

const TOOL_PREVIEWS = {
  rect: "marquee-rect",
  ellipse: "marquee-ellipse",
  lasso: "lasso",
  "poly-lasso": "polygon-lasso",
  brush: "selection-brush",
} satisfies Record<SelectionToolKind, StudioToolHintPreviewKind>;

const COMBINE_PREVIEWS = {
  replace: "selection-replace",
  add: "selection-add",
  subtract: "selection-subtract",
  intersect: "selection-intersect",
} satisfies Record<SelectionOperationMode, StudioToolHintPreviewKind>;

const SELECTION_ACTION_HINTS = {
  selectAll: {
    id: "pixel-selection-select-all",
    title: "전체 픽셀 선택",
    description: "현재 이미지의 모든 픽셀을 한 번에 선택해요. 기존 선택은 전체 선택으로 바뀌어요.",
    shortcut: "⌘/Ctrl+A",
    preview: "selection-boundary",
    previewVariant: "select-all",
    tip: "선택 기록의 실행 취소로 바로 이전 경계로 돌아갈 수 있어요.",
  },
  clear: {
    id: "pixel-selection-clear",
    title: "선택 해제",
    description: "점선 선택 경계만 모두 해제해요. 이미지 픽셀은 바뀌지 않아요.",
    shortcut: "⌘/Ctrl+D",
    preview: "selection-boundary",
    previewVariant: "clear",
  },
  invert: {
    id: "pixel-selection-invert",
    title: "선택 반전",
    description: "현재 선택의 안과 밖을 맞바꿔요. 부분 보정, 삭제, 채우기 대상도 함께 뒤집혀요.",
    shortcut: "⌘/Ctrl+⇧+I",
    preview: "selection-boundary",
    previewVariant: "invert",
  },
  removeLastSubpath: {
    id: "pixel-selection-remove-last-subpath",
    title: "마지막 선택 영역 제거",
    description: "복합 선택에서 가장 최근에 그린 영역 하나만 빼요. 문서 실행 취소 기록에는 영향을 주지 않아요.",
    preview: "selection-boundary",
    previewVariant: "remove-last-subpath",
  },
  undo: {
    id: "pixel-selection-history-undo",
    title: "선택 작업 실행 취소",
    description: "마지막 선택 생성, 이동, 변형을 되돌려요. 문서 픽셀 기록과는 따로 관리돼요.",
    shortcut: "⌘/Ctrl+Z",
    preview: "selection-history",
    previewVariant: "undo",
  },
  redo: {
    id: "pixel-selection-history-redo",
    title: "선택 작업 다시 실행",
    description: "방금 되돌린 선택 생성, 이동, 변형을 다시 적용해요.",
    shortcut: "⌘/Ctrl+⇧+Z",
    preview: "selection-history",
    previewVariant: "redo",
  },
  expand: {
    id: "pixel-selection-expand",
    title: "선택 경계 확장",
    description: "확장량 슬라이더 값만큼 선택 경계를 바깥쪽으로 넓혀요. 픽셀 내용은 그대로예요.",
    preview: "selection-boundary",
    previewVariant: "expand",
  },
  contract: {
    id: "pixel-selection-contract",
    title: "선택 경계 축소",
    description: "확장량 슬라이더 값만큼 선택 경계를 안쪽으로 줄여요. 픽셀 내용은 그대로예요.",
    preview: "selection-boundary",
    previewVariant: "contract",
  },
  marqueeRotateCustom: {
    id: "pixel-selection-marquee-rotate-custom",
    title: "선택 경계 회전 적용",
    description: "회전 슬라이더 각도만큼 선택 경계만 돌려요. 선택 안의 픽셀은 움직이지 않아요.",
    preview: "selection-marquee-transform",
    previewVariant: "rotate-custom",
  },
  marqueeRotateClockwise90: {
    id: "pixel-selection-marquee-rotate-cw-90",
    title: "선택 경계 시계 방향 90°",
    description: "선택 경계만 시계 방향으로 90° 돌려요. 픽셀 내용은 제자리에 있어요.",
    preview: "selection-marquee-transform",
    previewVariant: "rotate-cw-90",
  },
  marqueeRotateCounterclockwise90: {
    id: "pixel-selection-marquee-rotate-ccw-90",
    title: "선택 경계 반시계 방향 90°",
    description: "선택 경계만 반시계 방향으로 90° 돌려요. 픽셀 내용은 제자리에 있어요.",
    preview: "selection-marquee-transform",
    previewVariant: "rotate-ccw-90",
  },
  marqueeRotate180: {
    id: "pixel-selection-marquee-rotate-180",
    title: "선택 경계 180° 회전",
    description: "선택 경계만 180° 돌려요. 픽셀 내용은 제자리에 있어요.",
    preview: "selection-marquee-transform",
    previewVariant: "rotate-180",
  },
  marqueeFlipX: {
    id: "pixel-selection-marquee-flip-x",
    title: "선택 경계 좌우 반전",
    description: "선택 경계를 중심축 기준으로 좌우 반전해요. 선택한 픽셀 내용은 바꾸지 않아요.",
    preview: "selection-marquee-transform",
    previewVariant: "flip-x",
  },
  marqueeFlipY: {
    id: "pixel-selection-marquee-flip-y",
    title: "선택 경계 상하 반전",
    description: "선택 경계를 중심축 기준으로 상하 반전해요. 선택한 픽셀 내용은 바꾸지 않아요.",
    preview: "selection-marquee-transform",
    previewVariant: "flip-y",
  },
  marqueeScaleUp: {
    id: "pixel-selection-marquee-scale-up",
    title: "선택 경계 1.1배 확대",
    description: "선택 경계를 중심 기준으로 1.1배 키워요. 픽셀 내용은 제자리에 있어요.",
    preview: "selection-marquee-transform",
    previewVariant: "scale-up",
  },
  marqueeScaleDown: {
    id: "pixel-selection-marquee-scale-down",
    title: "선택 경계 0.9배 축소",
    description: "선택 경계를 중심 기준으로 0.9배 줄여요. 픽셀 내용은 제자리에 있어요.",
    preview: "selection-marquee-transform",
    previewVariant: "scale-down",
  },
  contentApply: {
    id: "pixel-selection-content-apply",
    title: "픽셀 내용 변형 적용",
    description: "선택 안 픽셀을 정한 배율과 각도로 변형해 원본에 굽고, 선택 경계도 결과를 따라가요.",
    preview: "selection-content-transform",
    previewVariant: "apply-scale-rotate",
    tip: "경계만 바꾸려면 위쪽의 선택 경계 변형을 사용하세요.",
  },
  contentRotate90: {
    id: "pixel-selection-content-rotate-cw-90",
    title: "픽셀 내용 시계 방향 90°",
    description: "선택 안 픽셀을 시계 방향으로 90° 돌려 원본에 구워요. 선택 경계도 함께 돌아가요.",
    preview: "selection-content-transform",
    previewVariant: "rotate-cw-90",
  },
  contentFlipX: {
    id: "pixel-selection-content-flip-x",
    title: "픽셀 내용 좌우 반전",
    description: "선택 안 픽셀을 좌우로 뒤집어 원본에 구워요. 선택 경계도 결과를 따라가요.",
    preview: "selection-content-transform",
    previewVariant: "flip-x",
  },
  contentFlipY: {
    id: "pixel-selection-content-flip-y",
    title: "픽셀 내용 상하 반전",
    description: "선택 안 픽셀을 상하로 뒤집어 원본에 구워요. 선택 경계도 결과를 따라가요.",
    preview: "selection-content-transform",
    previewVariant: "flip-y",
  },
  brightness: {
    id: "pixel-selection-adjust-brightness",
    title: "선택 영역 밝기 적용",
    description: "선택 영역 안 픽셀의 밝기만 조정해 원본에 구워요. 선택 바깥은 그대로예요.",
    preview: "selection-adjust",
    previewVariant: "brightness",
  },
  hue: {
    id: "pixel-selection-adjust-hue",
    title: "선택 영역 색조 적용",
    description: "선택 영역 안 픽셀의 색조만 돌려 원본에 구워요. 선택 바깥은 그대로예요.",
    preview: "selection-adjust",
    previewVariant: "hue",
  },
  deleteContent: {
    id: "pixel-selection-content-delete",
    title: "선택 영역 삭제",
    description: "선택 영역 안 픽셀을 지워 투명하게 만들어요. 선택 바깥 픽셀은 그대로예요.",
    preview: "selection-content-transform",
    previewVariant: "delete",
  },
  copyToNewLayer: {
    id: "pixel-selection-copy-to-new-layer",
    title: "선택 영역을 새 레이어로 복사",
    description: "선택한 픽셀을 원본에 그대로 둔 채 같은 자리에 새 레이어로 복사해요. 페더 경계의 반투명도 그대로 옮겨져요.",
    tip: "복사한 레이어만 따로 옮기거나 보정하면 원본은 안전하게 남아요.",
  },
  cutToNewLayer: {
    id: "pixel-selection-cut-to-new-layer",
    title: "선택 영역을 새 레이어로 오려내기",
    description: "선택한 픽셀을 원본에서 지우고 같은 자리에 새 레이어로 옮겨요. 두 변경은 되돌리기 한 번으로 함께 취소돼요.",
    tip: "인물만 배경에서 분리해 따로 보정할 때 좋아요.",
  },
  contentAwareFill: {
    id: "pixel-selection-content-aware-fill",
    title: "콘텐츠 인식으로 채우기",
    description: "선택 영역을 지운 뒤 주변 픽셀의 색과 텍스처를 분석해 빈자리를 자연스럽게 채워요.",
    preview: "selection-content-transform",
    previewVariant: "content-aware-fill",
  },
} satisfies Record<string, StudioToolHintSpec>;

/** 색상 범위(Select > Color Range) 섹션 전용 힌트 — 도구별 힌트와 분리해 섹션 게이팅과 함께 관리. */
const COLOR_RANGE_HINTS = {
  pick: {
    id: "pixel-selection-color-range-pick",
    title: "캔버스에서 색 추출",
    description:
      "켠 뒤 이미지 위 지점을 클릭하면 그 색이 샘플로 추가돼요. 여러 지점을 이어서 클릭해 색 범위를 넓힐 수 있어요.",
    preview: "sample",
    tip: "스포이드처럼 클릭할 때마다 샘플이 쌓여요. 다른 도구를 켜면 추출이 해제돼요.",
  },
  preview: {
    id: "pixel-selection-color-range-preview",
    title: "색상 범위 미리보기",
    description:
      "허용량을 조절할 때마다 점선 선택 경계로 결과를 미리 보여 줘요. 끄면 적용 버튼을 눌렀을 때만 계산해요.",
    preview: "selection-boundary",
  },
  clearSamples: {
    id: "pixel-selection-color-range-clear-samples",
    title: "색상 샘플 모두 지우기",
    description: "추출한 색 샘플을 모두 비워요. 선택 영역과 이미지 픽셀은 바뀌지 않아요.",
  },
} satisfies Record<string, StudioToolHintSpec>;

/** 샘플 칩 라벨 — #RRGGBB 대문자 헥사. */
function colorRangeSampleHex(sample: ColorRangeSample): string {
  const channel = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  return `#${channel(sample.r)}${channel(sample.g)}${channel(sample.b)}`.toUpperCase();
}

export type StudioSelectionToolsPanelProps = {
  selection: PixelSelection | null;
  activeTool: SelectionToolKind | null;
  combineMode: SelectionOperationMode;
  brushRadius?: number;
  busy?: boolean;
  /** 다각형 올가미 진행 중 꼭짓점 수 — 상태 라인 표시용. */
  polyLassoPointCount?: number;
  onPickTool: (tool: SelectionToolKind | null) => void;
  onCombineModeChange: (mode: SelectionOperationMode) => void;
  onBrushRadiusChange?: (px: number) => void;
  onFeatherChange: (px: number) => void;
  onToggleInvert: () => void;
  /** 자석 올가미 모드 — 켜면 올가미 궤적·꼭짓점이 가까운 휘도 가장자리로 스냅한다. */
  magneticLasso?: boolean;
  /** 자석 올가미 토글. 없으면 토글 칩이 렌더되지 않는다(하위호환). */
  onToggleMagnetic?: () => void;
  canUndoSelection: boolean; canRestoreClearedSelection?: boolean;
  canRedoSelection: boolean;
  onUndoSelection: () => void;
  onRedoSelection: () => void;
  onUndoSubpath: () => void;
  onClearSelection: () => void;
  onSelectAll: () => void;
  onExpand: (amountNorm: number) => void;
  onContract: (amountNorm: number) => void;
  /** 선택 마퀴만 회전(도, 시계 방향 양수). 픽셀 내용은 유지. */
  onRotate: (degrees: number) => void;
  /** 선택 마퀴 좌우(x)·상하(y) 반전. */
  onFlip: (axis: "x" | "y") => void;
  /** 선택 마퀴만 평행 이동(정규화 dx/dy). 선택 안 드래그와 동일 의미. */
  onTranslate: (dxNorm: number, dyNorm: number) => void;
  /** 선택 마퀴 중심 기준 스케일. */
  onScale: (factor: number) => void;
  /**
   * 내용 변형(Transform) — 선택 안 픽셀을 이동/회전/스케일/반전하고 마퀴도 따라감.
   * 파괴적 굽기(원본 src 교체).
   */
  onContentTransform: (transform: SelectionContentTransform) => void;
  onApplyAdjust: (plan: SelectionAdjustPlan) => void;
  onContentAwareFill: () => void;
  /** 선택 픽셀을 새 레이어로 복사(원본 유지). 없으면 버튼이 렌더되지 않는다(하위호환). */
  onCopyToNewLayer?: () => void;
  /** 선택 픽셀을 새 레이어로 오려내기(원본에서 삭제) — 복사와 한 쌍으로만 노출한다. */
  onCutToNewLayer?: () => void;
  /** 개체 분리 — 선택을 잘라 새 레이어로, 원본에는 배경이 남는다. 없으면 영역 분리 섹션을 숨긴다. */
  onSeparateObject?: () => void;
  /** 배경만 남기기 — 선택 밖만 복사해 배경 레이어로 만든다. */
  onKeepBackgroundOnly?: () => void;
  // ── 색상 범위(Select > Color Range) — 전부 optional. onColorRangeApply 가 없으면 섹션 자체가
  //    렌더되지 않아 기존 렌더 사이트는 코드/마크업 변경 없이 그대로 컴파일·동작한다. ──
  /** 추출한 샘플 색 목록 — 페이지가 소유(캔버스 클릭 샘플링 결과). */
  colorRangeSamples?: readonly ColorRangeSample[];
  /** fuzziness(허용량) — COLOR_RANGE_FUZZINESS_RANGE 범위. 미지정 시 기본값 표시. */
  colorRangeFuzziness?: number;
  /** "캔버스에서 색 추출" 무장 상태 — 페이지가 소유(eyedropper/bubbleAnchorPick 과 동일 규약). */
  colorRangePickArmed?: boolean;
  /** 미리보기 토글 — 켜면 허용량 조절 시 페이지가 스캔을 돌려 점선 경계로 보여준다. */
  colorRangePreviewEnabled?: boolean;
  /** 허용량 슬라이더 실시간 변경(transient preview) — StudioSliderRow 의 onChange 로 전달. */
  onColorRangeFuzzinessChange?: (value: number) => void;
  /** 허용량 슬라이더 확정(제스처 종료 1회) — StudioSliderRow 의 onCommit 으로 전달. */
  onColorRangeFuzzinessCommit?: (value: number) => void;
  onColorRangeTogglePick?: () => void;
  onColorRangeTogglePreview?: () => void;
  /** 샘플 칩 클릭 = 해당 샘플 제거. */
  onColorRangeRemoveSample?: (index: number) => void;
  onColorRangeClearSamples?: () => void;
  /** 색상 범위 → 선택 적용 — 현재 결합 모드(combineMode)를 그대로 따른다. 섹션 게이트 프롭. */
  onColorRangeApply?: () => void;
  // ── 빠른 선택 브러시 — 전부 optional. onToggleQuickSelect 가 없으면 섹션 자체가 렌더되지
  //    않아 기존 렌더 사이트는 코드/마크업 변경 없이 그대로 컴파일·동작한다(색상 범위와 같은 규약). ──
  /** 빠른 선택 브러시 무장 상태 — 페이지가 소유(pixelTool === "quick-select"). */
  quickSelectActive?: boolean;
  /** 허용 오차 슬라이더 값 — QUICK_SELECTION_TOLERANCE_RANGE 범위(표시 단위). */
  quickSelectTolerance?: number;
  onQuickSelectToleranceChange?: (value: number) => void;
  /** 빠른 선택 브러시 무장/해제 토글. 섹션 게이트 프롭. */
  onToggleQuickSelect?: () => void;
};

/** 마퀴 이동 한 칸(정규화) — 이미지 폭 대비 약 2%. */
const MARQUEE_NUDGE = 0.02;

export function StudioSelectionToolsPanel({
  selection,
  activeTool,
  combineMode,
  brushRadius = SELECTION_BRUSH_RADIUS_DEFAULT,
  busy = false,
  polyLassoPointCount = 0,
  onPickTool,
  onCombineModeChange,
  onBrushRadiusChange,
  onFeatherChange,
  onToggleInvert,
  magneticLasso = false,
  onToggleMagnetic,
  canUndoSelection, canRestoreClearedSelection = false,
  canRedoSelection,
  onUndoSelection,
  onRedoSelection,
  onUndoSubpath,
  onClearSelection,
  onSelectAll,
  onExpand,
  onContract,
  onRotate,
  onFlip,
  onTranslate,
  onScale,
  onContentTransform,
  onApplyAdjust,
  onContentAwareFill,
  onCopyToNewLayer,
  onCutToNewLayer,
  onSeparateObject,
  onKeepBackgroundOnly,
  colorRangeSamples = [],
  colorRangeFuzziness = COLOR_RANGE_FUZZINESS_DEFAULT,
  colorRangePickArmed = false,
  colorRangePreviewEnabled = false,
  onColorRangeFuzzinessChange,
  onColorRangeFuzzinessCommit,
  onColorRangeTogglePick,
  onColorRangeTogglePreview,
  onColorRangeRemoveSample,
  onColorRangeClearSamples,
  onColorRangeApply,
  quickSelectActive = false,
  quickSelectTolerance = QUICK_SELECTION_TOLERANCE_DEFAULT,
  onQuickSelectToleranceChange,
  onToggleQuickSelect,
}: StudioSelectionToolsPanelProps): ReactElement {
  const bt = useBilingual("studio.pixelSelection");
  const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) => formatI18nTemplate(bt(ko, en), values);
  const [brightness, setBrightness] = useState(0);
  const [hue, setHue] = useState(0);
  const [expandAmount, setExpandAmount] = useState(SELECTION_EXPAND_DEFAULT);
  const [rotateAmount, setRotateAmount] = useState(15);
  const [contentScale, setContentScale] = useState(1);
  const [contentRotate, setContentRotate] = useState(15);
  const usable = isSelectionUsable(selection);
  const subpathCount = selection?.subpaths.length ?? 0;
  const hasTransformableBoundary = subpathCount > 0;
  const canAdjust = usable && !busy;
  const tools = onBrushRadiusChange ? SELECTION_TOOLS : SELECTION_TOOLS.filter((t) => t.id !== "brush");
  const busyUnavailableReason = busy ? frozenStatus3Text("studio.frozenStatus3.sel.busyWait", "다른 픽셀 작업을 적용하는 동안 기다려 주세요.") : undefined;
  const selectionUnavailableReason = busyUnavailableReason ?? (!usable ? frozenStatus3Text("studio.frozenStatus3.sel.selectPixelsFirst", "먼저 이미지에서 픽셀 영역을 선택하세요.") : undefined);
  const boundaryUnavailableReason = selectionUnavailableReason ?? (!hasTransformableBoundary ? frozenStatus3Text("studio.frozenStatus3.sel.noTransformableBoundary", "전체 이미지 선택에는 변형할 점선 선택 경계가 없어요.") : undefined);
  const restoreClearedSelection = !selection && canUndoSelection && canRestoreClearedSelection;
  const clearUnavailableReason = busyUnavailableReason ?? (!selection && !restoreClearedSelection ? frozenStatus3Text("studio.frozenStatus3.sel.noSelectionToClear", "해제할 선택 영역이 없어요.") : undefined);
  const lastSubpathUnavailableReason = busyUnavailableReason ?? (!selection || subpathCount === 0 ? frozenStatus3Text("studio.frozenStatus3.sel.noSubpathToRemove", "제거할 하위 선택 영역이 없어요.") : undefined);
  const undoUnavailableReason = busyUnavailableReason ?? (!canUndoSelection ? frozenStatus3Text("studio.frozenStatus3.sel.noSelectionUndo", "되돌릴 선택 작업이 없어요.") : undefined);
  const redoUnavailableReason = busyUnavailableReason ?? (!canRedoSelection ? frozenStatus3Text("studio.frozenStatus3.sel.noSelectionRedo", "다시 적용할 선택 작업이 없어요.") : undefined);
  const contentApplyUnavailableReason = selectionUnavailableReason ?? (contentScale === 1 && contentRotate === 0 ? frozenStatus3Text("studio.frozenStatus3.sel.contentChangeFirst", "내용 스케일이나 회전 값을 먼저 변경하세요.") : undefined);
  const brightnessUnavailableReason = selectionUnavailableReason ?? (brightness === 0 ? frozenStatus3Text("studio.frozenStatus3.sel.brightnessNonZero", "밝기 값을 0이 아닌 값으로 조절하세요.") : undefined);
  const hueUnavailableReason = selectionUnavailableReason ?? (hue === 0 ? frozenStatus3Text("studio.frozenStatus3.sel.hueNonZero", "색조 값을 0°가 아닌 값으로 조절하세요.") : undefined);
  const colorRangeSectionVisible = onColorRangeApply !== undefined;
  const colorRangeNoSamplesReason = colorRangeSamples.length === 0 ? frozenStatus3Text("studio.frozenStatus3.sel.extractColorFirst", "먼저 캔버스에서 색을 추출하세요.") : undefined;
  const colorRangeApplyUnavailableReason = busyUnavailableReason ?? colorRangeNoSamplesReason;
  const colorRangePickDisabled = busy && !colorRangePickArmed;
  const colorRangePreviewDisabled =
    !colorRangePreviewEnabled && (busy || colorRangeSamples.length === 0);
  const combineLabel = selectionModeCopy(bt, combineMode).name;

  const applyThenReset = (plan: SelectionAdjustPlan, reset: () => void) => {
    onApplyAdjust(plan);
    reset();
  };

  return (
    <section
      aria-label={bt("픽셀 선택", "Pixel selection")}
      aria-busy={busy}
      className="mt-2.5 space-y-2 rounded-xl border border-line bg-card/45 p-2.5"
      data-studio-pixel-selection="true"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-fg-3">{bt("픽셀 선택", "Pixel selection")}</p>
        <div className="flex items-center gap-1">
          <StudioToolHintTarget
            hint={selectionHintCopy(bt, SELECTION_ACTION_HINTS.selectAll)}
            disabled={busy}
            unavailableReason={busyUnavailableReason}
            preferredSide="left"
          >
            <button
              type="button"
              onClick={onSelectAll}
              disabled={busy}
              className={buttonClass({ size: "sm", variant: "quiet" })}
              aria-label={bt("전체 픽셀 선택", "Select all pixels")}
            >
              {bt("전체", "All")}
            </button>
          </StudioToolHintTarget>
          <StudioToolHintTarget
            hint={selectionHintCopy(bt, restoreClearedSelection ? SELECTION_ACTION_HINTS.undo : SELECTION_ACTION_HINTS.clear)}
            disabled={Boolean(clearUnavailableReason)}
            unavailableReason={clearUnavailableReason}
            preferredSide="left"
          >
            <button
              type="button"
              onClick={restoreClearedSelection ? onUndoSelection : onClearSelection}
              disabled={Boolean(clearUnavailableReason)}
              className={buttonClass({ size: "sm", variant: "quiet" })}
              aria-label={restoreClearedSelection ? bt("직전 선택 복구", "Restore previous selection") : bt("선택 해제", "Clear selection")}
            >
              <RotateCcw className="size-3.5" aria-hidden />
              {restoreClearedSelection ? bt("다시 선택", "Reselect") : bt("해제", "Clear")}
            </button>
          </StudioToolHintTarget>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={bt("선택 도구", "Selection tools")}>
        {tools.map((tool) => {
          const Icon = TOOL_ICONS[tool.id];
          const { name, tip } = selectionToolCopy(bt, tool.id);
          const active = activeTool === tool.id;
          const toolDisabled = busy && !active;
          const toolUnavailableReason = toolDisabled ? busyUnavailableReason : undefined;
          return (
            <StudioToolHintTarget
              key={tool.id}
              hint={{
                id: `pixel-selection-${tool.id}`,
                title: name,
                description: tip,
                preview: TOOL_PREVIEWS[tool.id],
                tip:
                  tool.id === "poly-lasso"
                    ? bt("Enter 또는 더블클릭으로 닫고, Esc로 그리던 경로를 취소할 수 있어요.", "Press Enter or double-click to close it, or Esc to cancel the path.")
                    : undefined,
              }}
              disabled={toolDisabled}
              unavailableReason={toolUnavailableReason}
              preferredSide="left"
            >
              <span className="inline-flex">
                <StudioToggleChip
                  active={active}
                  disabled={toolDisabled}
                  onClick={() => onPickTool(active ? null : tool.id)}
                  aria-label={active ? say("{name} 종료", "Stop {name}", { name }) : name}
                >
                  <span className="inline-flex items-center gap-1">
                    <Icon className="size-3" aria-hidden />
                    {active ? say("{name} 종료", "Stop {name}", { name }) : name}
                  </span>
                </StudioToggleChip>
              </span>
            </StudioToolHintTarget>
          );
        })}
      </div>

      {activeTool === "brush" && onBrushRadiusChange ? (
        <StudioSliderRow
          label={bt("반경", "Radius")}
          min={SELECTION_BRUSH_RADIUS_RANGE.min}
          max={SELECTION_BRUSH_RADIUS_RANGE.max}
          step={SELECTION_BRUSH_RADIUS_RANGE.step}
          value={brushRadius}
          onChange={onBrushRadiusChange}
          disabled={busy}
          readout={`${brushRadius}px`}
        />
      ) : null}

      {onToggleQuickSelect ? (
        <div className="flex flex-col gap-1.5">
          <StudioToolHintTarget
            hint={{
              id: "pixel-selection-quick-select",
              title: bt("빠른 선택 브러시", "Quick select brush"),
              description:
                bt("사진이나 그림 위를 문지르면 색 경계를 따라 선택이 자라요. 마술봉이 한 번 클릭하는 방식이라면, 이건 붓으로 칠하는 만큼 넓어지는 선택이에요.", "Rub over a photo or drawing and the selection grows to the color edges. The magic wand takes one click; this one grows as far as you paint."),
              preview: "selection-brush",
              tip: bt("허용 오차가 클수록 더 넓게 자라요. 합치기, 빼기, 교집합은 위 결합 모드를 그대로 따라요.", "A higher tolerance grows it farther. It adds, subtracts, or intersects as set under Next selection."),
            }}
            disabled={busy && !quickSelectActive}
            unavailableReason={busy && !quickSelectActive ? busyUnavailableReason : undefined}
            preferredSide="left"
          >
            <span className="inline-flex">
              <StudioToggleChip
                active={quickSelectActive}
                disabled={busy && !quickSelectActive}
                onClick={onToggleQuickSelect}
                aria-label={quickSelectActive ? bt("빠른 선택 브러시 종료", "Stop quick select brush") : bt("빠른 선택 브러시", "Quick select brush")}
              >
                <span className="inline-flex items-center gap-1">
                  <Paintbrush className="size-3" aria-hidden />
                  {quickSelectActive ? bt("빠른 선택 종료", "Stop quick select") : bt("빠른 선택", "Quick select")}
                </span>
              </StudioToggleChip>
            </span>
          </StudioToolHintTarget>
          {quickSelectActive ? (
            <>
              <StudioSliderRow
                label={bt("허용 오차", "Tolerance")}
                min={QUICK_SELECTION_TOLERANCE_RANGE.min}
                max={QUICK_SELECTION_TOLERANCE_RANGE.max}
                step={QUICK_SELECTION_TOLERANCE_RANGE.step}
                value={quickSelectTolerance}
                onChange={onQuickSelectToleranceChange ?? (() => undefined)}
                disabled={busy}
                readout={String(quickSelectTolerance)}
              />
              {onBrushRadiusChange ? (
                <StudioSliderRow
                  label={bt("반경", "Radius")}
                  min={SELECTION_BRUSH_RADIUS_RANGE.min}
                  max={SELECTION_BRUSH_RADIUS_RANGE.max}
                  step={SELECTION_BRUSH_RADIUS_RANGE.step}
                  value={brushRadius}
                  onChange={onBrushRadiusChange}
                  disabled={busy}
                  readout={`${brushRadius}px`}
                />
              ) : null}
              <p className="text-xs leading-relaxed text-fg-3" role="status">
                {bt("이미지 위를 문지르면 경계를 따라 선택이 자라요. 손을 떼면 확정돼요.", "Rub over the image and the selection grows to the edges. Let go to keep it.")}
              </p>
            </>
          ) : null}
        </div>
      ) : null}

      {(activeTool === "lasso" || activeTool === "poly-lasso") && onToggleMagnetic ? (
        <div className="flex items-center justify-between gap-2 text-xs text-fg-2">
          <span>
            {bt("자석 올가미", "Magnetic lasso")}
            <span className="ml-1 text-fg-3">{bt("경계에 달라붙기", "Sticks to edges")}</span>
          </span>
          <StudioToggleChip
            active={magneticLasso}
            disabled={busy}
            onClick={onToggleMagnetic}
            aria-label={bt("자석 올가미", "Magnetic lasso")}
          >
            {magneticLasso ? bt("켜짐", "On") : bt("꺼짐", "Off")}
          </StudioToggleChip>
        </div>
      ) : null}

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-fg-2">{bt("다음 선택", "Next selection")}</span>
          <span className="text-xs text-fg-3">
            {bt("Shift 추가 · Alt 빼기", "Shift adds · Alt subtracts")}
          </span>
        </div>
        <div
          className="grid grid-cols-2 gap-1 rounded-lg border border-line/45 bg-bg/35 p-1"
          role="group"
          aria-label={bt("다음 선택 작업", "How the next selection combines")}
        >
          {SELECTION_OPERATION_MODES.map((mode) => ({ ...mode, ...selectionModeCopy(bt, mode.id) })).map((mode) => (
            <StudioToolHintTarget
              key={mode.id}
              hint={{
                id: `pixel-selection-combine-${mode.id}`,
                title: mode.name,
                description: mode.tip,
                preview: COMBINE_PREVIEWS[mode.id],
                shortcut: mode.shortcut,
                tip: mode.id === "replace"
                  ? bt("보통은 새 선택을 사용하고, 그리는 동안 Shift/Alt로 일시 변경할 수 있어요.", "Usually keep this on New, and hold Shift or Alt while drawing to change it for a moment.")
                  : mode.tip,
              }}
              disabled={busy}
              unavailableReason={busyUnavailableReason}
              preferredSide="left"
            >
              <span className="inline-flex min-w-0">
                <StudioToggleChip
                  active={combineMode === mode.id}
                  disabled={busy}
                  onClick={() => onCombineModeChange(mode.id)}
                  aria-label={mode.name}
                >
                  <span className="inline-flex min-w-0 items-center gap-1">
                    <span className="truncate">{mode.name}</span>
                    {mode.shortcut ? (
                      <span className="rounded bg-bg/70 px-1 font-mono text-xs text-fg-3">
                        {mode.shortcut}
                      </span>
                    ) : null}
                  </span>
                </StudioToggleChip>
              </span>
            </StudioToolHintTarget>
          ))}
        </div>
      </div>

      <StudioSliderRow
        label={<span className="inline-flex items-center gap-1"><SelectionFeatherEdgeIcon /><span>{bt("페더", "Feather")}</span></span>}
        min={SELECTION_FEATHER_RANGE.min}
        max={SELECTION_FEATHER_RANGE.max}
        step={SELECTION_FEATHER_RANGE.step}
        value={selection?.featherPx ?? 0}
        onChange={onFeatherChange}
        disabled={busy}
        readout={`${selection?.featherPx ?? 0}px`}
      />
      <p className="text-xs text-fg-3 [word-break:keep-all]">{bt("값이 클수록 선택 테두리가 부드럽게 번져 경계가 자연스러워져요.", "Higher values soften the edge of the selection so it blends in.")}</p>

      <div className="flex flex-wrap items-center gap-1.5">
        <StudioToolHintTarget
          hint={selectionHintCopy(bt, SELECTION_ACTION_HINTS.invert)}
          disabled={busy}
          unavailableReason={busyUnavailableReason}
          preferredSide="left"
        >
          <span className="inline-flex">
            <StudioToggleChip
              active={!!selection?.invert}
              disabled={busy}
              onClick={onToggleInvert}
              aria-label={bt("선택 반전", "Invert selection")}
            >
              {bt("반전", "Invert")}
            </StudioToggleChip>
          </span>
        </StudioToolHintTarget>
        <StudioToolHintTarget
          hint={selectionHintCopy(bt, SELECTION_ACTION_HINTS.removeLastSubpath)}
          disabled={Boolean(lastSubpathUnavailableReason)}
          unavailableReason={lastSubpathUnavailableReason}
          preferredSide="left"
        >
          <button
            type="button"
            onClick={onUndoSubpath}
            disabled={!selection || subpathCount === 0 || busy}
            className={buttonClass({ size: "sm", variant: "quiet" })}
            aria-label={bt("마지막 선택 영역 제거", "Remove last area from the selection")}
          >
            <Undo2 className="size-3.5" aria-hidden />
            {bt("마지막 영역 제거", "Remove last area")}
          </button>
        </StudioToolHintTarget>
      </div>

      <div
        className="flex flex-wrap items-center gap-1.5 rounded-lg border border-line/40 bg-bg/35 p-1.5"
        role="group"
        aria-label={bt("픽셀 선택 기록", "Pixel selection history")}
      >
        <span className="mr-auto text-xs font-medium text-fg-3">{bt("선택 기록", "Selection history")}</span>
        <StudioToolHintTarget
          hint={selectionHintCopy(bt, SELECTION_ACTION_HINTS.undo)}
          disabled={Boolean(undoUnavailableReason)}
          unavailableReason={undoUnavailableReason}
          preferredSide="left"
        >
          <button
            type="button"
            onClick={onUndoSelection}
            disabled={!canUndoSelection || busy}
            className={buttonClass({ size: "sm", variant: "quiet" })}
            aria-label={bt("선택 작업 실행 취소", "Undo selection change")}
          >
            <Undo2 className="size-3.5" aria-hidden />
            {bt("실행 취소", "Undo")}
          </button>
        </StudioToolHintTarget>
        <StudioToolHintTarget
          hint={selectionHintCopy(bt, SELECTION_ACTION_HINTS.redo)}
          disabled={Boolean(redoUnavailableReason)}
          unavailableReason={redoUnavailableReason}
          preferredSide="left"
        >
          <button
            type="button"
            onClick={onRedoSelection}
            disabled={!canRedoSelection || busy}
            className={buttonClass({ size: "sm", variant: "quiet" })}
            aria-label={bt("선택 작업 다시 실행", "Redo selection change")}
          >
            <Redo2 className="size-3.5" aria-hidden />
            {bt("다시 실행", "Redo")}
          </button>
        </StudioToolHintTarget>
      </div>

      {/* 색상 범위 — 이미지 전체에서 샘플 색과 비슷한 픽셀을 비연속으로 선택(Select > Color Range).
          onColorRangeApply 미지정 시 섹션 전체가 렌더되지 않는다(기존 렌더 사이트 하위호환). */}
      {colorRangeSectionVisible ? (
        <div className="space-y-1.5 border-t border-line/40 pt-2" data-studio-color-range="true">
          <div className="flex items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-fg-3">
              <Pipette className="size-3" aria-hidden />
              {bt("색상 범위", "Color range")}
            </p>
            <StudioToolHintTarget
              hint={selectionHintCopy(bt, COLOR_RANGE_HINTS.clearSamples)}
              disabled={Boolean(busyUnavailableReason ?? colorRangeNoSamplesReason)}
              unavailableReason={busyUnavailableReason ?? (colorRangeSamples.length === 0 ? frozenStatus3Text("studio.frozenStatus3.sel.noSamplesToClear", "지울 색 샘플이 없어요.") : undefined)}
              preferredSide="left"
            >
              <button
                type="button"
                onClick={() => onColorRangeClearSamples?.()}
                disabled={busy || colorRangeSamples.length === 0}
                className={buttonClass({ size: "sm", variant: "quiet" })}
                aria-label={bt("색상 샘플 모두 지우기", "Clear all color samples")}
              >
                <Eraser className="size-3.5" aria-hidden />
                {bt("지우기", "Clear")}
              </button>
            </StudioToolHintTarget>
          </div>

          {colorRangeSamples.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={bt("추출한 색상 샘플", "Picked color samples")}>
              {colorRangeSamples.map((sample, index) => {
                const hex = colorRangeSampleHex(sample);
                return (
                  <StudioToolHintTarget
                    key={`${index}-${hex}`}
                    hint={{
                      id: `pixel-selection-color-range-sample-${index}`,
                      title: `${bt("색상 샘플", "Color sample")} ${hex}`,
                      description: bt("클릭하면 이 샘플만 범위에서 빼요. 다른 샘플과 선택 영역은 그대로예요.", "Click to take only this sample out of the range. The other samples and the selection stay as they are."),
                    }}
                    disabled={busy}
                    unavailableReason={busyUnavailableReason}
                    preferredSide="left"
                  >
                    <button
                      type="button"
                      onClick={() => onColorRangeRemoveSample?.(index)}
                      disabled={busy}
                      className={cn(buttonClass({ size: "sm", variant: "quiet" }), "gap-1")}
                      aria-label={say("색상 샘플 {order} ({hex}) 제거", "Remove color sample {order} ({hex})", { order: index + 1, hex })}
                    >
                      <span
                        className="size-3 rounded-full border border-line/60"
                        style={{ backgroundColor: `rgb(${sample.r}, ${sample.g}, ${sample.b})` }}
                        aria-hidden
                      />
                      <span className="font-mono text-xs">{hex}</span>
                      <X className="size-3" aria-hidden />
                    </button>
                  </StudioToolHintTarget>
                );
              })}
            </div>
          ) : (
            <p className="text-xs leading-relaxed text-fg-3">
              {frozenStatus3Text("studio.frozenStatus3.sel.emptyNoSamples", "아직 추출한 색이 없어요. 아래 버튼을 켜고 이미지에서 색을 클릭하세요.")}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-1.5">
            <StudioToolHintTarget
              hint={selectionHintCopy(bt, COLOR_RANGE_HINTS.pick)}
              disabled={colorRangePickDisabled}
              unavailableReason={colorRangePickDisabled ? busyUnavailableReason : undefined}
              preferredSide="left"
            >
              <span className="inline-flex">
                <StudioToggleChip
                  active={colorRangePickArmed}
                  disabled={colorRangePickDisabled}
                  onClick={() => onColorRangeTogglePick?.()}
                  aria-label={colorRangePickArmed ? bt("캔버스 색 추출 종료", "Stop picking colors from the canvas") : bt("캔버스에서 색 추출", "Pick colors from the canvas")}
                >
                  <span className="inline-flex items-center gap-1">
                    <Pipette className="size-3" aria-hidden />
                    {colorRangePickArmed ? bt("색 추출 종료", "Stop picking colors") : bt("캔버스에서 색 추출", "Pick colors from the canvas")}
                  </span>
                </StudioToggleChip>
              </span>
            </StudioToolHintTarget>
            <StudioToolHintTarget
              hint={selectionHintCopy(bt, COLOR_RANGE_HINTS.preview)}
              disabled={colorRangePreviewDisabled}
              unavailableReason={
                colorRangePreviewDisabled
                  ? busyUnavailableReason ?? colorRangeNoSamplesReason
                  : undefined
              }
              preferredSide="left"
            >
              <span className="inline-flex">
                <StudioToggleChip
                  active={colorRangePreviewEnabled}
                  disabled={colorRangePreviewDisabled}
                  onClick={() => onColorRangeTogglePreview?.()}
                  aria-label={colorRangePreviewEnabled ? bt("색상 범위 미리보기 종료", "Stop preview of the color range") : bt("색상 범위 미리보기", "Preview of the color range")}
                >
                  <span className="inline-flex items-center gap-1">
                    <Eye className="size-3" aria-hidden />
                    {colorRangePreviewEnabled ? bt("미리보기 종료", "Stop preview") : bt("미리보기", "Preview")}
                  </span>
                </StudioToggleChip>
              </span>
            </StudioToolHintTarget>
          </div>

          <StudioSliderRow
            label={bt("허용량", "Tolerance")}
            min={COLOR_RANGE_FUZZINESS_RANGE.min}
            max={COLOR_RANGE_FUZZINESS_RANGE.max}
            step={COLOR_RANGE_FUZZINESS_RANGE.step}
            value={colorRangeFuzziness}
            onChange={onColorRangeFuzzinessChange ?? (() => undefined)}
            onCommit={onColorRangeFuzzinessCommit}
            disabled={busy}
            readout={String(colorRangeFuzziness)}
          />

          <StudioToolHintTarget
            hint={{
              id: "pixel-selection-color-range-apply",
              title: bt("색상 범위로 선택", "Select color range"),
              description:
                bt("이미지 전체에서 샘플 색과 비슷한 픽셀을 이어져 있든 아니든 모두 찾아, 현재 결합 모드로 선택 영역에 적용해요.", "Finds every pixel in the image close to the sample colors, connected or not, and applies them to the selection in the current mode."),
              preview: COMBINE_PREVIEWS[combineMode],
              tip: bt("허용량이 클수록 더 넓은 색이 잡혀요. 합치기, 빼기, 교집합은 위 결합 모드를 그대로 따라요.", "A higher tolerance catches more colors. It adds, subtracts, or intersects as set under Next selection."),
            }}
            disabled={Boolean(colorRangeApplyUnavailableReason)}
            unavailableReason={colorRangeApplyUnavailableReason}
            preferredSide="left"
            className="w-full"
          >
            <button
              type="button"
              onClick={() => onColorRangeApply?.()}
              disabled={busy || colorRangeSamples.length === 0}
              className={cn(buttonClass({ size: "sm", variant: "outline" }), "w-full gap-1")}
              aria-label={bt("색상 범위로 선택", "Select color range")}
            >
              <Compass className="size-3.5" aria-hidden />
              {busy ? bt("적용 중...", "Applying...") : `${bt("색상 범위로 선택", "Select color range")} (${combineLabel})`}
            </button>
          </StudioToolHintTarget>

          <p className="text-xs leading-relaxed text-fg-3" role="status">
            {busy
              ? colorRangePickArmed
                ? bt("색상 범위를 계산하고 있어요. 색 추출 도구는 지금 끝낼 수 있어요.", "Working out the color range. You can stop picking colors now.")
                : bt("색상 범위를 계산하고 있어요. 끝날 때까지 설정 변경은 잠시 기다려 주세요.", "Working out the color range. Please wait until it finishes to change the settings.")
              : colorRangePickArmed
                ? bt("이미지 위를 클릭하면 그 지점의 색이 샘플로 추가돼요.", "Click the image to add the color there as a sample.")
                : colorRangeSamples.length > 0
                  ? say("샘플 {count}개 · 허용량 {tolerance} · 마술봉과 달리 떨어져 있는 같은 색도 한 번에 선택돼요.", "Samples {count} · tolerance {tolerance} · unlike the magic wand, it also selects matching colors that aren't connected.", { count: colorRangeSamples.length, tolerance: colorRangeFuzziness })
                  : bt("색을 추출한 뒤 적용하면 이미지 전체에서 비슷한 색이 모두 선택돼요.", "Pick colors, then apply, to select every similar color in the image.")}
          </p>
        </div>
      ) : null}

      {/* 확장 / 축소 */}
      <div className="flex flex-wrap items-center gap-1.5 border-t border-line/40 pt-2">
        <StudioSliderRow
          label={bt("확장량", "Amount")}
          min={SELECTION_EXPAND_RANGE.min}
          max={SELECTION_EXPAND_RANGE.max}
          step={SELECTION_EXPAND_RANGE.step}
          value={expandAmount}
          onChange={setExpandAmount}
          disabled={busy}
          readout={`${Math.round(expandAmount * 1000) / 10}‰`}
        />
        <StudioToolHintTarget
          hint={selectionHintCopy(bt, SELECTION_ACTION_HINTS.expand)}
          disabled={Boolean(boundaryUnavailableReason)}
          unavailableReason={boundaryUnavailableReason}
          preferredSide="left"
        >
          <button
            type="button"
            disabled={Boolean(boundaryUnavailableReason)}
            className={buttonClass({ size: "sm", variant: "outline" })}
            onClick={() => onExpand(expandAmount)}
            aria-label={bt("선택 경계 확장", "Expand selection")}
          >
            <Maximize2 className="size-3.5" aria-hidden />
            {bt("확장", "Expand")}
          </button>
        </StudioToolHintTarget>
        <StudioToolHintTarget
          hint={selectionHintCopy(bt, SELECTION_ACTION_HINTS.contract)}
          disabled={Boolean(boundaryUnavailableReason)}
          unavailableReason={boundaryUnavailableReason}
          preferredSide="left"
        >
          <button
            type="button"
            disabled={Boolean(boundaryUnavailableReason)}
            className={buttonClass({ size: "sm", variant: "outline" })}
            onClick={() => onContract(expandAmount)}
            aria-label={bt("선택 경계 축소", "Contract selection")}
          >
            <Minimize2 className="size-3.5" aria-hidden />
            {bt("축소", "Contract")}
          </button>
        </StudioToolHintTarget>
      </div>

      {/* 선택 마퀴 회전 / 뒤집기 — 픽셀 내용은 그대로, 경계만 변형(Transform Selection). */}
      <div className="space-y-1.5 border-t border-line/40 pt-2">
        <StudioSliderRow
          label={bt("회전", "Rotation")}
          min={SELECTION_ROTATE_RANGE.min}
          max={SELECTION_ROTATE_RANGE.max}
          step={SELECTION_ROTATE_RANGE.step}
          value={rotateAmount}
          onChange={setRotateAmount}
          disabled={busy}
          readout={`${rotateAmount}°`}
        />
        <div className="flex flex-wrap items-center gap-1.5">
          <StudioToolHintTarget
            hint={selectionHintCopy(bt, SELECTION_ACTION_HINTS.marqueeRotateCustom)}
            disabled={Boolean(boundaryUnavailableReason) || rotateAmount === 0}
            unavailableReason={
              boundaryUnavailableReason
              ?? (rotateAmount === 0 ? bt("회전 각도를 0°가 아닌 값으로 설정하세요.", "Set the rotation to something other than 0°.") : undefined)
            }
            preferredSide="left"
          >
            <button
              type="button"
              disabled={Boolean(boundaryUnavailableReason) || rotateAmount === 0}
              className={buttonClass({ size: "sm", variant: "outline" })}
              onClick={() => onRotate(rotateAmount)}
              aria-label={bt("선택 경계 회전 적용", "Apply rotation to the outline")}
            >
              <RotateCw className="size-3.5" aria-hidden />
              {bt("적용", "Apply")}
            </button>
          </StudioToolHintTarget>
          <StudioToolHintTarget
            hint={selectionHintCopy(bt, SELECTION_ACTION_HINTS.marqueeRotateClockwise90)}
            disabled={Boolean(boundaryUnavailableReason)}
            unavailableReason={boundaryUnavailableReason}
            preferredSide="left"
          >
            <button
              type="button"
              disabled={Boolean(boundaryUnavailableReason)}
              className={buttonClass({ size: "sm", variant: "quiet" })}
              onClick={() => onRotate(90)}
              aria-label={bt("선택 경계 시계 방향 90도 회전", "Outline 90° clockwise")}
            >
              <RotateCw className="size-3.5" aria-hidden />
              90°
            </button>
          </StudioToolHintTarget>
          <StudioToolHintTarget
            hint={selectionHintCopy(bt, SELECTION_ACTION_HINTS.marqueeRotateCounterclockwise90)}
            disabled={Boolean(boundaryUnavailableReason)}
            unavailableReason={boundaryUnavailableReason}
            preferredSide="left"
          >
            <button
              type="button"
              disabled={Boolean(boundaryUnavailableReason)}
              className={buttonClass({ size: "sm", variant: "quiet" })}
              onClick={() => onRotate(-90)}
              aria-label={bt("선택 경계 반시계 방향 90도 회전", "Outline 90° counterclockwise")}
            >
              <RotateCcw className="size-3.5" aria-hidden />
              -90°
            </button>
          </StudioToolHintTarget>
          <StudioToolHintTarget
            hint={selectionHintCopy(bt, SELECTION_ACTION_HINTS.marqueeRotate180)}
            disabled={Boolean(boundaryUnavailableReason)}
            unavailableReason={boundaryUnavailableReason}
            preferredSide="left"
          >
            <button
              type="button"
              disabled={Boolean(boundaryUnavailableReason)}
              className={buttonClass({ size: "sm", variant: "quiet" })}
              onClick={() => onRotate(180)}
              aria-label={bt("선택 경계 180도 회전", "Rotate outline 180°")}
            >
              180°
            </button>
          </StudioToolHintTarget>
          <StudioToolHintTarget
            hint={selectionHintCopy(bt, SELECTION_ACTION_HINTS.marqueeFlipX)}
            disabled={Boolean(boundaryUnavailableReason)}
            unavailableReason={boundaryUnavailableReason}
            preferredSide="left"
          >
            <button
              type="button"
              disabled={Boolean(boundaryUnavailableReason)}
              className={buttonClass({ size: "sm", variant: "quiet" })}
              onClick={() => onFlip("x")}
              aria-label={bt("선택 경계 좌우 반전", "Flip outline left/right")}
            >
              <FlipHorizontal2 className="size-3.5" aria-hidden />
              {bt("좌우", "Left/right")}
            </button>
          </StudioToolHintTarget>
          <StudioToolHintTarget
            hint={selectionHintCopy(bt, SELECTION_ACTION_HINTS.marqueeFlipY)}
            disabled={Boolean(boundaryUnavailableReason)}
            unavailableReason={boundaryUnavailableReason}
            preferredSide="left"
          >
            <button
              type="button"
              disabled={Boolean(boundaryUnavailableReason)}
              className={buttonClass({ size: "sm", variant: "quiet" })}
              onClick={() => onFlip("y")}
              aria-label={bt("선택 경계 상하 반전", "Flip outline up/down")}
            >
              <FlipVertical2 className="size-3.5" aria-hidden />
              {bt("상하", "Up/down")}
            </button>
          </StudioToolHintTarget>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 text-xs text-fg-3">
            <Move className="size-3" aria-hidden />
            {bt("마퀴 이동", "Move outline")}
          </span>
          {(
            [
              { dx: -MARQUEE_NUDGE, dy: 0, label: bt("왼쪽", "left"), variant: "translate-left", Icon: ArrowLeft },
              { dx: MARQUEE_NUDGE, dy: 0, label: bt("오른쪽", "right"), variant: "translate-right", Icon: ArrowRight },
              { dx: 0, dy: -MARQUEE_NUDGE, label: bt("위", "up"), variant: "translate-up", Icon: ArrowUp },
              { dx: 0, dy: MARQUEE_NUDGE, label: bt("아래", "down"), variant: "translate-down", Icon: ArrowDown },
            ] as const
          ).map(({ dx, dy, label, variant, Icon }) => (
            <StudioToolHintTarget
              key={variant}
              hint={{
                id: `pixel-selection-marquee-${variant}`,
                title: say("선택 경계 {direction} 이동", "Move outline {direction}", { direction: label }),
                description: say("선택 경계만 {direction} 방향으로 한 칸 옮겨요. 선택 안의 픽셀은 제자리에 있어요.", "Moves only the selection outline one step {direction}. The pixels stay in place.", { direction: label }),
                preview: "selection-marquee-transform",
                previewVariant: variant,
              }}
              disabled={Boolean(boundaryUnavailableReason)}
              unavailableReason={boundaryUnavailableReason}
              preferredSide="left"
            >
              <button
                type="button"
                disabled={Boolean(boundaryUnavailableReason)}
                className={buttonClass({ size: "sm", variant: "quiet" })}
                onClick={() => onTranslate(dx, dy)}
                aria-label={say("선택 경계 {direction} 이동", "Move outline {direction}", { direction: label })}
              >
                <Icon className="size-3.5" aria-hidden />
              </button>
            </StudioToolHintTarget>
          ))}
          <StudioToolHintTarget
            hint={selectionHintCopy(bt, SELECTION_ACTION_HINTS.marqueeScaleUp)}
            disabled={Boolean(boundaryUnavailableReason)}
            unavailableReason={boundaryUnavailableReason}
            preferredSide="left"
          >
            <button
              type="button"
              disabled={Boolean(boundaryUnavailableReason)}
              className={buttonClass({ size: "sm", variant: "quiet" })}
              onClick={() => onScale(1.1)}
              aria-label={bt("선택 경계 1.1배 확대", "Enlarge outline 1.1×")}
            >
              {bt("확대", "Enlarge")}
            </button>
          </StudioToolHintTarget>
          <StudioToolHintTarget
            hint={selectionHintCopy(bt, SELECTION_ACTION_HINTS.marqueeScaleDown)}
            disabled={Boolean(boundaryUnavailableReason)}
            unavailableReason={boundaryUnavailableReason}
            preferredSide="left"
          >
            <button
              type="button"
              disabled={Boolean(boundaryUnavailableReason)}
              className={buttonClass({ size: "sm", variant: "quiet" })}
              onClick={() => onScale(0.9)}
              aria-label={bt("선택 경계 0.9배 축소", "Shrink outline 0.9×")}
            >
              {bt("축소", "Shrink")}
            </button>
          </StudioToolHintTarget>
        </div>
      </div>

      {/* 내용 변형(Transform) — 선택 안 픽셀 내용 변형(굽기). 마퀴 회전/이동과 구분. */}
      <div className="space-y-1.5 border-t border-line/40 pt-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-fg-3">
          {bt("내용 변형 (Transform)", "Transform pixels")}
        </p>
        <StudioSliderRow
          label={bt("내용 스케일", "Pixel scale")}
          min={0.25}
          max={2}
          step={0.05}
          value={contentScale}
          onChange={setContentScale}
          disabled={busy}
          readout={`×${contentScale.toFixed(2)}`}
        />
        <StudioSliderRow
          label={bt("내용 회전", "Pixel rotation")}
          min={SELECTION_ROTATE_RANGE.min}
          max={SELECTION_ROTATE_RANGE.max}
          step={SELECTION_ROTATE_RANGE.step}
          value={contentRotate}
          onChange={setContentRotate}
          disabled={busy}
          readout={`${contentRotate}°`}
        />
        <div className="flex flex-wrap items-center gap-1.5">
          <StudioToolHintTarget
            hint={selectionHintCopy(bt, SELECTION_ACTION_HINTS.contentApply)}
            disabled={Boolean(contentApplyUnavailableReason)}
            unavailableReason={contentApplyUnavailableReason}
            preferredSide="left"
          >
            <button
              type="button"
              disabled={!usable || busy || (contentScale === 1 && contentRotate === 0)}
              className={buttonClass({ size: "sm", variant: "outline" })}
              onClick={() =>
                onContentTransform({
                  scale: contentScale === 1 ? undefined : contentScale,
                  rotateDeg: contentRotate === 0 ? undefined : contentRotate,
                })
              }
              aria-label={bt("픽셀 내용 변형 적용", "Apply transform to pixels")}
            >
              {busy ? bt("적용 중...", "Applying...") : bt("내용 적용", "Apply transform")}
            </button>
          </StudioToolHintTarget>
          <StudioToolHintTarget
            hint={selectionHintCopy(bt, SELECTION_ACTION_HINTS.contentRotate90)}
            disabled={Boolean(selectionUnavailableReason)}
            unavailableReason={selectionUnavailableReason}
            preferredSide="left"
          >
            <button
              type="button"
              disabled={!usable || busy}
              className={buttonClass({ size: "sm", variant: "quiet" })}
              onClick={() => onContentTransform({ rotateDeg: 90 })}
              aria-label={bt("픽셀 내용 시계 방향 90도 회전", "Pixels 90° clockwise")}
            >
              <RotateCw className="size-3.5" aria-hidden />
              {bt("내용 90°", "Pixels 90°")}
            </button>
          </StudioToolHintTarget>
          <StudioToolHintTarget
            hint={selectionHintCopy(bt, SELECTION_ACTION_HINTS.contentFlipX)}
            disabled={Boolean(selectionUnavailableReason)}
            unavailableReason={selectionUnavailableReason}
            preferredSide="left"
          >
            <button
              type="button"
              disabled={!usable || busy}
              className={buttonClass({ size: "sm", variant: "quiet" })}
              onClick={() => onContentTransform({ flipX: true })}
              aria-label={bt("픽셀 내용 좌우 반전", "Flip pixels left/right")}
            >
              <FlipHorizontal2 className="size-3.5" aria-hidden />
              {bt("내용 좌우", "Pixels left/right")}
            </button>
          </StudioToolHintTarget>
          <StudioToolHintTarget
            hint={selectionHintCopy(bt, SELECTION_ACTION_HINTS.contentFlipY)}
            disabled={Boolean(selectionUnavailableReason)}
            unavailableReason={selectionUnavailableReason}
            preferredSide="left"
          >
            <button
              type="button"
              disabled={!usable || busy}
              className={buttonClass({ size: "sm", variant: "quiet" })}
              onClick={() => onContentTransform({ flipY: true })}
              aria-label={bt("픽셀 내용 상하 반전", "Flip pixels up/down")}
            >
              <FlipVertical2 className="size-3.5" aria-hidden />
              {bt("내용 상하", "Pixels up/down")}
            </button>
          </StudioToolHintTarget>
        </div>
        <p className="text-xs leading-relaxed text-fg-3">
          {bt("마퀴만 바꾸려면 위 회전·이동을, 그림 자체를 옮기려면 내용 변형을 쓰세요. ⌘⇧I 반전 · 픽셀 선택 중에는 ⌘D로 해제할 수도 있어요.", "To change only the outline, rotate or move it above. To move the picture itself, use Transform pixels. ⌘⇧I inverts · ⌘D clears the pixel selection.")}
        </p>
      </div>

      <p className="text-xs leading-relaxed text-fg-3" role="status">
        {busy
          ? activeTool
            ? bt("픽셀 작업을 적용하는 중이에요. 새 작업은 잠겼지만 지금 선택 도구는 끝낼 수 있어요.", "Applying a pixel edit. New edits are locked, but you can still stop the current selection tool.")
            : bt("픽셀 작업을 적용하는 중이에요. 완료될 때까지 다른 선택 작업은 잠시 기다려 주세요.", "Applying a pixel edit. Please wait until it finishes to change the selection.")
          : usable
            ? `${say("영역 {count}개 · 페더 {feather}px", "Areas {count} · feather {feather}px", { count: subpathCount, feather: selection!.featherPx })}${selection!.invert ? ` · ${bt("반전", "inverted")}` : ""}`
            : activeTool === "poly-lasso"
              ? polyLassoPointCount > 0
                ? say("꼭짓점 {count}개 · 더블클릭 또는 Enter로 닫기 · Esc 취소", "Corners {count} · double-click or press Enter to close · Esc cancels", { count: polyLassoPointCount })
                : bt("이미지 위를 클릭해 꼭짓점을 찍으세요. 더블클릭하거나 Enter를 누르면 닫혀요.", "Click the image to place corners. Double-click or press Enter to close.")
              : activeTool === "brush"
                ? bt("이미지 위를 붓으로 칠하면 칠한 자리가 선택돼요.", "Paint over the image, and what you paint is selected.")
                : activeTool === "lasso"
                  ? bt("이미지 위에서 드래그해 자유 올가미로 감싸세요. 손을 떼면 자동으로 닫혀요.", "Drag around an area of the image. The lasso closes when you let go.")
                  : activeTool
                    ? bt("이미지 위에서 드래그해 영역을 그리세요. 점선 선택 경계로 영역이 보여요.", "Drag on the image to draw an area. A dashed outline shows it.")
                    : bt("도구를 켜고 이미지 위에서 드래그하면 픽셀을 선택할 수 있어요. 다각형 올가미는 클릭해서 찍어요.", "Turn on a tool and drag on the image to select pixels. The polygon lasso works by clicking.")}
      </p>

      <div className="space-y-1.5 border-t border-line/40 pt-2">
        <div className="flex items-center gap-1.5">
          <StudioSliderRow
            label={bt("밝기", "Brightness")}
            min={SELECTION_BRIGHTNESS_RANGE.min}
            max={SELECTION_BRIGHTNESS_RANGE.max}
            step={SELECTION_BRIGHTNESS_RANGE.step}
            value={brightness}
            onChange={setBrightness}
            disabled={busy}
            readout={String(brightness)}
          />
          <StudioToolHintTarget
            hint={selectionHintCopy(bt, SELECTION_ACTION_HINTS.brightness)}
            disabled={Boolean(brightnessUnavailableReason)}
            unavailableReason={brightnessUnavailableReason}
            preferredSide="left"
          >
            <button
              type="button"
              onClick={() =>
                applyThenReset(
                  planSelectionAdjust("brightness", brightness),
                  () => setBrightness(0)
                )
              }
              disabled={!canAdjust || brightness === 0}
              className={buttonClass({ size: "sm", variant: "outline" })}
              aria-label={bt("선택 영역 밝기 적용", "Apply brightness to the selection")}
            >
              {bt("적용", "Apply")}
            </button>
          </StudioToolHintTarget>
        </div>
        <div className="flex items-center gap-1.5">
          <StudioSliderRow
            label={bt("색조", "Hue")}
            min={SELECTION_HUE_RANGE.min}
            max={SELECTION_HUE_RANGE.max}
            step={SELECTION_HUE_RANGE.step}
            value={hue}
            onChange={setHue}
            disabled={busy}
            readout={`${hue}°`}
          />
          <StudioToolHintTarget
            hint={selectionHintCopy(bt, SELECTION_ACTION_HINTS.hue)}
            disabled={Boolean(hueUnavailableReason)}
            unavailableReason={hueUnavailableReason}
            preferredSide="left"
          >
            <button
              type="button"
              onClick={() =>
                applyThenReset(planSelectionAdjust("hue", hue), () => setHue(0))
              }
              disabled={!canAdjust || hue === 0}
              className={buttonClass({ size: "sm", variant: "outline" })}
              aria-label={bt("선택 영역 색조 적용", "Apply hue to the selection")}
            >
              {bt("적용", "Apply")}
            </button>
          </StudioToolHintTarget>
        </div>
        <StudioToolHintTarget
          hint={selectionHintCopy(bt, SELECTION_ACTION_HINTS.deleteContent)}
          disabled={Boolean(selectionUnavailableReason)}
          unavailableReason={selectionUnavailableReason}
          preferredSide="left"
          className="w-full"
        >
          <button
            type="button"
            onClick={() => onApplyAdjust(planSelectionAdjust("delete"))}
            disabled={!canAdjust}
            className={cn(
              buttonClass({ size: "sm", variant: "quiet" }),
              "w-full gap-1 text-bad"
            )}
            aria-label={bt("선택 영역 삭제", "Delete selected area")}
          >
            <Eraser className="size-3.5" aria-hidden />
            {busy ? bt("적용 중...", "Applying...") : bt("선택 영역 삭제", "Delete selected area")}
          </button>
        </StudioToolHintTarget>
        <StudioToolHintTarget
          hint={selectionHintCopy(bt, SELECTION_ACTION_HINTS.contentAwareFill)}
          disabled={Boolean(selectionUnavailableReason)}
          unavailableReason={selectionUnavailableReason}
          preferredSide="left"
          className="w-full"
        >
          <button
            type="button"
            onClick={onContentAwareFill}
            disabled={!canAdjust}
            className={cn(buttonClass({ size: "sm", variant: "outline" }), "w-full gap-1")}
            aria-label={bt("콘텐츠 인식으로 채우기", "Content-aware fill")}
          >
            <Compass className="size-3.5" aria-hidden />
            {busy ? bt("채우는 중...", "Filling...") : bt("콘텐츠 인식으로 채우기", "Content-aware fill")}
          </button>
        </StudioToolHintTarget>
        {onCopyToNewLayer && onCutToNewLayer ? (
          <div className="flex w-full gap-1">
            <StudioToolHintTarget
              hint={selectionHintCopy(bt, SELECTION_ACTION_HINTS.copyToNewLayer)}
              disabled={Boolean(selectionUnavailableReason)}
              unavailableReason={selectionUnavailableReason}
              preferredSide="left"
              className="flex-1"
            >
              <button
                type="button"
                onClick={onCopyToNewLayer}
                disabled={!canAdjust}
                className={cn(buttonClass({ size: "sm", variant: "outline" }), "w-full gap-1")}
                aria-label={bt("선택 영역을 새 레이어로 복사", "Copy to new layer, selected pixels only")}
              >
                <Copy className="size-3.5" aria-hidden />
                {bt("새 레이어로 복사", "Copy to new layer")}
              </button>
            </StudioToolHintTarget>
            <StudioToolHintTarget
              hint={selectionHintCopy(bt, SELECTION_ACTION_HINTS.cutToNewLayer)}
              disabled={Boolean(selectionUnavailableReason)}
              unavailableReason={selectionUnavailableReason}
              preferredSide="left"
              className="flex-1"
            >
              <button type="button" onClick={onCutToNewLayer} disabled={!canAdjust} className={cn(buttonClass({ size: "sm", variant: "outline" }), "w-full gap-1")} aria-label={bt("선택 영역을 새 레이어로 오려내기", "Cut to new layer, selected pixels only")}>
                <Scissors className="size-3.5" aria-hidden />{bt("새 레이어로 오려내기", "Cut to new layer")}
              </button>
            </StudioToolHintTarget>
          </div>
        ) : null}
        {onSeparateObject || onKeepBackgroundOnly ? (
          <StudioRegionToolsPanel
            hasSelection={canAdjust}
            busy={busy}
            onSeparateObject={onSeparateObject}
            onKeepBackgroundOnly={onKeepBackgroundOnly}
          />
        ) : null}
      </div>
    </section>
  );
}
