import type { StudioFreeRepairRaster } from "../studio-ai-free-image-repair";
import { validStudioAiDrawingRaster } from "./studio-ai-drawing-layer-pixels";

export interface StudioAiLineartSourceGuide {
  readonly width: number;
  readonly height: number;
  readonly ink: Uint8ClampedArray;
  readonly support: Uint8ClampedArray;
}

function localMaximum(values: Uint8ClampedArray, width: number, height: number, radius: number): Uint8ClampedArray {
  const horizontal = new Uint8ClampedArray(values.length);
  const maximum = new Uint8ClampedArray(values.length);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    let value = 0;
    for (let sx = Math.max(0, x - radius); sx <= Math.min(width - 1, x + radius); sx += 1) {
      value = Math.max(value, values[y * width + sx] ?? 0);
    }
    horizontal[y * width + x] = value;
  }
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    let value = 0;
    for (let sy = Math.max(0, y - radius); sy <= Math.min(height - 1, y + radius); sy += 1) {
      value = Math.max(value, horizontal[sy * width + x] ?? 0);
    }
    maximum[y * width + x] = value;
  }
  return maximum;
}

function colorBoundary(
  rgb: Uint8ClampedArray, luminance: Uint8ClampedArray, width: number, height: number, x: number, y: number,
): number {
  const pixel = y * width + x;
  const offset = pixel * 3;
  let contrast = 0;
  for (let sy = Math.max(0, y - 1); sy <= Math.min(height - 1, y + 1); sy += 1) {
    for (let sx = Math.max(0, x - 1); sx <= Math.min(width - 1, x + 1); sx += 1) {
      const neighbor = sy * width + sx;
      const other = neighbor * 3;
      const channelDistance = Math.max(
        Math.abs((rgb[offset] ?? 0) - (rgb[other] ?? 0)),
        Math.abs((rgb[offset + 1] ?? 0) - (rgb[other + 1] ?? 0)),
        Math.abs((rgb[offset + 2] ?? 0) - (rgb[other + 2] ?? 0)),
      );
      const lightDistance = Math.abs((luminance[pixel] ?? 0) - (luminance[neighbor] ?? 0));
      // 밝기가 같은 색 경계도 보존한다. 기존 밝기 대비는 위의 국소 최댓값이 담당한다.
      contrast = Math.max(contrast, Math.round(Math.max(0, channelDistance - lightDistance) / 2));
    }
  }
  return contrast;
}

/** 원본 선과 색 경계를 찾는다. 투명 RGB는 흰 바탕에 합성하여 안내선으로 쓰지 않는다. */
export function prepareStudioAiLineartSourceGuide(source: StudioFreeRepairRaster): StudioAiLineartSourceGuide | null {
  if (!validStudioAiDrawingRaster(source)) return null;
  const { width, height } = source;
  const luminance = new Uint8ClampedArray(width * height);
  const rgb = new Uint8ClampedArray(width * height * 3);
  for (let pixel = 0; pixel < luminance.length; pixel += 1) {
    const offset = pixel * 4;
    const alpha = (source.pixels[offset + 3] ?? 0) / 255;
    const value = (source.pixels[offset] ?? 0) * 0.2126
      + (source.pixels[offset + 1] ?? 0) * 0.7152 + (source.pixels[offset + 2] ?? 0) * 0.0722;
    luminance[pixel] = Math.round(value * alpha + 255 * (1 - alpha));
    for (let channel = 0; channel < 3; channel += 1) {
      rgb[pixel * 3 + channel] = Math.round((source.pixels[offset + channel] ?? 0) * alpha + 255 * (1 - alpha));
    }
  }
  const edge = Math.max(width, height);
  const contrastRadius = Math.max(1, Math.min(3, Math.round(edge / 384)));
  const maximum = localMaximum(luminance, width, height, contrastRadius);
  const ink = new Uint8ClampedArray(luminance.length);
  let hasContour = false;
  for (let pixel = 0; pixel < ink.length; pixel += 1) {
    const lightContrast = (maximum[pixel] ?? 0) - (luminance[pixel] ?? 0);
    const contrast = lightContrast >= 32 ? lightContrast : Math.max(lightContrast,
      colorBoundary(rgb, luminance, width, height, pixel % width, Math.floor(pixel / width)));
    ink[pixel] = contrast >= 8 ? contrast : 0;
    hasContour ||= contrast >= 16;
  }
  // 보존할 선이 없는 입력은 제공자 호출 전에 거절한다.
  if (!hasContour) return null;
  const support = new Uint8ClampedArray(ink.length);
  const supportRadius = Math.max(1, Math.min(2, Math.round(edge / 512)));
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    let value = 0;
    for (let sy = Math.max(0, y - supportRadius); sy <= Math.min(height - 1, y + supportRadius); sy += 1) {
      for (let sx = Math.max(0, x - supportRadius); sx <= Math.min(width - 1, x + supportRadius); sx += 1) {
        const strength = Math.min(1, (ink[sy * width + sx] ?? 0) / 32);
        const distance = Math.max(Math.abs(sx - x), Math.abs(sy - y));
        value = Math.max(value, Math.round(strength * 255 * (supportRadius + 1 - distance) / (supportRadius + 1)));
      }
    }
    support[y * width + x] = value;
  }
  return { width, height, ink, support };
}

/** 원래 선은 유지하고 그 주변의 생성 선만 허용한다. 원본·생성 버퍼는 수정하지 않는다. */
export function constrainStudioAiLineartToSource(
  guide: StudioAiLineartSourceGuide, generated: StudioFreeRepairRaster,
): StudioFreeRepairRaster | null {
  if (!validStudioAiDrawingRaster(generated) || guide.width !== generated.width || guide.height !== generated.height
    || guide.ink.length !== generated.width * generated.height || guide.support.length !== guide.ink.length) return null;
  const pixels = new Uint8ClampedArray(generated.pixels.length);
  let dark = false;
  let clear = false;
  for (let pixel = 0; pixel < guide.ink.length; pixel += 1) {
    const offset = pixel * 4;
    const alpha = (generated.pixels[offset + 3] ?? 0) / 255;
    const luminance = (generated.pixels[offset] ?? 0) * 0.2126
      + (generated.pixels[offset + 1] ?? 0) * 0.7152 + (generated.pixels[offset + 2] ?? 0) * 0.0722;
    const generatedInk = (255 - luminance) * alpha;
    const ink = Math.max(guide.ink[pixel] ?? 0, Math.round(generatedInk * (guide.support[pixel] ?? 0) / 255));
    pixels[offset] = pixels[offset + 1] = pixels[offset + 2] = 255 - ink;
    pixels[offset + 3] = 255;
    dark ||= ink >= 16;
    clear ||= ink <= 1;
  }
  return dark && clear ? { width: generated.width, height: generated.height, pixels } : null;
}
