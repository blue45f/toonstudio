"use no memo";

import { useContext, useLayoutEffect, useRef } from "react";
import type { StudioCanvasViewportProps } from "../canvas/StudioCanvasViewportTypes";
import type { StudioCanvasViewportLiveSurfaces } from "../canvas/studio-canvas-viewport-live-surfaces";
import { studioPageCanvasWidth } from "../canvas/studio-page-canvas-size";
import { pageGradeToCssFilter } from "../project/page-grade";
import { StudioCanvasEyedropperContext } from "./studio-canvas-eyedropper-context";
import type { StudioCanvasEyedropperSurface } from "./studio-canvas-eyedropper-surface";

export function useStudioCanvasEyedropperSurface(
  viewport: StudioCanvasViewportProps,
  live: StudioCanvasViewportLiveSurfaces,
): void {
  const registry = useContext(StudioCanvasEyedropperContext)?.surfaceRegistry;
  const owner = useRef({});
  const publish = registry?.publishSurface;
  const release = registry?.releaseSurface;
  useLayoutEffect(() => {
    const preview = live.studioLiveGesturePreviewRenderPlan;
    const transientPresentation = preview.previewElementIds.size > 0 || preview.authoritativeHandoffToken !== "[]"
      || (viewport.webGpuPreviewAuthorized && viewport.webGpuPreviewStrokes.length > 0);
    const unavailableReason = viewport.isExporting || viewport.saving || viewport.timelapseCapturing
      ? "capture-in-progress"
      : viewport.sourceHydrationPending || viewport.collaborationDocumentUnavailable
        || viewport.studioWorkAssetRenderPlaceholders.length > 0 ? "source-not-ready"
        : transientPresentation ? "live-presentation-in-progress" : null;
    const compatibilityReason = live.frameGraphOwnsDocumentPixels ? "gpu-document-owner"
      : live.canonicalDryMediaCanvasVisible || live.canonicalDryMediaHiddenElementId
        || viewport.studioRasterHiddenOperationIds.size > 0 || viewport.webGpuPreviewAuthorized
        ? "partial-document-owner"
        : preview.previewElementIds.size > 0 || preview.authoritativeHandoffToken !== "[]"
          ? "live-gesture-owner" : null;
    const surface: StudioCanvasEyedropperSurface = {
      stage: viewport.stageRef.current, pageId: viewport.activePage.id,
      generation: viewport.studioRevisionProjectGeneration ?? 0,
      canvasW: studioPageCanvasWidth(viewport.activePage), canvasH: viewport.canvasH, effectiveScale: viewport.effScale, grade: viewport.pageGrade,
      requiresCompatibility: viewport.masterEditMode || viewport.timelineOpen || viewport.timelinePlaying
        || viewport.frameAnimOpen || Boolean(viewport.studioBlendPreview || viewport.studioFilterPreview
          || viewport.studioFilterPageComposite || viewport.advancedFillPreview || viewport.nodeEditDraft),
      unsupportedReason: viewport.colorBlindPreview !== "none" ? "color-vision-projection" : null,
      unavailableReason, compatibilityReason,
      projectionRevision: [
        // 문서·선택·숨김 수명은 Host scope가 검증한다. 여기서는 실제 표시용 상태만 비교한다.
        viewport.masterEditMode, viewport.webtoonTheme,
        viewport.timelineOpen, viewport.timelinePlaying, viewport.timelinePlayhead, viewport.timelinePreviewFrame,
        viewport.frameAnimOpen, viewport.frameAnimTargetId, JSON.stringify(viewport.onionSkin),
        viewport.studioBlendPreview, viewport.studioFilterPreview, viewport.studioFilterPageComposite,
        viewport.advancedFillPreview, viewport.nodeEditDraft, preview.authoritativeHandoffToken,
        pageGradeToCssFilter(viewport.pageGrade), viewport.pageGrade.vignette,
      ],
      hasPendingInk: () => Boolean(viewport.drawingRef.current || viewport.liveDraftVisualRef.current),
    };
    publish?.(owner.current, surface);
  });
  useLayoutEffect(() => {
    const identity = owner.current;
    return () => release?.(identity);
  }, [release]);
}
