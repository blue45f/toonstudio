import { inspectStrictJpegDimensions, inspectStrictStaticWebpDimensions } from "@toonstudio/contracts/strict-raster-image-inspector";
import { inspectStudioPngStructure } from "@toonstudio/contracts/studio-png-structure";

/** 여러 레이어와 미리보기를 동시에 보관하는 작업대의 메모리 예산이다. */
export const ILLUSTRATION_MAX_SOURCE_PIXELS = 4_194_304;
export const ILLUSTRATION_MAX_OUTPUT_PIXELS = 16_777_216;
export const ILLUSTRATION_MAX_ENCODED_BYTES = 16 * 1024 * 1024;
export interface IllustrationRaster {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}

export function throwIfIllustrationAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException("이미지 처리를 취소했어요.", "AbortError");
}

export function assertIllustrationDimensions(width: number, height: number, maxPixels = ILLUSTRATION_MAX_SOURCE_PIXELS): void {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1
    || width > 8192 || height > 8192 || width * height > maxPixels) {
    throw new RangeError("이미지 크기가 작업대의 안전 한도를 넘었어요. 원고를 줄이거나 영역을 나눠 주세요.");
  }
}

export function assertIllustrationRaster(raster: IllustrationRaster, maxPixels = ILLUSTRATION_MAX_SOURCE_PIXELS): void {
  assertIllustrationDimensions(raster.width, raster.height, maxPixels);
  if (!(raster.data instanceof Uint8ClampedArray) || raster.data.length !== raster.width * raster.height * 4) {
    throw new RangeError("이미지 픽셀 길이가 실제 크기와 맞지 않아요.");
  }
}

/** 외부 URL을 받지 않으므로 입력 이미지는 로컬 디코드 중 업로드되거나 다른 서버에서 읽히지 않는다. */
export function inspectIllustrationDataUrl(sourceDataUrl: string): {
  readonly bytes: Uint8Array;
  readonly contentType: "image/png" | "image/jpeg" | "image/webp";
  readonly width: number;
  readonly height: number;
} {
  const maxBase64 = Math.ceil(ILLUSTRATION_MAX_ENCODED_BYTES / 3) * 4;
  if (typeof sourceDataUrl !== "string" || sourceDataUrl.length > maxBase64 + 32) {
    throw new RangeError("이미지 파일은 16MiB 이하만 사용할 수 있어요.");
  }
  const prefix = /^data:(image\/(?:png|jpeg|webp));base64,/u.exec(sourceDataUrl);
  if (!prefix) throw new TypeError("PNG·JPEG·WebP 파일에서 읽은 이미지 데이터만 사용할 수 있어요.");
  const contentType = prefix[1];
  if (contentType !== "image/png" && contentType !== "image/jpeg" && contentType !== "image/webp") {
    throw new TypeError("지원하지 않는 이미지 형식이에요.");
  }
  const encoded = sourceDataUrl.slice(prefix[0].length);
  if (!encoded || encoded.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/u.test(encoded)) {
    throw new TypeError("이미지 데이터의 인코딩이 올바르지 않아요.");
  }
  let binary: string;
  try { binary = atob(encoded); }
  catch { throw new TypeError("이미지 데이터를 읽지 못했어요."); }
  if (binary.length > ILLUSTRATION_MAX_ENCODED_BYTES) throw new RangeError("이미지 파일이 16MiB를 넘어요.");
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  let size: { readonly width: number; readonly height: number };
  if (contentType === "image/png") {
    if (bytes.length < 24) throw new TypeError("PNG 이미지가 잘렸어요.");
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    size = { width: view.getUint32(16), height: view.getUint32(20) };
    assertIllustrationDimensions(size.width, size.height);
    inspectStudioPngStructure(bytes, size.width, size.height);
  } else size = contentType === "image/jpeg" ? inspectStrictJpegDimensions(bytes) : inspectStrictStaticWebpDimensions(bytes);
  assertIllustrationDimensions(size.width, size.height);
  return { bytes, contentType, ...size };
}

export async function decodeIllustrationImage(sourceDataUrl: string, signal?: AbortSignal): Promise<IllustrationRaster> {
  throwIfIllustrationAborted(signal);
  const input = inspectIllustrationDataUrl(sourceDataUrl);
  const bitmap = await createImageBitmap(new Blob([new Uint8Array(input.bytes)], { type: input.contentType }));
  try {
    throwIfIllustrationAborted(signal);
    if (bitmap.width !== input.width || bitmap.height !== input.height) throw new Error("이미지 헤더와 실제 크기가 달라 처리를 중단했어요.");
    const canvas = document.createElement("canvas");
    canvas.width = input.width;
    canvas.height = input.height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("이미지 처리용 캔버스를 만들지 못했어요.");
    context.drawImage(bitmap, 0, 0);
    const result = { width: input.width, height: input.height, data: context.getImageData(0, 0, input.width, input.height).data };
    throwIfIllustrationAborted(signal);
    return result;
  } finally { bitmap.close(); }
}

export function encodeIllustrationPng(raster: IllustrationRaster): string {
  assertIllustrationRaster(raster, ILLUSTRATION_MAX_OUTPUT_PIXELS);
  const canvas = document.createElement("canvas");
  canvas.width = raster.width;
  canvas.height = raster.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("결과 이미지용 캔버스를 만들지 못했어요.");
  context.putImageData(new ImageData(new Uint8ClampedArray(raster.data), raster.width, raster.height), 0, 0);
  const result = canvas.toDataURL("image/png");
  if (!result.startsWith("data:image/png;base64,")) throw new Error("PNG 이미지를 만들지 못했어요.");
  return result;
}
