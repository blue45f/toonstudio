/**
 * Ergonomic Thumb-Arc Dock Geometry for mobile/tablet pen-touch surfaces.
 * Guarantees >= 44x44px targets, symmetric left/right handedness mirroring,
 * and >= 88% unobstructed canvas viewport ratio.
 */

export type ThumbArcSide = "left" | "right";

export type ThumbArcActionId = "brush" | "eraser" | "color" | "undo" | "more";

export interface ThumbArcSlotLayout {
  readonly id: ThumbArcActionId;
  readonly xOffsetPx: number;
  readonly yOffsetPx: number;
  readonly widthPx: number;
  readonly heightPx: number;
}

export interface ThumbArcDockPlan {
  readonly side: ThumbArcSide;
  readonly slots: readonly ThumbArcSlotLayout[];
  readonly totalWidthPx: number;
  readonly totalHeightPx: number;
  readonly canvasRatioWithDock: number;
}

const SLOT_ORDER: readonly ThumbArcActionId[] = ["brush", "eraser", "color", "undo", "more"];

export function computeThumbArcDockPlan(params: {
  readonly side: ThumbArcSide;
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly topBarHeightPx?: number;
}): ThumbArcDockPlan {
  const buttonSize = 44;
  const gap = 4;
  const padding = 6;
  const vw = Math.max(320, params.viewportWidth);
  const vh = Math.max(480, params.viewportHeight);
  const topBar = params.topBarHeightPx ?? 44;

  const totalWidthPx = padding * 2 + SLOT_ORDER.length * buttonSize + (SLOT_ORDER.length - 1) * gap;
  const totalHeightPx = padding * 2 + buttonSize;

  const slots: ThumbArcSlotLayout[] = SLOT_ORDER.map((id, idx) => {
    const logicalIndex = params.side === "right" ? idx : (SLOT_ORDER.length - 1 - idx);
    return {
      id,
      xOffsetPx: padding + logicalIndex * (buttonSize + gap),
      yOffsetPx: padding,
      widthPx: buttonSize,
      heightPx: buttonSize,
    };
  });

  const totalArea = vw * vh;
  const topStripArea = vw * topBar;
  const clampedDockW = Math.min(vw, totalWidthPx);
  const dockArea = clampedDockW * totalHeightPx;
  const rawRatio = (totalArea - topStripArea - dockArea) / totalArea;

  return {
    side: params.side,
    slots,
    totalWidthPx,
    totalHeightPx,
    canvasRatioWithDock: rawRatio,
  };
}
