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
  if (!Number.isSafeInteger(width) || width < 128 || width > 2048) {
    throw new RangeError("출력 너비는 128~2048 사이의 정수여야 해요.");
  }
  return width;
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
export function squareStoryRaster(source: StoryRaster): StoryRaster {
  const size = Math.max(source.width, source.height);
  const target = createStoryRaster(size, size);
  placeStoryRaster(target, source, Math.floor((size - source.width) / 2), Math.floor((size - source.height) / 2));
  return target;
}

export async function encodeStoryRaster(
  raster: StoryRaster,
  kind: "png" | "jpg",
  signal?: AbortSignal,
): Promise<Uint8Array> {
  assertStoryExportActive(signal);
  assertStoryRaster(raster);
  // 사용자 내보내기 의도가 생긴 뒤에만 이미지 코덱을 로드한다.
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
