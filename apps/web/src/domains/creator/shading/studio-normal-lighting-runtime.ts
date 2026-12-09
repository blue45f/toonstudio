import { applyNormalLightingCelTone } from "./studio-normal-cel-tone";
import {
  NORMAL_LIGHTING_MAX_PIXELS, normalLightingNormalMap, normalLightingRecipe, normalLightingSource,
  splitNormalLightingResult, validateNormalLightingRaster,
} from "./studio-normal-lighting";

import type { StudioImageDataLike } from "../studio-filters";
import type { NormalLightingResult, NormalLightingSettings } from "./studio-normal-lighting";

export const NORMAL_LIGHTING_MAX_FILE_BYTES = 20 * 1024 * 1024;

export function assertNormalLightingActive(signal: AbortSignal): void {
  if (signal.aborted) throw new DOMException("취소했어요.", "AbortError");
}
function decodeImage(src: string, signal: AbortSignal): Promise<StudioImageDataLike> {
  return new Promise((resolve, reject) => {
    assertNormalLightingActive(signal);
    const image = new Image();
    image.crossOrigin = "anonymous";
    const clean = () => {
      image.onload = null; image.onerror = null; signal.removeEventListener("abort", abort);
    };
    const abort = () => {
      clean(); image.src = ""; reject(new DOMException("취소했어요.", "AbortError"));
    };
    signal.addEventListener("abort", abort, { once: true });
    image.onerror = () => { clean(); reject(new Error("image-load")); };
    image.onload = () => {
      clean();
      let canvas: HTMLCanvasElement | null = null;
      try {
        assertNormalLightingActive(signal);
        const { naturalWidth: width, naturalHeight: height } = image;
        if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1
          || width > 16_384 || height > 16_384 || width * height > NORMAL_LIGHTING_MAX_PIXELS) throw new Error("invalid-image");
        canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (!context) throw new Error("canvas");
        context.drawImage(image, 0, 0);
        const pixels = context.getImageData(0, 0, width, height);
        resolve({ width, height, data: pixels.data });
      } catch (error) { reject(error); }
      finally { if (canvas) { canvas.width = 1; canvas.height = 1; } }
    };
    image.src = src;
  });
}

/** 이미지 자산 읽기 권위가 CAS를 해제한 뒤 읽고, 작업이 끝나면 lease를 반환한다. */
export async function loadNormalLightingImage(src: string, signal: AbortSignal): Promise<StudioImageDataLike> {
  assertNormalLightingActive(signal);
  const { acquireStudioRasterSourceLease } = await import("../render/studio-raster-source-lease");
  assertNormalLightingActive(signal);
  const lease = await acquireStudioRasterSourceLease(src, { signal, maxPixels: NORMAL_LIGHTING_MAX_PIXELS, maxSourceBytes: NORMAL_LIGHTING_MAX_FILE_BYTES });
  try { return await decodeImage(lease.src, signal); }
  finally { lease.release(); }
}
export function encodeNormalLightingImage(image: StudioImageDataLike): string {
  validateNormalLightingRaster(image);
  const canvas = document.createElement("canvas");
  canvas.width = image.width; canvas.height = image.height;
  try {
    const context = canvas.getContext("2d");
    if (!context) throw new Error("canvas");
    const pixels = context.createImageData(image.width, image.height); pixels.data.set(image.data);
    context.putImageData(pixels, 0, 0);
    return canvas.toDataURL("image/png");
  } finally { canvas.width = 1; canvas.height = 1; }
}
export async function loadNormalLightingFile(file: File, source: StudioImageDataLike, signal: AbortSignal): Promise<{ image: StudioImageDataLike; src: string }> {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size < 1 || file.size > NORMAL_LIGHTING_MAX_FILE_BYTES) {
    throw new Error("normal-file");
  }
  const url = URL.createObjectURL(file);
  try {
    const image = await decodeImage(url, signal);
    if (source.width !== image.width || source.height !== image.height) throw new Error("normal-size");
    normalLightingNormalMap(source, image, "opengl");
    assertNormalLightingActive(signal);
    const src = encodeNormalLightingImage(image);
    if (src.length > NORMAL_LIGHTING_MAX_FILE_BYTES * 4 / 3 + 128) throw new Error("normal-file");
    return { image, src };
  } finally { URL.revokeObjectURL(url); }
}

/** 미리보기와 적용 모두 기존 다중 광원 워커 한 종류만 실행한다. 실패를 다른 엔진으로 숨기지 않는다. */
export async function renderNormalLighting(
  source: StudioImageDataLike, normal: StudioImageDataLike | null, settings: NormalLightingSettings, signal: AbortSignal,
): Promise<NormalLightingResult> {
  assertNormalLightingActive(signal);
  const recipe = normalLightingRecipe(settings, source.width, source.height, normal !== null);
  const normalMap = normal ? normalLightingNormalMap(source, normal, settings.convention) : undefined;
  const input = normalLightingSource(source);
  const { createStudioMultiLightSurfaceWorkerClient } = await import("../studio-multi-light-surface-worker-client");
  assertNormalLightingActive(signal);
  const client = createStudioMultiLightSurfaceWorkerClient({ currentEpoch: 1 });
  try {
    const result = await client.execute({ recipe, source: input, ...(normalMap ? { normalMap } : {}), requestSequence: 1, deviceEpoch: 1 }, signal);
    assertNormalLightingActive(signal);
    if (result.status === "cancelled") throw new DOMException("취소했어요.", "AbortError");
    if (result.status !== "completed") throw new Error(result.status === "rejected" ? "render-budget" : "worker");
    const output = settings.cel?.enabled && settings.cel.mix > 0
      ? await applyNormalLightingCelTone(source, result.receipt.output, settings.cel, signal)
      : result.receipt.output;
    assertNormalLightingActive(signal);
    return splitNormalLightingResult(source, output);
  } finally { client.dispose(); }
}
