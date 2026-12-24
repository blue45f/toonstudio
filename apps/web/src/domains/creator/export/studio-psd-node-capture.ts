import { studioFrameClip, studioFrameClipBounds } from "@toonstudio/studio-project-model/frame-clip";

import { planStudioStageDocumentViewBox } from "../canvas/studio-stage-document-view";
import { studioShadowReach, type StudioShadowShape } from "../render/studio-shadow-reach";
import { StudioPsdExportError } from "./studio-psd-export-error";

import type { StudioContainerLike, StudioExportStageLike, StudioSceneNodeLike } from "../canvas/studio-stage-handle-types";

export const PSD_EXPORT_MAX_DECODED_BYTES = 128 * 1024 * 1024;

export function findPsdElementNode(stage: StudioExportStageLike, elementId: string): StudioSceneNodeLike | undefined {
  return stage.findOne((node: StudioSceneNodeLike) => {
    const id = node.getAttr("studioElementId");
    return typeof id === "string" && id === elementId;
  });
}

/**
 * 노드의 불투명도를 떼어 PSD 레이어에 적어도 화면과 같은지. 도형 하나와 한 장으로 합치는 묶음은 다 그린 뒤 한 번만 옅어진다.
 *
 * 품은 도형을 하나씩 옅게 하는 묶음이나 그림자가 있는 도형은 겹친 자리가 비쳐 보여서, 레이어의 불투명도로는 같은 모습이 나오지 않는다.
 */
const fadesOnce = (node: StudioSceneNodeLike): boolean =>
  node.getClassName() === "Group" ? node.getAttr("isolated") === true : node.getAttr("shadowEnabled") === false || !node.getAttr("shadowColor");

/** 요소를 `draw`로 뜬 픽셀과, 거기에 굽지 않은 불투명도. 합성 모드와 함께 PSD 레이어가 건다. 픽셀에도 구우면 두 번 옅어진다. */
export function capturePsdElementNode(node: StudioSceneNodeLike, draw: () => HTMLCanvasElement): { readonly canvas: HTMLCanvasElement; readonly opacity: number } {
  const composite = node.globalCompositeOperation(), opacity = node.opacity(), isApart = opacity !== 1 && fadesOnce(node);
  try {
    if (composite) node.globalCompositeOperation("source-over");
    if (isApart) node.opacity(1);
    return { canvas: draw(), opacity: isApart ? opacity : 1 };
  } finally {
    if (composite) node.globalCompositeOperation(composite);
    if (isApart) node.opacity(opacity);
  }
}

const shapesIn = (node: StudioSceneNodeLike): readonly StudioSceneNodeLike[] =>
  "getChildren" in node ? (node as StudioContainerLike).getChildren().flatMap(shapesIn) : [node];
const isShadowShape = (node: object): node is StudioShadowShape => "hasShadow" in node;

/** 요소의 그림자가 칸 밖으로 나가는 거리(문서 단위). 그림자가 없으면 0이다. */
export function psdShadowReach(node: StudioSceneNodeLike, stage: StudioExportStageLike): number {
  const shapes: readonly object[] = shapesIn(node);
  return studioShadowReach(shapes.filter(isShadowShape), stage);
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
