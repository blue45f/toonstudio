import { readStudioStageInDocumentView } from "../canvas/studio-stage-document-view";
import { STUDIO_KONVA_DOCUMENT_SHADOW_NAME } from "../workspace/single-object-drag-layer";
import { STUDIO_LIVE_TRANSFORM_PREVIEW_ACTIVE_ATTR } from "../studio-selection-chrome-mirror";
import { CANVAS_W } from "../studio-assets";
import type { StudioEyedropperCapturePlan, StudioEyedropperImageDataLike } from "../color/eyedropper-capture";
import type { StudioCanvasEyedropperCaptureResult } from "./studio-canvas-eyedropper-source";
import type { StudioCanvasEyedropperSurface, StudioEyedropperSurfaceNode } from "./studio-canvas-eyedropper-surface";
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
  const shadow = stage.findOne(`.${STUDIO_KONVA_DOCUMENT_SHADOW_NAME}`);
  const background = stage.findOne(".bg")?.getLayer();
  const artwork = shadow?.getLayer();
  const layers = stage.getLayers();
  if (!shadow || !background || !artwork || background === artwork || !shadow.isVisible()
    || !background.isVisible() || shadow.getClassName() !== "Group" || shadow.getParent() !== artwork
    || layers.indexOf(background) < 0 || layers.indexOf(artwork) <= layers.indexOf(background)) {
    return { status: "unsupported", reason: "incomplete-compatibility-tree" };
  }
  if (stage.find(node => node.isDragging() || Boolean(node.getAttr(STUDIO_LIVE_TRANSFORM_PREVIEW_ACTIVE_ATTR))).length > 0) {
    return { status: "unavailable", reason: "transform-in-progress" };
  }
  const hidden: { node: StudioEyedropperSurfaceNode; value: unknown }[] = [];
  let canvas: HTMLCanvasElement | null = null;
  try {
    // 선택 장식·격자·도구 초안은 픽셀 원본이 아니다. 동기 읽기 동안만 가리고 정확한 속성값으로 복구한다.
    for (const node of [...layers.filter(layer => layer !== background && layer !== artwork),
      ...artwork.getChildren().filter(child => child !== shadow)]) {
      hidden.push({ node, value: node.getAttr("visible") });
      node.visible(false);
    }
    canvas = readStudioStageInDocumentView(stage, {
      documentWidth: CANVAS_W, documentHeight: surface.canvasH,
      effectiveScale: 1, capturePixelRatio: 1,
      captureRegion: { x: plan.x, y: plan.y, width: plan.width, height: plan.height },
    }, () => stage.toCanvas({ pixelRatio: 1 }));
    if (signal.aborted || !isCurrent()) return { status: "unavailable", reason: "aborted" };
    return readStudioCanvasEyedropperPixels(canvas, plan, surface.canvasH, surface.grade, { readPixels });
  } catch {
    return { status: "unavailable", reason: signal.aborted ? "aborted" : "compatibility-read-failed" };
  } finally {
    try {
      for (const { node, value } of hidden) node.setAttr("visible", value);
    } finally {
      try { stage.draw(); } finally {
        if (canvas) { canvas.width = 1; canvas.height = 1; }
      }
    }
  }
}
