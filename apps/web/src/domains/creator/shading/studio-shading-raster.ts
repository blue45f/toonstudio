/**
 * 자동 명암 패널의 래스터 줄이기(검토 반영). 4K 그림을 순수 JS로 면적 평균하면 메인 스레드를 1초 넘게 막으므로, 문서가
 * 있으면 캔버스 drawImage(브라우저의 고품질 축소)로 줄이고, 캔버스를 쓸 수 없는 환경(시험 등)에서만 JS로 줄인다.
 */
import { resampleStudioShadingImage } from "./studio-shading-depth-geometry";

import type { StudioImageDataLike } from "../studio-filters";

function drawScaled(image: StudioImageDataLike, width: number, height: number): StudioImageDataLike | null {
  if (typeof document === "undefined" || typeof ImageData === "undefined") return null;
  try {
    const source = document.createElement("canvas");
    source.width = image.width;
    source.height = image.height;
    const sourceContext = source.getContext("2d");
    const target = document.createElement("canvas");
    target.width = width;
    target.height = height;
    const targetContext = target.getContext("2d");
    if (!sourceContext || !targetContext) return null;
    sourceContext.putImageData(new ImageData(image.data as Uint8ClampedArray<ArrayBuffer>, image.width, image.height), 0, 0);
    targetContext.imageSmoothingEnabled = true;
    targetContext.imageSmoothingQuality = "high";
    targetContext.drawImage(source, 0, 0, width, height);
    const out = targetContext.getImageData(0, 0, width, height);
    return { width, height, data: out.data };
  } catch {
    return null;
  }
}

/** 긴 변이 maxSide를 넘으면 비율을 지켜 줄인다(넘지 않으면 그대로). */
export function fitStudioShadingRaster(image: StudioImageDataLike, maxSide: number): StudioImageDataLike {
  const scale = maxSide / Math.max(image.width, image.height);
  if (scale >= 1) return image;
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  return drawScaled(image, width, height) ?? resampleStudioShadingImage(image, width, height);
}
