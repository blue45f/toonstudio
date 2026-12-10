import { inspectStudioPngStructure } from "@toonstudio/contracts/studio-png-structure";

import {
  assertIllustrationDimensions,
  ILLUSTRATION_MAX_OUTPUT_PIXELS,
  throwIfIllustrationAborted,
  type IllustrationRaster,
} from "./illustration-raster";

/** 16MP RGBA PNG의 행·압축·청크 오버헤드를 포함한다. 원고 bridge와 같은 결과 예산이다. */
export const ILLUSTRATION_MAX_RESULT_BYTES = 72 * 1024 * 1024;
const PREFIX = "data:image/png;base64,";

export function illustrationPngByteLength(dataUrl: string): number {
  const maximum = Math.ceil(ILLUSTRATION_MAX_RESULT_BYTES / 3) * 4;
  if (typeof dataUrl !== "string" || dataUrl.length > maximum + PREFIX.length || !dataUrl.startsWith(PREFIX)) {
    throw new RangeError("로컬 처리 결과는 72MiB 이하의 PNG 데이터여야 해요.");
  }
  const body = dataUrl.slice(PREFIX.length);
  if (!body || body.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/u.test(body)) {
    throw new TypeError("결과 PNG 데이터의 인코딩이 올바르지 않아요.");
  }
  const padding = body.endsWith("==") ? 2 : body.endsWith("=") ? 1 : 0;
  const length = body.length / 4 * 3 - padding;
  if (length > ILLUSTRATION_MAX_RESULT_BYTES) throw new RangeError("결과 이미지가 72MiB 한도를 넘었어요.");
  return length;
}

/** 원본 입력의 4MP/16MiB 제한과 출력의 16MP/72MiB 제한을 혼동하지 않는다. */
export function inspectIllustrationOutputImage(dataUrl: string, width: number, height: number): Blob {
  assertIllustrationDimensions(width, height, ILLUSTRATION_MAX_OUTPUT_PIXELS);
  const byteLength = illustrationPngByteLength(dataUrl);
  const binary = atob(dataUrl.slice(PREFIX.length));
  if (binary.length !== byteLength) throw new TypeError("결과 이미지 길이가 올바르지 않아요.");
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  if (bytes.length < 24) throw new TypeError("결과 PNG 이미지가 잘렸어요.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(16) !== width || view.getUint32(20) !== height) {
    throw new RangeError("결과 이미지 헤더의 크기가 요청한 크기와 달라요.");
  }
  inspectStudioPngStructure(bytes, width, height);
  return new Blob([bytes], { type: "image/png" });
}

async function decodeResult(dataUrl: string, width: number, height: number, signal?: AbortSignal): Promise<ImageBitmap> {
  throwIfIllustrationAborted(signal);
  const bitmap = await createImageBitmap(inspectIllustrationOutputImage(dataUrl, width, height));
  try {
    throwIfIllustrationAborted(signal);
    if (bitmap.width !== width || bitmap.height !== height) throw new RangeError("디코딩한 결과 이미지의 실제 크기가 달라요.");
    return bitmap;
  } catch (error) {
    bitmap.close();
    throw error;
  }
}

export async function verifyIllustrationOutputImage(
  dataUrl: string,
  width: number,
  height: number,
  signal?: AbortSignal,
): Promise<void> {
  const bitmap = await decodeResult(dataUrl, width, height, signal);
  bitmap.close();
  throwIfIllustrationAborted(signal);
}

export async function readIllustrationOutputPixels(
  dataUrl: string,
  width: number,
  height: number,
  signal?: AbortSignal,
): Promise<IllustrationRaster> {
  const bitmap = await decodeResult(dataUrl, width, height, signal);
  let canvas: HTMLCanvasElement | undefined;
  try {
    canvas = document.createElement("canvas");
    canvas.width = width; canvas.height = height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("결과 이미지용 캔버스를 만들지 못했어요.");
    context.drawImage(bitmap, 0, 0);
    const data = context.getImageData(0, 0, width, height).data;
    throwIfIllustrationAborted(signal);
    return { width, height, data };
  } finally {
    bitmap.close();
    if (canvas) { canvas.width = 0; canvas.height = 0; }
  }
}
