import type { InkPressureCurveId } from "@toonstudio/studio-brush-platform/pressure-stabilization-presets";

import { clampRegion, type RegionRectBounds, type WorkbenchRasterLayer } from "./layered-stage-canvas-engine";

export interface LayeredStageCanvasGesture {
  readonly pointerId: number;
  readonly tool: "ink-pen" | "eraser" | "region-select";
  readonly layer: WorkbenchRasterLayer | undefined;
  readonly documentId: string;
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly colorHex: string;
  readonly opacityPercent: number;
  readonly brush: {
    readonly baseSizePx: number;
    readonly stabilizationPercent: number;
    readonly pressureAffectsThickness: boolean;
    readonly curveId: InkPressureCurveId;
  };
}

export function layeredStageDragRegion(
  start: { readonly x: number; readonly y: number },
  end: { readonly x: number; readonly y: number },
  canvasWidth: number,
  canvasHeight: number,
): RegionRectBounds {
  const x = Math.floor(Math.min(start.x, end.x));
  const y = Math.floor(Math.min(start.y, end.y));
  return clampRegion({
    kind: "rect", x, y,
    width: Math.max(1, Math.ceil(Math.max(start.x, end.x)) - x),
    height: Math.max(1, Math.ceil(Math.max(start.y, end.y)) - y),
  }, canvasWidth, canvasHeight);
}
