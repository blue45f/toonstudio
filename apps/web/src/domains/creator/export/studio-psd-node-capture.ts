import { studioFrameClip, studioFrameClipBounds } from "@toonstudio/studio-project-model/frame-clip";

import { planStudioStageDocumentViewBox } from "../canvas/studio-stage-document-view";
import { StudioPsdExportError } from "./studio-psd-export-error";

import type { StudioExportStageLike, StudioSceneNodeLike } from "../canvas/studio-stage-handle-types";

export const PSD_EXPORT_MAX_DECODED_BYTES = 128 * 1024 * 1024;

export function findPsdElementNode(stage: StudioExportStageLike, elementId: string): StudioSceneNodeLike | undefined {
  return stage.findOne((node: StudioSceneNodeLike) => {
    const id = node.getAttr("studioElementId");
    return typeof id === "string" && id === elementId;
  });
}

/** Node.toCanvas paints its own surface; resizing/redrawing the whole Stage is unnecessary. */
export function capturePsdDrawNode(
  node: StudioSceneNodeLike,
  stage: StudioExportStageLike,
  canvasW: number,
  canvasH: number,
  scale: number,
): HTMLCanvasElement {
  const previous = { position: stage.position(), scale: stage.scale(), rotation: stage.rotation() };
  const view = planStudioStageDocumentViewBox({
    documentWidth: canvasW, documentHeight: canvasH, effectiveScale: scale,
  });
  try {
    stage.position({ x: view.x, y: view.y });
    stage.scale({ x: view.scaleX, y: view.scaleY });
    stage.rotation(view.rotation);
    return node.toCanvas({ x: 0, y: 0, width: view.width, height: view.height, pixelRatio: 1 });
  } finally {
    stage.position(previous.position);
    stage.scale(previous.scale);
    stage.rotation(previous.rotation);
  }
}

export function assertPsdPixelBudget(bytes: number): void {
  if (bytes > PSD_EXPORT_MAX_DECODED_BYTES) {
    throw new StudioPsdExportError("layerPixelsOverBudget");
  }
}

/** Preserve every nonzero alpha, including faint antialiasing; never guess a brush geometry box. */
export function readPsdDrawPixels(
  canvas: HTMLCanvasElement,
  retainedBytes: number,
  scale: number,
  panel: Parameters<typeof studioFrameClip>[0] | null,
): { imageData: ImageData; left: number; top: number } | null {
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new StudioPsdExportError("strokePixelsUnreadable");
  const bounds = panel ? studioFrameClipBounds(studioFrameClip(panel)) : null;
  const x0 = bounds ? Math.floor(Math.max(0, bounds.x * scale)) : 0;
  const y0 = bounds ? Math.floor(Math.max(0, bounds.y * scale)) : 0;
  const x1 = bounds ? Math.ceil(Math.min(canvas.width, (bounds.x + bounds.width) * scale)) : canvas.width;
  const y1 = bounds ? Math.ceil(Math.min(canvas.height, (bounds.y + bounds.height) * scale)) : canvas.height;
  if (x1 <= x0 || y1 <= y0) return null;
  const transientBytes = retainedBytes + canvas.width * canvas.height * 4;
  const rowBytes = (x1 - x0) * 4;
  assertPsdPixelBudget(transientBytes + rowBytes);
  const bandHeight = Math.min(64, Math.floor((PSD_EXPORT_MAX_DECODED_BYTES - transientBytes) / rowBytes));
  let left = x1;
  let top = y1;
  let right = x0 - 1;
  let bottom = y0 - 1;
  for (let y = y0; y < y1; y += bandHeight) {
    const height = Math.min(bandHeight, y1 - y);
    const pixels = context.getImageData(x0, y, x1 - x0, height).data;
    for (let index = 3; index < pixels.length; index += 4) {
      if (pixels[index] === 0) continue;
      const pixel = (index - 3) / 4;
      const px = x0 + pixel % (x1 - x0);
      const py = y + Math.floor(pixel / (x1 - x0));
      left = Math.min(left, px);
      top = Math.min(top, py);
      right = Math.max(right, px);
      bottom = Math.max(bottom, py);
    }
  }
  if (right < left || bottom < top) return null;
  const width = right - left + 1;
  const height = bottom - top + 1;
  assertPsdPixelBudget(transientBytes + width * height * 4);
  // Pass exact decoded RGBA to ag-psd instead of compositing it through another Canvas surface.
  return { imageData: context.getImageData(left, top, width, height), left, top };
}
