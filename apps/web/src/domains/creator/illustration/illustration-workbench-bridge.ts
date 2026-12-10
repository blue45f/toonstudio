import { LAYERED_PSD_LIMITS } from "@toonstudio/studio-format-gateway/layered-psd-roundtrip";

import {
  MAX_WORKBENCH_LAYER_PIXELS,
  MAX_WORKBENCH_NODES,
  validateWorkbenchDimensions,
  validateWorkbenchLayers,
  type RegionRectBounds,
  type WorkbenchDocumentState,
  type WorkbenchLayer,
  type WorkbenchLayerFolder,
  type WorkbenchRasterLayer,
} from "../generative/layered-stage-canvas-engine";
import { assertWorkbenchLayeredExportFits } from "../generative/layered-stage-export-budget";
import { inspectLayeredImageBytes } from "../generative/layered-stage-image-assets";
import { renderWorkbenchCompositeRgba } from "../generative/layered-stage-storage-and-psd";

export interface IllustrationRenderedLayer {
  readonly name: string;
  readonly dataUrl: string;
  readonly width: number;
  readonly height: number;
  readonly blendMode: "normal" | "multiply" | "screen";
}

export interface IllustrationRenderedResult {
  /** 원고와 동일한 위→아래 순서다. */
  readonly layers: readonly IllustrationRenderedLayer[];
  readonly model: string;
  readonly note?: string;
  readonly previewDataUrl?: string;
  /** 분해한 레이어는 같은 원본 좌표를 샘플링해 합성 픽셀을 보존한다. 생략하면 기본 보간을 쓴다. */
  readonly resampling?: "nearest";
}

export interface IllustrationCapturedSource {
  readonly dataUrl: string;
  readonly width: number;
  readonly height: number;
}

/** 원본 PNG와 여러 결과 레이어 모두 한 장 및 전체 합계 72MiB를 넘지 않는다. */
export const MAX_ILLUSTRATION_RESULT_BYTES = 72 * 1024 * 1024;
const MAX_BASE64_CHARS = Math.ceil(MAX_ILLUSTRATION_RESULT_BYTES / 3) * 4;
const DATA_URL_PREFIX = /^data:(image\/(?:png|jpeg|webp));base64,/u;

export type IllustrationResultContentType = "image/png" | "image/jpeg" | "image/webp";

interface PreparedImage extends IllustrationRenderedLayer {
  readonly contentType: IllustrationResultContentType;
  readonly prefixLength: number;
  readonly encodedBytes: number;
}

function assertActive(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException("이미지 적용을 취소했어요.", "AbortError");
}

function assertDocumentAndRegion(doc: WorkbenchDocumentState, region: RegionRectBounds): void {
  validateWorkbenchDimensions(doc.canvasWidth, doc.canvasHeight);
  validateWorkbenchLayers(doc.layers);
  validateWorkbenchDimensions(region.width, region.height);
  if (region.kind !== "rect" || !Number.isSafeInteger(region.x) || !Number.isSafeInteger(region.y)
    || region.x < 0 || region.y < 0 || region.x + region.width > doc.canvasWidth
    || region.y + region.height > doc.canvasHeight) {
    throw new Error("선택 영역이 원고의 정수 픽셀 범위를 벗어났어요.");
  }
}

function layerName(value: string, fallback: string): string {
  if (typeof value !== "string") throw new Error("결과 레이어 이름이 올바르지 않아요.");
  const name = value.trim() || fallback;
  if (name.includes("\0") || name.length > LAYERED_PSD_LIMITS.maxNameCodeUnits) {
    throw new Error("결과 레이어 이름이 너무 길거나 올바르지 않아요.");
  }
  return name;
}

/** 큰 압축 바이트를 만들기 전에 형식과 실제 base64 바이트 수를 검사한다. */
function inspectDataUrl(dataUrl: string): Pick<PreparedImage, "contentType" | "prefixLength" | "encodedBytes"> {
  if (typeof dataUrl !== "string" || dataUrl.length > MAX_BASE64_CHARS + 32) {
    throw new Error("결과 이미지는 한 장과 전체 합계 모두 72MiB 이하만 사용할 수 있어요.");
  }
  const prefix = DATA_URL_PREFIX.exec(dataUrl);
  if (!prefix?.[1]) throw new Error("PNG·JPEG·WebP의 base64 이미지 데이터만 원고에 적용할 수 있어요.");
  const contentType = prefix[1];
  if (contentType !== "image/png" && contentType !== "image/jpeg" && contentType !== "image/webp") {
    throw new Error("지원하지 않는 결과 이미지 형식이에요.");
  }
  const encoded = dataUrl.slice(prefix[0].length);
  if (!encoded || encoded.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/u.test(encoded)) {
    throw new Error("이미지 데이터의 base64 인코딩이 올바르지 않아요.");
  }
  const padding = encoded.endsWith("==") ? 2 : encoded.endsWith("=") ? 1 : 0;
  const encodedBytes = encoded.length / 4 * 3 - padding;
  if (encodedBytes > MAX_ILLUSTRATION_RESULT_BYTES) {
    throw new Error("결과 이미지는 한 장과 전체 합계 모두 72MiB 이하만 사용할 수 있어요.");
  }
  return { contentType, prefixLength: prefix[0].length, encodedBytes };
}

/** 미리보기·다운로드도 적용과 같은 형식·압축 바이트·픽셀 검증을 재사용한다. */
export function inspectIllustrationResultImage(dataUrl: string): {
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly contentType: IllustrationResultContentType;
  readonly width: number;
  readonly height: number;
} {
  const metadata = inspectDataUrl(dataUrl);
  let binary: string;
  try { binary = atob(dataUrl.slice(metadata.prefixLength)); }
  catch { throw new Error("결과 이미지의 압축 데이터를 읽지 못했어요."); }
  if (binary.length !== metadata.encodedBytes) throw new Error("이미지 데이터의 실제 길이가 올바르지 않아요.");
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  const dimensions = inspectLayeredImageBytes(bytes, metadata.contentType);
  return { bytes, contentType: metadata.contentType, ...dimensions };
}

function createSurface(width: number, height: number): {
  readonly canvas: HTMLCanvasElement;
  readonly context: CanvasRenderingContext2D;
} {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) {
    canvas.width = 0;
    canvas.height = 0;
    throw new Error("결과 이미지를 준비할 캔버스를 만들지 못했어요.");
  }
  return { canvas, context };
}

/** 표시 중인 원고의 선택 영역을 투명도가 남아 있는 PNG로 캡처한다. */
export function captureIllustrationSource(
  doc: WorkbenchDocumentState,
  region: RegionRectBounds,
): IllustrationCapturedSource {
  assertDocumentAndRegion(doc, region);
  const composite = renderWorkbenchCompositeRgba(doc);
  const pixels = new Uint8ClampedArray(region.width * region.height * 4);
  const rowBytes = region.width * 4;
  for (let row = 0; row < region.height; row += 1) {
    const start = ((region.y + row) * doc.canvasWidth + region.x) * 4;
    pixels.set(composite.subarray(start, start + rowBytes), row * rowBytes);
  }
  const surface = createSurface(region.width, region.height);
  try {
    surface.context.putImageData(new ImageData(pixels, region.width, region.height), 0, 0);
    const dataUrl = surface.canvas.toDataURL("image/png");
    if (!dataUrl.startsWith("data:image/png;base64,")) throw new Error("원고를 PNG로 변환하지 못했어요.");
    inspectDataUrl(dataUrl);
    return { dataUrl, width: region.width, height: region.height };
  } finally {
    surface.canvas.width = 0;
    surface.canvas.height = 0;
  }
}

function prepareMetadata(
  doc: WorkbenchDocumentState,
  result: IllustrationRenderedResult,
  region: RegionRectBounds,
  folderName: string,
): readonly PreparedImage[] {
  if (!Array.isArray(result.layers) || result.layers.length < 1
    || doc.layers.length + result.layers.length + 1 > MAX_WORKBENCH_NODES) {
    throw new Error("추가할 결과가 없거나 원고의 레이어·폴더 512개 한도를 넘었어요.");
  }
  const existingPixels = doc.layers.reduce((sum, layer) =>
    sum + (layer.kind === "raster" ? layer.width * layer.height : 0), 0);
  if (existingPixels + result.layers.length * region.width * region.height > MAX_WORKBENCH_LAYER_PIXELS) {
    throw new Error("결과를 추가하면 원고 전체 레이어의 픽셀 한도를 넘어요.");
  }
  let totalBytes = 0;
  const images = result.layers.map((layer, index): PreparedImage => {
    validateWorkbenchDimensions(layer.width, layer.height);
    if (!["normal", "multiply", "screen"].includes(layer.blendMode)) {
      throw new Error("지원하지 않는 결과 레이어 혼합 모드예요.");
    }
    const metadata = inspectDataUrl(layer.dataUrl);
    totalBytes += metadata.encodedBytes;
    if (totalBytes > MAX_ILLUSTRATION_RESULT_BYTES) {
      throw new Error("결과 이미지의 전체 합계가 72MiB 한도를 넘었어요.");
    }
    return { name: layerName(layer.name, "결과 레이어 " + (index + 1)), dataUrl: layer.dataUrl,
      width: layer.width, height: layer.height, blendMode: layer.blendMode, ...metadata };
  });
  // 실제 픽셀을 할당하기 전에 폴더 구획과 합성 이미지까지 포함한 저장 크기를 검사한다.
  assertWorkbenchLayeredExportFits(doc, [{ kind: "folder", name: folderName, children: images.map((image) => ({
    kind: "raster", name: image.name, width: region.width, height: region.height,
  })) }]);
  return images;
}

function imageBlob(input: PreparedImage): Blob {
  const image = inspectIllustrationResultImage(input.dataUrl);
  if (image.width !== input.width || image.height !== input.height) {
    throw new Error("결과 이미지의 헤더 크기가 응답과 달라 적용하지 않았어요.");
  }
  return new Blob([image.bytes], { type: image.contentType });
}

async function decodeLayer(
  input: PreparedImage,
  folder: WorkbenchLayerFolder,
  region: RegionRectBounds,
  resampling: IllustrationRenderedResult["resampling"],
  signal?: AbortSignal,
): Promise<WorkbenchRasterLayer> {
  assertActive(signal);
  const bitmap = await createImageBitmap(imageBlob(input));
  let surface: ReturnType<typeof createSurface> | undefined;
  try {
    assertActive(signal);
    if (bitmap.width !== input.width || bitmap.height !== input.height) {
      throw new Error("결과 이미지의 실제 디코딩 크기가 응답과 달라 적용하지 않았어요.");
    }
    surface = createSurface(region.width, region.height);
    const scale = Math.min(region.width / bitmap.width, region.height / bitmap.height);
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    surface.context.imageSmoothingEnabled = resampling !== "nearest";
    surface.context.imageSmoothingQuality = "high";
    surface.context.drawImage(bitmap, Math.floor((region.width - width) / 2),
      Math.floor((region.height - height) / 2), width, height);
    const rgba = new Uint8Array(surface.context.getImageData(0, 0, region.width, region.height).data);
    assertActive(signal);
    return {
      kind: "raster", id: "illustration-layer-" + crypto.randomUUID(), parentId: folder.id,
      name: input.name, stage: folder.stage, visible: true, opacity: 1, blendMode: input.blendMode,
      x: region.x, y: region.y, width: region.width, height: region.height, rgba,
      characterId: null, commercialRights: null,
    };
  } finally {
    bitmap.close();
    if (surface) { surface.canvas.width = 0; surface.canvas.height = 0; }
  }
}

/** 원고를 바꾸지 않고 완성된 새 폴더와 래스터만 반환한다. 문서 리비전 검사는 호출자가 담당한다. */
export async function prepareIllustrationLayers(
  doc: WorkbenchDocumentState,
  result: IllustrationRenderedResult,
  region: RegionRectBounds,
  label: string,
  signal?: AbortSignal,
): Promise<readonly WorkbenchLayer[]> {
  assertActive(signal);
  const selection: RegionRectBounds = { ...region };
  const resampling = result.resampling;
  assertDocumentAndRegion(doc, selection);
  const name = layerName(label, "작화 결과");
  const inputs = prepareMetadata(doc, result, selection, name);
  const folder: WorkbenchLayerFolder = {
    kind: "folder", id: "illustration-folder-" + crypto.randomUUID(), parentId: null,
    name, stage: doc.activeStage, visible: true, opacity: 1, blendMode: "pass-through",
  };
  const layers: WorkbenchLayer[] = [folder];
  for (const input of inputs) layers.push(await decodeLayer(input, folder, selection, resampling, signal));
  assertActive(signal);
  validateWorkbenchLayers([...layers, ...doc.layers]);
  return layers;
}
