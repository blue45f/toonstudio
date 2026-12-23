/** 획을 다듬은 벡터 경로로 바꿀 수 있는지 가린다. 바꾸는 일은 `studio-paper-vector-document-adapter.ts`가 한다. */

import { resolveStudioBrushRenderFamily, type StudioBrushRenderFamily } from "./brush";
import type { DrawEl } from "../studio-element-model";

const SAFE_CONNECTED_PATH_FAMILIES: ReadonlySet<StudioBrushRenderFamily> = new Set([
  "pen",
  "gpen",
  "calligraphy",
  "perfect",
  "marker",
  "highlighter",
  "neon",
  "glow",
]);

function complexBrushIneligibilityReason(element: DrawEl): string | null {
  const family = resolveStudioBrushRenderFamily(element.brush ?? "pen");
  if (!SAFE_CONNECTED_PATH_FAMILIES.has(family)) {
    return `The ${family} brush family does not have path-stable Paper refinement semantics.`;
  }
  if (
    element.brushDynamics !== undefined
    || element.stamp !== undefined
    || element.stampPipeline !== undefined
    || element.watercolorPipeline !== undefined
    || element.sketch !== undefined
  ) {
    return "Dynamic, stamped, watercolor, or rough brush pipelines cannot be safely resampled.";
  }
  return null;
}

/**
 * Returns null only for an open, connected-path freehand pen whose rendered semantics survive a
 * centerline replacement. Geometry validity and budgets are checked separately by the adapter.
 */
export function studioPaperVectorDocumentIneligibilityReason(
  element: DrawEl,
): string | null {
  if (!element || element.type !== "draw") return "Only drawing elements can be refined.";
  if ((element.kind ?? "freehand") !== "freehand") {
    return "Only freehand drawing elements can be refined.";
  }
  if ((element.mode ?? "pen") !== "pen") return "Eraser paths cannot be refined.";
  if (
    element.fill !== undefined
    || element.gradient !== undefined
    || element.pattern !== undefined
  ) {
    return "Filled or patterned paths cannot be refined by the open-polyline adapter.";
  }
  if ((element.symmetry?.type ?? "none") !== "none") {
    return "Active symmetry must be baked before Paper refinement.";
  }
  return complexBrushIneligibilityReason(element);
}
