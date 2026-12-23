import { findStudioStageDocument, readStudioStageDocumentOnly } from "../canvas/studio-stage-document-only";
import { readStudioStageInDocumentView } from "../canvas/studio-stage-document-view";
import { STUDIO_LIVE_TRANSFORM_PREVIEW_ACTIVE_ATTR } from "../studio-selection-chrome-mirror";
import type { StudioEyedropperCapturePlan, StudioEyedropperImageDataLike } from "../color/eyedropper-capture";
import type { StudioCanvasEyedropperCaptureResult } from "./studio-canvas-eyedropper-source";
import type { StudioCanvasEyedropperSurface } from "./studio-canvas-eyedropper-surface";
import { readStudioCanvasEyedropperPixels } from "./studio-canvas-eyedropper-pixels";

export interface StudioCanvasEyedropperCompatibilityInput {
  readonly surface: StudioCanvasEyedropperSurface;
  readonly plan: StudioEyedropperCapturePlan;
  readonly signal: AbortSignal;
  readonly isCurrent: () => boolean;
}

/** 화면 소유권이 완전한 호환 트리만 읽는다. UI·문서·기록 상태를 갱신하거나 획을 확정하지 않는다. */
export function captureStudioCanvasEyedropperCompatibility(
  { surface, plan, signal, isCurrent }: StudioCanvasEyedropperCompatibilityInput,
  readPixels?: (canvas: HTMLCanvasElement) => StudioEyedropperImageDataLike | null,
): StudioCanvasEyedropperCaptureResult {
  if (signal.aborted || !isCurrent()) return { status: "unavailable", reason: "aborted" };
  if (surface.unavailableReason) return { status: "unavailable", reason: surface.unavailableReason };
  if (surface.unsupportedReason || surface.compatibilityReason) {
    return { status: "unsupported", reason: surface.unsupportedReason ?? surface.compatibilityReason ?? "incomplete-surface" };
  }
  const stage = surface.stage;
  if (!stage || surface.hasPendingInk()) return { status: "unavailable", reason: "surface-not-ready" };
  const document = findStudioStageDocument(stage);
  if (!document) return { status: "unsupported", reason: "incomplete-compatibility-tree" };
  if (stage.find(node => node.isDragging() || Boolean(node.getAttr(STUDIO_LIVE_TRANSFORM_PREVIEW_ACTIVE_ATTR))).length > 0) {
    return { status: "unavailable", reason: "transform-in-progress" };
  }
  let canvas: HTMLCanvasElement | null = null;
  try {
    canvas = readStudioStageDocumentOnly(stage, document, { paper: true }, () => readStudioStageInDocumentView(stage, {
      documentWidth: surface.canvasW, documentHeight: surface.canvasH,
      effectiveScale: 1, capturePixelRatio: 1,
      captureRegion: { x: plan.x, y: plan.y, width: plan.width, height: plan.height },
    }, () => stage.toCanvas({ pixelRatio: 1 })));
    if (signal.aborted || !isCurrent()) return { status: "unavailable", reason: "aborted" };
    return readStudioCanvasEyedropperPixels(canvas, plan, { width: surface.canvasW, height: surface.canvasH }, surface.grade, { readPixels });
  } catch {
    return { status: "unavailable", reason: signal.aborted ? "aborted" : "compatibility-read-failed" };
  } finally {
    if (canvas) { canvas.width = 1; canvas.height = 1; }
  }
}
