import type { UnderpaintingImageLike } from "../../fill/studio-underpainting-three-layer-engine";
import { assertStoryColorSize, STORY_COLOR_LIMITS, type StoryColorLayer } from "./story-color-model";

export async function encodeStoryColorPsd(composite: UnderpaintingImageLike, layers: readonly (Omit<StoryColorLayer, "png"> & { readonly imageData: UnderpaintingImageLike; readonly visible?: boolean })[]): Promise<Blob> {
  assertStoryColorSize(composite.width, composite.height);
  if (composite.data.length !== composite.width * composite.height * 4 || layers.length < 2 || layers.length > 5) throw new Error("PSD 합성본 또는 레이어 개수가 올바르지 않아요.");
  const children = [...layers].reverse().map(layer => {
    if (layer.imageData.width !== composite.width || layer.imageData.height !== composite.height || layer.imageData.data.length !== composite.data.length) throw new Error("PSD 실제 레이어 크기가 합성본과 달라요.");
    return { name: layer.name, imageData: { width: composite.width, height: composite.height, data: new Uint8ClampedArray(layer.imageData.data) }, blendMode: layer.blendMode, opacity: layer.opacity, hidden: layer.visible === false, clipping: layer.clipping, protected: { transparency: layer.locked, composite: layer.locked, position: layer.locked }, left: 0, top: 0, right: composite.width, bottom: composite.height };
  });
  const { writePsdUint8Array } = await import("ag-psd");
  const bytes = writePsdUint8Array({ width: composite.width, height: composite.height, imageData: { width: composite.width, height: composite.height, data: new Uint8ClampedArray(composite.data) }, children }, { generateThumbnail: false, trimImageData: false, noBackground: true, compress: true });
  if (bytes.length > STORY_COLOR_LIMITS.maxArchiveBytes || bytes[0] !== 56 || bytes[1] !== 66 || bytes[2] !== 80 || bytes[3] !== 83) throw new Error("PSD 결과 형식 또는 128MiB 용량 한도를 확인하지 못했어요.");
  return new Blob([Uint8Array.from(bytes).buffer], { type: "image/vnd.adobe.photoshop" });
}
