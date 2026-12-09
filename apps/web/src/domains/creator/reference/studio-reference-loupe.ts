import type { StudioAsset } from "../studio-asset-library";
import { planStudioEyedropperCapture } from "../studio-eyedropper-capture";
import type { StudioEyedropperPointerAnchor } from "../studio-eyedropper-loupe";
import type { StudioEyedropperPreviewFrame } from "../studio-eyedropper-preview-store";
import type { StudioReferenceBoardItem, StudioReferenceBoardItemView } from "../studio-reference-board";
import {
  mapStudioReferenceBoardPointToSourcePixel, sampleStudioReferenceRasterPixel, studioReferenceItemFramePercent,
  type StudioReferenceColorSampleGeometry, type StudioReferenceImageRaster, type StudioReferencePoint,
} from "../studio-reference-color-sampler";

export interface StudioReferenceColorRasterCache {
  readonly itemId: string;
  readonly source: string;
  readonly raster: StudioReferenceImageRaster;
}

/** 클릭과 확대경이 동일한 object-contain·변형 좌표 계약을 쓴다. */
export function studioReferenceColorSampleGeometry(
  item: StudioReferenceBoardItem,
  view: StudioReferenceBoardItemView,
  board: Readonly<{ width: number; height: number }>,
  asset: Pick<StudioAsset, "width" | "height">,
  raster: StudioReferenceImageRaster,
): Omit<StudioReferenceColorSampleGeometry, "sourceWidth" | "sourceHeight"> {
  const frame = studioReferenceItemFramePercent(item.asset.width ?? asset.width ?? raster.width, item.asset.height ?? asset.height ?? raster.height);
  return {
    boardWidth: board.width, boardHeight: board.height, centerX: view.centerX, centerY: view.centerY,
    frameWidth: board.width * frame.width / 100, frameHeight: board.height * frame.height / 100,
    zoom: view.zoom, rotationDeg: view.rotationDeg, flipX: view.flipX, flipY: view.flipY,
  };
}

/** 이미 분석한 원본에서 최대 11×11만 복사한다. 필터·불투명도·재샘플링은 넣지 않는다. */
export function createStudioReferenceLoupeFrame(
  raster: StudioReferenceImageRaster,
  point: StudioReferencePoint,
  geometry: Omit<StudioReferenceColorSampleGeometry, "sourceWidth" | "sourceHeight">,
  pointer: StudioEyedropperPointerAnchor,
): StudioEyedropperPreviewFrame | null {
  if (!Number.isSafeInteger(raster.width) || raster.width <= 0
    || !Number.isSafeInteger(raster.height) || raster.height <= 0) return null;
  const required = raster.width * raster.height * 4;
  if (!Number.isSafeInteger(required) || required < 4 || raster.data.length < required
    || !Number.isFinite(pointer.clientX) || !Number.isFinite(pointer.clientY)) return null;
  const pixel = mapStudioReferenceBoardPointToSourcePixel(point, { ...geometry, sourceWidth: raster.width, sourceHeight: raster.height });
  if (!pixel) return null;
  const plan = planStudioEyedropperCapture({ point: pixel, bounds: raster, averageRadius: 0 });
  if (!plan) return null;
  const data = new Uint8ClampedArray(plan.pixelCount * 4);
  for (let row = 0; row < plan.height; row += 1) {
    const start = ((plan.y + row) * raster.width + plan.x) * 4;
    data.set(raster.data.subarray(start, start + plan.width * 4), row * plan.width * 4);
  }
  const hex = sampleStudioReferenceRasterPixel(raster, pixel);
  const offset = (pixel.y * raster.width + pixel.x) * 4;
  const red = raster.data[offset];
  const green = raster.data[offset + 1];
  const blue = raster.data[offset + 2];
  const alpha = raster.data[offset + 3];
  if (red === undefined || green === undefined || blue === undefined || alpha === undefined) return null;
  return {
    pointer,
    capture: { imageData: { width: plan.width, height: plan.height, data }, sampleX: plan.sampleX, sampleY: plan.sampleY, averageRadius: 0, plan },
    sample: hex ? {
      hex, rgba: [red, green, blue, alpha],
      sampleCount: 1, candidateCount: 1, averageRadius: 0,
    } : null,
    target: "primary", currentTargetColor: "",
    referenceLabel: "X " + pixel.x + " · Y " + pixel.y,
  };
}
