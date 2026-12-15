import { STORY_COLOR_ERROR_KEYS } from "./story-color-errors";
import type { UnderpaintingImageLike } from "../../fill/studio-underpainting-three-layer-engine";
import { assertStoryColorSize, type StoryColorLayer } from "./story-color-model";

export interface StoryColorPixelLayer extends Omit<StoryColorLayer, "png"> {
  readonly imageData: UnderpaintingImageLike;
  readonly visible?: boolean;
}
function channel(back: number, front: number, mode: StoryColorLayer["blendMode"]): number {
  return mode === "multiply" ? back * front : mode === "screen" ? back + front - back * front : front;
}
function over(target: Uint8ClampedArray, source: Uint8ClampedArray, mode: StoryColorLayer["blendMode"], opacity: number): void {
  for (let offset = 0; offset < target.length; offset += 4) {
    const backAlpha = target[offset + 3] / 255, frontAlpha = source[offset + 3] / 255 * opacity;
    const alpha = frontAlpha + backAlpha * (1 - frontAlpha);
    if (!alpha) continue;
    for (let c = 0; c < 3; c++) {
      const back = target[offset + c] / 255, front = source[offset + c] / 255;
      const mixed = (1 - backAlpha) * front + backAlpha * channel(back, front, mode);
      target[offset + c] = Math.round(255 * (frontAlpha * mixed + backAlpha * back * (1 - frontAlpha)) / alpha);
    }
    target[offset + 3] = Math.round(255 * alpha);
  }
}
/** PSD의 클리핑 묶음처럼 기본층 opacity는 그림자·빛을 포함한 묶음에 한 번 적용한다. */
export function compositeStoryColorLayers(width: number, height: number, layers: readonly StoryColorPixelLayer[]): UnderpaintingImageLike {
  assertStoryColorSize(width, height);
  const length = width * height * 4, out = new Uint8ClampedArray(length);
  let group: { pixels: Uint8ClampedArray; mode: StoryColorLayer["blendMode"]; opacity: number } | null = null;
  const flush = () => { if (group) over(out, group.pixels, group.mode, group.opacity); };
  for (const layer of [...layers].reverse()) {
    if (layer.imageData.width !== width || layer.imageData.height !== height || layer.imageData.data.length !== length || !Number.isFinite(layer.opacity) || layer.opacity < 0 || layer.opacity > 1) throw new Error(STORY_COLOR_ERROR_KEYS.compositeGeometry);
    const opacity = layer.visible === false ? 0 : layer.opacity;
    if (!layer.clipping) {
      flush(); group = { pixels: new Uint8ClampedArray(layer.imageData.data), mode: layer.blendMode, opacity }; continue;
    }
    if (!group) throw new Error(STORY_COLOR_ERROR_KEYS.clippingBase);
    for (let offset = 0; offset < length; offset += 4) {
      if (!group.pixels[offset + 3]) continue;
      const alpha = layer.imageData.data[offset + 3] / 255 * opacity;
      for (let c = 0; c < 3; c++) {
        const back = group.pixels[offset + c] / 255, front = layer.imageData.data[offset + c] / 255;
        group.pixels[offset + c] = Math.round(255 * (back * (1 - alpha) + channel(back, front, layer.blendMode) * alpha));
      }
    }
  }
  flush(); return { width, height, data: out };
}
