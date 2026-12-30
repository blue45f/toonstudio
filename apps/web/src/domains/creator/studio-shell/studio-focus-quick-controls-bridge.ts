import { resolveStudioActiveToolCommandId } from "../studio-active-tool-command";
import { hasFocusToolIndicator, type FocusToolIndicatorId } from "./studio-focus-tool-indicators";
import type { StudioCuttoonEditorViewSession } from "../studio-cuttoon-editor/StudioCuttoonEditorViewSession";
import type {
  StudioBubbleInlinePatch,
  StudioBubbleInlineState,
} from "../selection/StudioSelectionContextBar";

export type StudioFocusQuickPaletteSection = "ink" | "bubble" | "eraser";
export type StudioFocusQuickBubbleVariant = "speech" | "thought" | "shout";

type DrawingTool = "pen" | "eraser";
export type StudioCanvasFocusActiveTool = DrawingTool | "other" | FocusToolIndicatorId;

type FocusCanvasSignals = Pick<StudioCuttoonEditorViewSession, "tool" | "drawMode"> & Partial<
  Pick<StudioCuttoonEditorViewSession,
    | "advancedFillArmed" | "commentPinArmed" | "commentPlacementActive" | "cropArmed"
    | "eyedropperActive" | "quickShapeActive" | "pixelTool" | "pixelToolArmed" | "pixelForceCircle"
    | "liquifyArmed" | "dodgeBurnArmed" | "wetMixArmed" | "smudgeArmed" | "quickMaskArmed"
    | "layerMaskPaintArmed" | "filterMaskPaintArmed" | "healCloneArmed" | "historyBrushArmed"
    | "puppetWarpArmed" | "nodeEditArmed" | "bubbleShapeArmed" | "panelSplitArmed"
    | "autoColorScribbleCanvasArmed" | "bubbleAnchorPickActive" | "colorRangePickActive"
  >
>;

/** 포인터를 다른 도구가 쓰는 동안 기억해 둔 펜이나 지우개를 켜진 것으로 표시하지 않는다. */
export function resolveStudioFocusActiveTool(s: FocusCanvasSignals): StudioCanvasFocusActiveTool {
  if (s.advancedFillArmed) return "tool.fill";
  if (s.layerMaskPaintArmed || s.filterMaskPaintArmed || s.healCloneArmed
    || s.historyBrushArmed || s.puppetWarpArmed || s.nodeEditArmed || s.bubbleShapeArmed
    || s.panelSplitArmed || s.autoColorScribbleCanvasArmed || s.bubbleAnchorPickActive
    || s.colorRangePickActive) return "other";
  const command = resolveStudioActiveToolCommandId({
    tool: s.tool,
    drawMode: s.drawMode,
    commentPlacementActive: s.commentPinArmed || s.commentPlacementActive,
    cropActive: s.cropArmed,
    liquifyArmed: s.liquifyArmed,
    dodgeBurnArmed: s.dodgeBurnArmed,
    wetMixArmed: s.wetMixArmed,
    smudgeArmed: s.smudgeArmed,
    quickMaskArmed: s.quickMaskArmed,
    eyedropperArmed: s.eyedropperActive,
    quickShapeActive: s.quickShapeActive,
    pixelSelectionTool: s.pixelToolArmed ? s.pixelTool : null,
  });
  if (command === "tool.marquee-ellipse" && s.pixelForceCircle) return "tool.marquee-circle";
  if (command === "tool.lasso" && s.pixelTool === "poly-lasso") return "tool.poly-lasso";
  if (command === "tool.fill" && s.drawMode === "lasso-fill") return "tool.lasso-fill";
  if (command === null && s.pixelToolArmed) {
    if (s.pixelTool === "wand") return "tool.magic-wand";
    if (s.pixelTool === "quick-select") return "tool.quick-select";
    if (s.pixelTool === "brush") return "tool.selection-brush";
  }
  if (hasFocusToolIndicator(command)) return command;
  if (s.tool !== "draw") return "other";
  return command === "tool.pen" ? "pen" : command === "tool.eraser" ? "eraser" : "other";
}

export function studioFocusDrawingBlocked(s: Pick<StudioCuttoonEditorViewSession,
  "activeSurfaceReviewLocked" | "pageEditLocked" | "canvasInteractionBlocked" | "scopedCanvasDrawingAvailable"
>): boolean {
  return s.activeSurfaceReviewLocked || s.pageEditLocked
    || (s.canvasInteractionBlocked && s.scopedCanvasDrawingAvailable !== true);
}

interface StudioFocusQuickControlsOwner {
  readonly drawingTools?: {
    readonly activeTool: StudioCanvasFocusActiveTool;
    readonly blocked: boolean;
    readonly select: (mode: DrawingTool) => void;
    readonly eraser?: {
      readonly intersection: boolean;
      readonly setIntersection: (enabled: boolean) => void;
    };
  };
  readonly color: string;
  readonly strokeWidth: number;
  readonly setColor: (hex: string) => void;
  readonly setStrokeWidth: (width: number) => void;
  readonly addBubble: (variant: StudioFocusQuickBubbleVariant) => void;
  readonly bubbleInlineState?: StudioBubbleInlineState | null;
  readonly onChangeBubbleInline?: (patch: StudioBubbleInlinePatch) => void;
  readonly bubbleReadingOrderOpen?: boolean;
  readonly onToggleBubbleReadingOrder?: () => void;
}

const listeners = new Set<() => void>();
let activeOwner: Readonly<{
  token: symbol;
  value: StudioFocusQuickControlsOwner;
}> | null = null;

function emit(): void {
  for (const listener of listeners) listener();
}

export interface StudioFocusQuickControlsOwnerHandle {
  readonly update: (value: StudioFocusQuickControlsOwner) => void;
  readonly dispose: () => void;
}

/**
 * 집중 캔버스 44px 상단 바의 퀵 팔레트가 편집기 본체(색·획 굵기·말풍선)를 직접 호출하도록
 * 최신 마운트 세대를 등록한다. 입력 중 상태 갱신 시 null 공백 없이 제자리 갱신할 수 있는 핸들을 제공한다.
 */
export function mountStudioFocusQuickControlsOwner(
  initialValue: StudioFocusQuickControlsOwner,
): StudioFocusQuickControlsOwnerHandle {
  const token = Symbol("studio-focus-quick-controls-owner");
  activeOwner = Object.freeze({ token, value: Object.freeze({ ...initialValue }) });
  emit();
  return {
    update(nextValue) {
      if (activeOwner?.token === token) {
        activeOwner = Object.freeze({ token, value: Object.freeze({ ...nextValue }) });
        emit();
      }
    },
    dispose() {
      if (activeOwner?.token === token) {
        activeOwner = null;
        emit();
      }
    },
  };
}

export function registerStudioFocusQuickControlsOwner(
  value: StudioFocusQuickControlsOwner,
): () => void {
  return mountStudioFocusQuickControlsOwner(value).dispose;
}

export function subscribeStudioFocusQuickControls(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getStudioFocusQuickControlsSnapshot(): StudioFocusQuickControlsOwner | null {
  return activeOwner?.value ?? null;
}
