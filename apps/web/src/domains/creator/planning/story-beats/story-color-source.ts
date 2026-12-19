import { inspectStrictJpegDimensions, inspectStrictStaticWebpDimensions } from "@toonstudio/contracts/strict-raster-image-inspector";
import { inspectStudioPngStructure } from "@toonstudio/contracts/studio-png-structure";
import { sha256HexPortable } from "@/shared/lib/sha256-portable";
import { withStudioMediaSourceHash, type StudioMediaProvenance } from "../../media-provenance/studio-media-provenance";
import { isStoryRasterDataUrl } from "./story-image-model";
import { assertStoryColorActive, assertStoryColorSize, STORY_COLOR_LIMITS, type StoryColorSource } from "./story-color-model";
import { storyImageText as t } from "./story-image-copy";
import { validateStoryColorSourceOrigin, type StoryColorSourceOrigin } from "./story-color-source-origin";

export function inspectStoryColorBytes(bytes: Uint8Array, mime: string): { readonly width: number; readonly height: number; readonly mime: StoryColorSource["mime"] } {
  if (!bytes.length || bytes.byteLength > STORY_COLOR_LIMITS.maxSourceBytes) throw new RangeError(t("채색 원본은 12MiB 이하의 비어 있지 않은 이미지여야 해요.", "A coloring source must be a nonempty image up to 12 MiB."));
  let dimensions: { width: number; height: number };
  if (mime === "image/png") {
    if (bytes.length < 24) throw new Error(t("PNG 머리 정보가 잘렸어요.", "The PNG header is truncated."));
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); dimensions = { width: view.getUint32(16), height: view.getUint32(20) };
    assertStoryColorSize(dimensions.width, dimensions.height); inspectStudioPngStructure(bytes, dimensions.width, dimensions.height);
  } else if (mime === "image/jpeg") dimensions = inspectStrictJpegDimensions(bytes);
  else if (mime === "image/webp") dimensions = inspectStrictStaticWebpDimensions(bytes);
  else throw new Error(t("정적인 PNG·JPEG·WebP 원본만 지원해요.", "Only static PNG, JPEG and WebP sources are supported."));
  assertStoryColorSize(dimensions.width, dimensions.height); return { ...dimensions, mime };
}
export function storyColorHash(bytes: Uint8Array): string { return sha256HexPortable(bytes); }
export async function decodeStoryColorBitmap(source: Pick<StoryColorSource, "blob" | "sha256" | "width" | "height" | "mime">, signal?: AbortSignal): Promise<ImageBitmap> {
  assertStoryColorActive(signal); assertStoryColorSize(source.width, source.height);
  const bytes = new Uint8Array(await source.blob.arrayBuffer()); const dimensions = inspectStoryColorBytes(bytes, source.mime);
  if (dimensions.width !== source.width || dimensions.height !== source.height || storyColorHash(bytes) !== source.sha256) throw new Error(t("원본 이미지의 해시나 크기가 달라요.", "The source image hash or dimensions changed."));
  return decodeVerifiedStoryColorBitmap(source.blob, source.width, source.height, signal);
}
/** 큰 완료 레이어에도 같은 해독·취소 경계를 쓰되, 원본 입력의 12MiB 한도와 구분한다. */
export async function decodeStoryColorLayer(blob: Blob, width: number, height: number, signal?: AbortSignal): Promise<ImageBitmap> {
  assertStoryColorActive(signal); assertStoryColorSize(width, height);
  if (blob.type !== "image/png" || !blob.size || blob.size > STORY_COLOR_LIMITS.maxResultBytes) throw new Error(t("완료 레이어 PNG의 형식·길이를 확인해 주세요.", "Check the completed PNG layer format and length."));
  inspectStudioPngStructure(new Uint8Array(await blob.arrayBuffer()), width, height);
  return decodeVerifiedStoryColorBitmap(blob, width, height, signal);
}
export async function decodeVerifiedStoryColorBitmap(blob: Blob, width: number, height: number, signal?: AbortSignal, imageOrientation: ImageOrientation = "none", premultiplyAlpha: PremultiplyAlpha = "none"): Promise<ImageBitmap> {
  assertStoryColorActive(signal);
  if (typeof createImageBitmap !== "function") throw new Error(t("이 브라우저는 안전한 이미지 해독을 지원하지 않아요.", "This browser does not support the required image decoder."));
  const bitmap = await new Promise<ImageBitmap>((resolve, reject) => {
    let settled = false;
    const clean = () => { clearTimeout(timer); signal?.removeEventListener("abort", abort); };
    const fail = (cause: unknown) => { if (settled) return; settled = true; clean(); reject(cause); };
    const abort = () => fail(new DOMException(t("이미지 해독을 중단했어요.", "Image decoding was stopped."), "AbortError"));
    const timer = setTimeout(() => fail(new Error(t("이미지를 15초 안에 해독하지 못했어요.", "The image did not decode within 15 seconds."))), 15_000);
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) { abort(); return; }
    void createImageBitmap(blob, { imageOrientation, colorSpaceConversion: "default", premultiplyAlpha }).then(value => { if (settled) value.close(); else { settled = true; clean(); resolve(value); } }, fail);
  });
  try { assertStoryColorActive(signal); if (bitmap.width !== width || bitmap.height !== height) throw new Error(t("실제 해독 크기가 원본 정보와 달라요. EXIF 회전이 있는 파일은 정방향 사본을 준비해 주세요.", "Decoded dimensions differ from the source. Prepare an upright copy for files with EXIF rotation.")); return bitmap; }
  catch (cause) { bitmap.close(); throw cause; }
}
export async function readStoryColorSource(blob: Blob, name: string, signal?: AbortSignal, provenance?: StudioMediaProvenance, origin?: StoryColorSourceOrigin): Promise<StoryColorSource> {
  assertStoryColorActive(signal);
  if (blob.size > STORY_COLOR_LIMITS.maxSourceBytes) throw new RangeError(t("채색 원본 파일은 12MiB까지 지원해요.", "Coloring source files are limited to 12 MiB."));
  const bytes = new Uint8Array(await blob.arrayBuffer()); const dimensions = inspectStoryColorBytes(bytes, blob.type);
  const sha256 = storyColorHash(bytes);
  const result: StoryColorSource = { id: crypto.randomUUID(), name: name.normalize("NFKC").slice(0, 150) || "source", blob, ...dimensions, sha256, provenance: withStudioMediaSourceHash(provenance, sha256), origin };
  validateStoryColorSourceOrigin(result);
  const bitmap = await decodeStoryColorBitmap(result, signal); bitmap.close(); return result;
}
export function storyColorBlobFromDataUrl(value: string): Blob {
  if (!isStoryRasterDataUrl(value)) throw new Error(t("원고에 저장된 PNG·JPEG·WebP 원본을 확인해 주세요.", "Check the original PNG, JPEG or WebP saved in the story."));
  const at = value.indexOf(","); const mime = value.slice(5, value.indexOf(";")); const binary = atob(value.slice(at + 1));
  return new Blob([Uint8Array.from(binary, character => character.charCodeAt(0)).buffer], { type: mime });
}
export async function storyColorBlobBase64(blob: Blob, signal?: AbortSignal): Promise<string> {
  assertStoryColorActive(signal); const bytes = new Uint8Array(await blob.arrayBuffer()); const parts: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += 32_768) parts.push(String.fromCharCode(...bytes.subarray(offset, offset + 32_768)));
  assertStoryColorActive(signal); return btoa(parts.join(""));
}
