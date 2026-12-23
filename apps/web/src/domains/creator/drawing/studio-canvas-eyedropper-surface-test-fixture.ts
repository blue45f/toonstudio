import { DEFAULT_PAGE_GRADE } from "../project/page-grade";
import type { StudioCanvasEyedropperSurface } from "./studio-canvas-eyedropper-surface";

export function eyedropperSurface(patch: Partial<StudioCanvasEyedropperSurface> = {}): StudioCanvasEyedropperSurface {
  return {
    stage: null, pageId: "page-a", generation: 1, canvasW: 720, canvasH: 30_000, effectiveScale: 2,
    grade: DEFAULT_PAGE_GRADE, requiresCompatibility: false, unsupportedReason: null,
    unavailableReason: null, compatibilityReason: null, projectionRevision: ["frame", 0],
    hasPendingInk: () => false, ...patch,
  };
}
