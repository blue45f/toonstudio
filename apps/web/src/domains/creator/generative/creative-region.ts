import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { dataUrlToBlob } from "../ai/studio-ai-reference-images";
import { parseStudioUploadImageDimensions } from "../studio-upload-image-safety";
import { assertCreativeImageSize } from "./creative-tools/creative-input";
import { canSelectCreativeRegion } from "./creative-region-limits";
import { decodeCreativeLayerPng } from "./creative-tools/creative-layer-png";
import { creativeBytesDataUrl } from "./creative-workspace/creative-workspace-model";

const t = (ko: string, en: string) => translateBilingualPair("studio.creativeRegion", ko, en);
const PNG = "data:image/png;base64,";
type Size = { readonly width: number; readonly height: number };
export interface CreativeRegion extends Size {
  readonly original: Uint8Array;
  readonly selected: Uint8Array;
  readonly bounds: { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number };
}

/** JPEG·WebP의 색과 방향은 원본 미리보기와 같은 브라우저 디코더를 따른다. */
async function renderPixels(blob: Blob, size: Size, signal: AbortSignal): Promise<Uint8Array> {
  signal.throwIfAborted();
  const url = URL.createObjectURL(blob);
  const image = new Image();
  const canvas = document.createElement("canvas");
  const abort = () => image.removeAttribute("src");
  signal.addEventListener("abort", abort, { once: true });
  try {
    image.src = url;
    await image.decode();
    signal.throwIfAborted();
    assertCreativeImageSize(image.naturalWidth, image.naturalHeight);
    canvas.width = size.width; canvas.height = size.height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error(t("이미지 픽셀을 열 수 없어요.", "Could not read image pixels."));
    context.drawImage(image, 0, 0, size.width, size.height);
    const pixels = context.getImageData(0, 0, size.width, size.height);
    if (context.isContextLost?.()) throw new Error(t("이미지 작업 메모리가 부족해요.", "Not enough memory to process the image."));
    return new Uint8Array(pixels.data.buffer);
  } finally {
    signal.removeEventListener("abort", abort);
    image.removeAttribute("src"); URL.revokeObjectURL(url);
    canvas.width = 0; canvas.height = 0;
  }
}

/** 원본·마스크가 유효한지 생성 요청 전에 검사한다. 마스크의 흰 픽셀만 바꾼다. */
export async function prepareCreativeRegion(
  sourceDataUrl: string, maskDataUrl: string, size: Size, signal: AbortSignal,
): Promise<CreativeRegion> {
  signal.throwIfAborted();
  const { width, height } = size;
  assertCreativeImageSize(width, height);
  if (!canSelectCreativeRegion({ width, height, dataUrl: sourceDataUrl })) {
    throw new Error(t("영역 편집 원본은 8MiB 이하, 288만 픽셀 이내여야 해요.", "For area editing, use a source up to 8 MiB and 2.88 megapixels."));
  }
  if (!maskDataUrl.startsWith(PNG) || !canSelectCreativeRegion({ width, height, dataUrl: maskDataUrl })) {
    throw new Error(t("수정할 영역을 먼저 선택해 주세요.", "First select an area to edit."));
  }
  const mask = await decodeCreativeLayerPng(dataUrlToBlob(maskDataUrl), size, signal);
  const selected = new Uint8Array(width * height);
  let left = width; let top = height; let right = -1; let bottom = -1;
  for (let i = 0; i < selected.length; i += 1) {
    const offset = i * 4; const tone = mask[offset];
    if ((tone !== 0 && tone !== 255) || tone !== mask[offset + 1] || tone !== mask[offset + 2] || mask[offset + 3] !== 255) {
      throw new Error(t("불투명한 흑백 마스크로 영역을 다시 선택해 주세요.", "Reselect the area using an opaque black and white mask."));
    }
    if (!tone) continue;
    selected[i] = 1;
    const x = i % width; const y = Math.floor(i / width);
    left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
  }
  if (right < 0) throw new Error(t("선택한 영역이 비어 있어요.", "The selection is empty."));
  const source = dataUrlToBlob(sourceDataUrl);
  const header = parseStudioUploadImageDimensions(await source.arrayBuffer());
  signal.throwIfAborted();
  if (source.type !== "image/" + header.format
    || !((header.width === width && header.height === height) || (header.height === width && header.width === height))) {
    throw new Error(t("원본과 선택 영역의 크기 또는 형식이 달라요.", "The source size or format does not match the selection."));
  }
  const original = source.type === "image/png"
    ? await decodeCreativeLayerPng(source, size, signal)
    : await renderPixels(source, size, signal);
  signal.throwIfAborted();
  return { width, height, original, selected, bounds: { left, top, right, bottom } };
}

export function creativeRegionDirection(region: CreativeRegion): string {
  const { left, top, right, bottom } = region.bounds;
  return "Preserve the source frame and subject alignment. Focus the edit within the pixel bounds "
    + "(" + left + ", " + top + ") to (" + right + ", " + bottom + ") inclusive, measured from the top left "
    + "of the " + region.width + " by " + region.height + " image. Only the selected pixels will be used.";
}

async function encode(region: CreativeRegion, rgba: Uint8Array, signal: AbortSignal): Promise<string> {
  signal.throwIfAborted();
  const { Image, encodePng } = await import("image-js");
  signal.throwIfAborted();
  const png = encodePng(new Image(region.width, region.height, { colorModel: "RGBA", data: rgba }));
  if (png.length > 12 * 1024 * 1024) throw new Error(t("합성한 PNG가 12MiB를 넘었어요.", "The composite PNG exceeds 12 MiB."));
  return creativeBytesDataUrl(png, "image/png");
}

/** 선택에서 제외된 픽셀의 RGB까지 비워 투명 영역에 원본 내용이 숨지 않게 한다. */
export async function exportCreativeRegion(
  region: CreativeRegion, part: "selection" | "remainder", signal: AbortSignal,
): Promise<string> {
  signal.throwIfAborted();
  const rgba = region.original.slice();
  const keep = part === "selection" ? 1 : 0;
  for (let i = 0; i < region.selected.length; i += 1) {
    if (region.selected[i] !== keep) rgba.fill(0, i * 4, i * 4 + 4);
  }
  return encode(region, rgba, signal);
}

/** 크기·서명·실제 디코드 검증을 마친 편집 응답을 원본 좌표에 맞춘다. */
export async function compositeCreativeRegion(
  region: CreativeRegion, result: Size & { readonly dataUrl: string }, signal: AbortSignal,
): Promise<string> {
  signal.throwIfAborted();
  const blob = dataUrlToBlob(result.dataUrl);
  const exact = region.width === result.width && region.height === result.height;
  const edited = exact && blob.type === "image/png"
    ? await decodeCreativeLayerPng(blob, region, signal)
    : await renderPixels(blob, region, signal);
  signal.throwIfAborted();
  for (let i = 0; i < region.selected.length; i += 1) {
    if (region.selected[i]) continue;
    const offset = i * 4;
    for (let channel = 0; channel < 4; channel += 1) edited[offset + channel] = region.original[offset + channel];
  }
  return encode(region, edited, signal);
}
