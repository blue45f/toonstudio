import type {
  RestoreStudioViewInput,
  StudioViewRestorePlan,
  StudioViewRotation,
  StudioViewScrollPlan,
  StudioViewStageLayout,
  StudioViewStageLayoutInput,
} from "../studio-view-controls";

export interface StudioViewRestoreDependencies {
  readonly clampZoom: (zoom: number) => number;
  readonly normalizeRotation: (value: number) => StudioViewRotation;
  readonly planStageLayout: (input: StudioViewStageLayoutInput) => StudioViewStageLayout;
  readonly planScrollToDocumentPoint: (input: {
    documentWidth: number;
    documentHeight: number;
    canvasFlipH: boolean;
    canvasRotation: StudioViewRotation;
    scale: number;
    viewportWidth: number;
    viewportHeight: number;
    x: number;
    y: number;
  }) => StudioViewScrollPlan;
}

function finitePositive(value: number, fallback: number): number {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function finiteNonNegative(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * Recalculate scrolling from the saved document center after the restored scale has laid out.
 * Returning null for another page prevents a view from silently jumping to unrelated content.
 */
export function computeStudioViewRestorePlan(
  input: RestoreStudioViewInput,
  deps: StudioViewRestoreDependencies
): StudioViewRestorePlan | null {
  if (input.snapshot.pageId !== input.pageId) return null;

  const scale = finitePositive(input.snapshot.scale, 1);
  const zoom = deps.clampZoom(input.snapshot.zoom);
  const effectiveScale = scale * zoom;
  const viewportWidth = finiteNonNegative(input.viewportWidth);
  const viewportHeight = finiteNonNegative(input.viewportHeight);
  const canvasWidth = finitePositive(input.canvasWidth, 1);
  const canvasHeight = finitePositive(input.canvasHeight, 1);
  const canvasRotation = deps.normalizeRotation(input.snapshot.canvasRotation);
  const stageLayout = deps.planStageLayout({
    documentWidth: canvasWidth,
    documentHeight: canvasHeight,
    scale: effectiveScale,
    canvasFlipH: input.snapshot.canvasFlipH,
    canvasRotation,
  });
  const scroll = deps.planScrollToDocumentPoint({
    documentWidth: canvasWidth,
    documentHeight: canvasHeight,
    canvasFlipH: input.snapshot.canvasFlipH,
    canvasRotation,
    scale: effectiveScale,
    viewportWidth,
    viewportHeight,
    x: input.snapshot.centerX,
    y: input.snapshot.centerY,
  });

  return {
    scale,
    zoom,
    scrollLeft: scroll.scrollLeft,
    scrollTop: scroll.scrollTop,
    canvasFlipH: input.snapshot.canvasFlipH,
    canvasRotation: stageLayout.rotation,
  };
}
