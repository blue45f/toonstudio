/** 콘티 출력에만 쓰는 크기·메모리 경계와 실제 래스터 인코더. */
export const STORY_EXPORT_LIMITS = Object.freeze({
  maxCuts: 200,
  maxDimension: 16_384,
  maxPixels: 16_777_216,
  maxLayerPixels: 33_554_432,
  maxBytes: 128 * 1024 * 1024,
  maxSourceBytes: 12 * 1024 * 1024,
  defaultWidth: 640,
});

export interface StoryRaster {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}

export interface StoryRasterLayer extends StoryRaster {
  readonly name: string;
  readonly role: "image" | "effects" | "lettering";
}

export interface StoryRenderedCut extends StoryRaster {
  readonly cutId: string;
  readonly preview: boolean;
  readonly layers: readonly StoryRasterLayer[];
}

export function assertStoryExportActive(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException("내보내기를 취소했어요.", "AbortError");
}

export async function yieldStoryExport(signal?: AbortSignal): Promise<void> {
  assertStoryExportActive(signal);
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  assertStoryExportActive(signal);
}

export function assertStoryRasterSize(width: number, height: number): void {
  if (
    !Number.isSafeInteger(width) || !Number.isSafeInteger(height) ||
    width < 1 || height < 1 ||
    width > STORY_EXPORT_LIMITS.maxDimension || height > STORY_EXPORT_LIMITS.maxDimension ||
    width * height > STORY_EXPORT_LIMITS.maxPixels
  ) {
    throw new RangeError("출력 이미지가 안전 크기를 넘어요. 너비를 줄이거나 개별 컷 ZIP을 선택해 주세요.");
  }
}

export function assertStoryRaster(raster: StoryRaster): void {
  assertStoryRasterSize(raster.width, raster.height);
  if (raster.data.length !== raster.width * raster.height * 4) {
    throw new TypeError("래스터 픽셀 길이가 이미지 크기와 일치하지 않아요.");
  }
}

export function assertStoryExportBytes(bytes: number): void {
  if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > STORY_EXPORT_LIMITS.maxBytes) {
    throw new RangeError("출력 용량이 128 MiB를 넘어요. 컷을 나누거나 출력 너비를 줄여 주세요.");
  }
}

export function resolveStoryExportWidth(width: number = STORY_EXPORT_LIMITS.defaultWidth): number {
  if (!Number.isSafeInteger(width) || width < 128 || width > 4096) {
    throw new RangeError("출력 너비는 128~4096 사이의 정수여야 해요.");
  }
  return width;
}

/** 현재 살아 있는 RGBA·원본 해독·인코더 작업 버퍼를 출력 용량과 별도로 제한한다. */
export function assertStoryWorkingBytes(bytes: number): void {
  if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > STORY_EXPORT_LIMITS.maxBytes) {
    throw new RangeError("이미지 작업 메모리가 128 MiB를 넘어요. 너비를 줄이거나 개별 컷 ZIP을 선택해 주세요.");
  }
}

export function storyCutRenderBytes(width: number, height: number, includeLayers = false, sourcePixels = 0, reservedBytes = 0): number {
  assertStoryRasterSize(width, height);
  if (!Number.isSafeInteger(sourcePixels) || sourcePixels < 0 || sourcePixels > STORY_EXPORT_LIMITS.maxPixels) throw new RangeError("원본 이미지 해독 크기를 확인해 주세요.");
  assertStoryWorkingBytes(reservedBytes);
  // 평면 출력은 캔버스 1개+RGBA 읽기 1개만 쓴다. PSD는 캔버스 4개+RGBA 4개다.
  const bytes = width * height * 4 * (includeLayers ? 8 : 2) + sourcePixels * 4 + reservedBytes;
  assertStoryWorkingBytes(bytes); return bytes;
}

export function createStoryRaster(width: number, height: number): StoryRaster {
  assertStoryRasterSize(width, height);
  const data = new Uint8ClampedArray(width * height * 4);
  data.fill(255);
  return { width, height, data };
}

/** 불투명 합성본을 배치한다. 레이어 투명도 합성은 브라우저 렌더러가 담당한다. */
export function placeStoryRaster(target: StoryRaster, source: StoryRaster, left: number, top: number): void {
  assertStoryRaster(target);
  assertStoryRaster(source);
  if (
    !Number.isInteger(left) || !Number.isInteger(top) || left < 0 || top < 0 ||
    left + source.width > target.width || top + source.height > target.height
  ) throw new RangeError("컷의 출력 배치가 캔버스 범위를 벗어났어요.");
  for (let y = 0; y < source.height; y += 1) {
    const offset = y * source.width * 4;
    target.data.set(source.data.subarray(offset, offset + source.width * 4), ((top + y) * target.width + left) * 4);
  }
}

/** 정사각 출력은 전체 컷을 담고 남은 공간을 흰 여백으로 채운다. */
export function squareStoryRaster(source: StoryRaster, reservedBytes = 0): StoryRaster {
  const size = Math.max(source.width, source.height);
  assertStoryWorkingBytes(reservedBytes);
  assertStoryWorkingBytes(reservedBytes + source.data.byteLength + size * size * 4);
  const target = createStoryRaster(size, size);
  placeStoryRaster(target, source, Math.floor((size - source.width) / 2), Math.floor((size - source.height) / 2));
  return target;
}

/** 큰 평면 출력은 브라우저 인코더를 써 JS PNG/JPEG 인코더의 전체 프레임 복사를 피한다. */
async function encodeLargeStoryRaster(raster: StoryRaster, kind: "png" | "jpg", signal: AbortSignal | undefined, reservedBytes: number): Promise<Uint8Array> {
  if (typeof document === "undefined") throw new Error("큰 이미지 출력은 브라우저에서 실행해 주세요.");
  const canvas = document.createElement("canvas");
  try {
    canvas.width = raster.width; canvas.height = raster.height;
    const context = canvas.getContext("2d"); if (!context) throw new Error("브라우저가 출력 이미지를 만들지 못했어요.");
    if (!(raster.data.buffer instanceof ArrayBuffer)) throw new TypeError("출력 픽셀은 독립 ArrayBuffer여야 해요.");
    const pixels = new Uint8ClampedArray(raster.data.buffer, raster.data.byteOffset, raster.data.length);
    context.putImageData(new ImageData(pixels, raster.width, raster.height), 0, 0);
    const mime = kind === "jpg" ? "image/jpeg" : "image/png";
    const blob = await new Promise<Blob>((resolve, reject) => {
      let settled = false;
      const finish = (value: Blob | null, error?: Error) => {
        if (settled) return; settled = true; clearTimeout(timer); signal?.removeEventListener("abort", abort);
        if (error) reject(error); else if (!value || value.type !== mime) reject(new Error("요청한 형식으로 이미지를 인코딩하지 못했어요.")); else resolve(value);
      };
      const abort = () => finish(null, new DOMException("Aborted", "AbortError"));
      const timer = setTimeout(() => finish(null, new Error("이미지 인코딩 시간이 초과됐어요.")), 30_000);
      signal?.addEventListener("abort", abort, { once: true });
      if (signal?.aborted) { abort(); return; }
      try { canvas.toBlob((value) => finish(value), mime, 0.92); } catch (cause) { finish(null, cause instanceof Error ? cause : new Error("이미지를 인코딩하지 못했어요.")); }
    });
    assertStoryExportActive(signal);
    if (typeof context.isContextLost === "function" && context.isContextLost()) throw new Error("이미지 캔버스 메모리를 사용할 수 없어요. 너비를 줄여 다시 출력해 주세요.");
    canvas.width = 0; canvas.height = 0;
    assertStoryExportBytes(blob.size); assertStoryWorkingBytes(reservedBytes + raster.data.byteLength + blob.size * 2);
    const bytes = new Uint8Array(await blob.arrayBuffer()); await yieldStoryExport(signal); return bytes;
  } finally { canvas.width = 0; canvas.height = 0; }
}

export async function encodeStoryRaster(
  raster: StoryRaster,
  kind: "png" | "jpg",
  signal?: AbortSignal,
  reservedBytes = 0,
): Promise<Uint8Array> {
  assertStoryExportActive(signal); assertStoryRaster(raster); assertStoryWorkingBytes(reservedBytes);
  const large = raster.width * raster.height > 4_194_304;
  // 작은 JS 인코더는 입력·필터·성장 버퍼·압축 결과, 큰 native 인코더는 입력·Canvas·출력 여유를 예약한다.
  assertStoryWorkingBytes(reservedBytes + raster.data.byteLength * (large ? 3 : 7) + 2 * 1024 * 1024);
  if (large) return encodeLargeStoryRaster(raster, kind, signal, reservedBytes);
  const { Image, encodePng, encodeJpeg } = await import("image-js");
  assertStoryExportActive(signal);
  const image = new Image(raster.width, raster.height, { data: raster.data, colorModel: "RGBA" });
  const bytes = kind === "png" ? encodePng(image) : encodeJpeg(image, { quality: 92 });
  assertStoryExportBytes(bytes.byteLength);
  await yieldStoryExport(signal);
  return bytes;
}

export function storyExportFilename(title: string): string {
  return title.normalize("NFKC").replace(/[^\p{L}\p{N} _.-]/gu, "-").trim().slice(0, 80) || "storyboard";
}

export function storyBytesBlob(bytes: Uint8Array, mimeType: string): Blob {
  return new Blob([Uint8Array.from(bytes).buffer], { type: mimeType });
}

export function downloadStoryExportBytes(bytes: Uint8Array, mimeType: string, filename: string, signal?: AbortSignal): void {
  assertStoryExportActive(signal);
  const url = URL.createObjectURL(storyBytesBlob(bytes, mimeType));
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.rel = "noopener";
    document.body.append(link);
    try {
      assertStoryExportActive(signal);
      link.click();
    } finally {
      link.remove();
    }
  } finally {
    // 일부 브라우저는 클릭 다음 작업에서 Blob을 읽는다.
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
}
