import { inspectStudioUploadSourceImage } from "../studio-upload-image-safety";
import {
  assertStudioCanvasDecodedImageSize,
  loadPixelEditImage,
  studioCanvasDecodedPixelLimit,
} from "../canvas/studio-canvas-image-io";
import {
  DEFAULT_STUDIO_ADVANCED_COLOR_WORK_BUDGET,
  type StudioAdvancedColorRgbaImage,
} from "../filter/advanced-color-filter-kernels";
import { encodeStudioPixelEditResultPng } from "../studio-legacy-editor-runtime-helpers";

export class StudioColorMatchImageError extends Error {
  constructor(readonly code: "size" | "decode" | "canvas" | "encode") {
    super(`studio-color-match-${code}`);
    this.name = "StudioColorMatchImageError";
  }
}

function assertActive(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
}

function assertSize(width: number, height: number): void {
  try {
    assertStudioCanvasDecodedImageSize(
      width,
      height,
      Math.min(studioCanvasDecodedPixelLimit(), DEFAULT_STUDIO_ADVANCED_COLOR_WORK_BUDGET.maxPixels),
    );
  } catch {
    throw new StudioColorMatchImageError("size");
  }
}

async function readImage(
  src: string,
  signal: AbortSignal | undefined,
  referenceEdge: number | null,
): Promise<StudioAdvancedColorRgbaImage> {
  assertActive(signal);
  if (!src.trim()) throw new StudioColorMatchImageError("decode");
  let image: HTMLImageElement;
  try {
    image = await loadPixelEditImage(src, signal);
  } catch (error) {
    assertActive(signal);
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new StudioColorMatchImageError("decode");
  }
  let canvas: HTMLCanvasElement | null = null;
  try {
    assertActive(signal);
    const width = image.naturalWidth;
    const height = image.naturalHeight;
    assertSize(width, height);
    // 선택 원고는 축소하지 않는다. 참고 사진만 색상 통계용으로 작게 읽는다.
    const scale = referenceEdge === null ? 1 : Math.min(1, referenceEdge / Math.max(width, height));
    const outputWidth = Math.max(1, Math.round(width * scale));
    const outputHeight = Math.max(1, Math.round(height * scale));
    canvas = document.createElement("canvas");
    canvas.width = outputWidth;
    canvas.height = outputHeight;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new StudioColorMatchImageError("canvas");
    context.drawImage(image, 0, 0, outputWidth, outputHeight);
    const pixels = context.getImageData(0, 0, outputWidth, outputHeight);
    assertActive(signal);
    return { width: outputWidth, height: outputHeight, data: pixels.data };
  } catch (error) {
    assertActive(signal);
    if (error instanceof StudioColorMatchImageError) throw error;
    throw new StudioColorMatchImageError("decode");
  } finally {
    if (canvas) { canvas.width = 0; canvas.height = 0; }
    image.onload = null;
    image.onerror = null;
    image.removeAttribute("src");
  }
}

/** 호스트가 읽기를 허용한 원본만 넘긴다. 안정 URI나 비공개 원본으로 폴백하지 않는다. */
export function loadStudioColorMatchImage(
  readableSrc: string,
  signal?: AbortSignal,
): Promise<StudioAdvancedColorRgbaImage> {
  return readImage(readableSrc, signal, null);
}

export async function loadStudioColorMatchReference(
  file: File,
  signal?: AbortSignal,
): Promise<StudioAdvancedColorRgbaImage> {
  assertActive(signal);
  try {
    await inspectStudioUploadSourceImage(file,
      Math.min(studioCanvasDecodedPixelLimit(), DEFAULT_STUDIO_ADVANCED_COLOR_WORK_BUDGET.maxPixels));
  } catch {
    assertActive(signal);
    throw new StudioColorMatchImageError("decode");
  }
  assertActive(signal);
  const url = URL.createObjectURL(file);
  try {
    return await readImage(url, signal, 128);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function encodeStudioColorMatchImage(
  image: StudioAdvancedColorRgbaImage,
  signal?: AbortSignal,
): Promise<string> {
  assertActive(signal);
  assertSize(image.width, image.height);
  if (image.data.length !== image.width * image.height * 4) {
    throw new StudioColorMatchImageError("encode");
  }
  const canvas = document.createElement("canvas");
  let encoded = false;
  try {
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d");
    if (!context) throw new StudioColorMatchImageError("canvas");
    const pixels = context.createImageData(image.width, image.height);
    pixels.data.set(image.data);
    context.putImageData(pixels, 0, 0);
    const result = await encodeStudioPixelEditResultPng(canvas, signal);
    assertActive(signal);
    if (!result.startsWith("data:image/png;base64,")) throw new StudioColorMatchImageError("encode");
    encoded = true;
    return result;
  } finally {
    // 돌려준 PNG의 캔버스는 래스터 편집 표면 캐시가 이어서 그린다. 비우면 그림이 화면에서 사라진다.
    if (!encoded) {
      canvas.width = 0;
      canvas.height = 0;
    }
  }
}
