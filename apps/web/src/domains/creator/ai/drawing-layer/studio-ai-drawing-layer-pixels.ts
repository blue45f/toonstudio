import type { StudioFreeRepairRaster } from "../studio-ai-free-image-repair";
import type { StudioAiDrawingLayerMode } from "./studio-ai-drawing-layer-types";

export function validStudioAiDrawingRaster(raster: StudioFreeRepairRaster): boolean {
  return Number.isSafeInteger(raster.width) && Number.isSafeInteger(raster.height)
    && raster.width > 0 && raster.height > 0 && raster.width * raster.height <= 1024 * 1024
    && raster.pixels.length === raster.width * raster.height * 4;
}

/** 생성된 매트를 독립 결과로 만든다. 원본 알파를 다시 곱하거나 원본 RGB를 덧씌우지 않는다. */
export function normalizeStudioAiDrawingLayerPixels(
  generated: StudioFreeRepairRaster, mode: StudioAiDrawingLayerMode,
): StudioFreeRepairRaster | null {
  if (!validStudioAiDrawingRaster(generated)) return null;
  const pixels = new Uint8ClampedArray(generated.pixels.length);
  let dark = false;
  let clear = false;
  let opaqueInput = false;
  for (let index = 0; index < pixels.length; index += 4) {
    const alpha = (generated.pixels[index + 3] ?? 0) / 255;
    const luminance = (generated.pixels[index] ?? 0) * 0.2126
      + (generated.pixels[index + 1] ?? 0) * 0.7152 + (generated.pixels[index + 2] ?? 0) * 0.0722;
    const coverage = Math.round((255 - luminance) * alpha);
    opaqueInput ||= alpha > 0;
    dark ||= coverage >= 16;
    clear ||= coverage <= 1;
    if (mode === "lineart") {
      pixels[index] = pixels[index + 1] = pixels[index + 2] = 255 - coverage;
      pixels[index + 3] = 255;
    } else {
      pixels[index + 3] = coverage;
    }
  }
  // 모두 투명·흰색이거나 전체가 덮인 결과는 적용할 수 있는 선/그림자 매트가 아니다.
  return opaqueInput && dark && clear ? { width: generated.width, height: generated.height, pixels } : null;
}

/** 정사각형 참조에 동일한 비율로 배치한다. 투명 가장자리는 premultiplied alpha로 보간한다. */
export function studioAiDrawingReferencePixels(
  source: StudioFreeRepairRaster, edge: number, white: boolean,
): StudioFreeRepairRaster | null {
  if (!validStudioAiDrawingRaster(source) || !Number.isSafeInteger(edge) || edge < 16 || edge > 504) return null;
  const pixels = new Uint8ClampedArray(edge * edge * 4);
  const size = Math.max(source.width, source.height);
  const cropX = Math.floor((source.width - size) / 2);
  const cropY = Math.floor((source.height - size) / 2);
  for (let y = 0; y < edge; y += 1) {
    for (let x = 0; x < edge; x += 1) {
      const sx = (x + 0.5) * size / edge + cropX - 0.5;
      const sy = (y + 0.5) * size / edge + cropY - 0.5;
      const left = Math.floor(sx);
      const top = Math.floor(sy);
      let a = 0, r = 0, g = 0, b = 0;
      for (let dy = 0; dy < 2; dy += 1) for (let dx = 0; dx < 2; dx += 1) {
        const px = left + dx, py = top + dy;
        if (px < 0 || py < 0 || px >= source.width || py >= source.height) continue;
        const weight = (dx ? sx - left : 1 - (sx - left)) * (dy ? sy - top : 1 - (sy - top));
        const offset = (py * source.width + px) * 4;
        const alpha = (source.pixels[offset + 3] ?? 0) / 255 * weight;
        a += alpha;
        r += (source.pixels[offset] ?? 0) * alpha;
        g += (source.pixels[offset + 1] ?? 0) * alpha;
        b += (source.pixels[offset + 2] ?? 0) * alpha;
      }
      const index = (y * edge + x) * 4;
      if (white) {
        pixels[index] = Math.round(r + 255 * (1 - a));
        pixels[index + 1] = Math.round(g + 255 * (1 - a));
        pixels[index + 2] = Math.round(b + 255 * (1 - a));
        pixels[index + 3] = 255;
      } else if (a > 0) {
        pixels[index] = Math.round(r / a);
        pixels[index + 1] = Math.round(g / a);
        pixels[index + 2] = Math.round(b / a);
        pixels[index + 3] = Math.round(a * 255);
      }
    }
  }
  return { width: edge, height: edge, pixels };
}
