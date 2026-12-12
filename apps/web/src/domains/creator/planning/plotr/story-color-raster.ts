import { inspectStudioPngStructure } from "@toonstudio/contracts/studio-png-structure";
import type { UnderpaintingImageLike } from "../../fill/studio-underpainting-three-layer-engine";
import { assertStoryColorSize, STORY_COLOR_LIMITS, type StoryColorSource } from "./story-color-model";
import { decodeStoryColorBitmap } from "./story-color-source";

export function storyColorCanvas(width: number, height: number) {
  assertStoryColorSize(width, height);
  if (typeof OffscreenCanvas !== "function") throw new Error("이 브라우저는 채색 Worker의 OffscreenCanvas를 지원하지 않아요.");
  const element = new OffscreenCanvas(width, height); const context = element.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("채색 Worker의 2D 캔버스를 열지 못했어요."); return { element, context };
}
export async function storyColorSourceRgba(source: StoryColorSource): Promise<UnderpaintingImageLike> {
  const bitmap = await decodeStoryColorBitmap(source); const target = storyColorCanvas(source.width, source.height);
  try { target.context.drawImage(bitmap, 0, 0); return { width: source.width, height: source.height, data: target.context.getImageData(0, 0, source.width, source.height).data }; }
  finally { bitmap.close(); target.element.width = 0; target.element.height = 0; }
}
/** Keep unassociated RGB samples intact; Canvas PNG roundtrips quantize low alpha. */
export async function storyColorPng(image: UnderpaintingImageLike): Promise<Blob> {
  assertStoryColorSize(image.width, image.height);
  const { encodePublishRasterPng } = await import("../../wasm64-publish-continuity-resilience/publish-raster-png");
  const bytes = encodePublishRasterPng(new Uint8ClampedArray(image.data), image.width, image.height);
  if (!bytes.length || bytes.length > STORY_COLOR_LIMITS.maxResultBytes) throw new Error("PNG 채색 결과를 만들지 못했어요.");
  return new Blob([Uint8Array.from(bytes).buffer], { type: "image/png" });
}
export async function decodeStoryColorPixels(blob: Blob, width: number, height: number): Promise<UnderpaintingImageLike> {
  assertStoryColorSize(width, height); if (blob.type !== "image/png" || blob.size > STORY_COLOR_LIMITS.maxResultBytes) throw new Error("보관된 채색 레이어 형식이 달라요.");
  const bytes = new Uint8Array(await blob.arrayBuffer()); inspectStudioPngStructure(bytes, width, height);
  const { boundedStoryColorPngInput } = await import("./story-color-png-decode");
  const codecBytes = await boundedStoryColorPngInput(bytes, width, height);
  const { decodePng } = await import("image-js");
  const decoded = decodePng(codecBytes);
  if (decoded.width !== width || decoded.height !== height || decoded.bitDepth !== 8) throw new Error("레이어의 실제 크기 또는 픽셀 형식이 달라요.");
  const rgba = decoded.colorModel === "RGBA" ? decoded : decoded.convertColor("RGBA");
  return { width, height, data: new Uint8ClampedArray(rgba.getRawImage().data) };
}
