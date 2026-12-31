/** Bounded CPU work for PSD passes; pixel math stays in the synchronous reference functions. */
import {
  alphaOnly,
  compensateCharacterOutlineByteComposition,
  deriveCharacterShadingLayers,
  sobelEdgeAlpha,
  sobelEdgeSplit,
  splitCharacterOutlineInk,
} from "./character-sculpt-image-math";

import { trapCharacterPsdCoverageUnderLine } from "./character-sculpt-psd-coverage";

import type { CharacterLineSplit, CharacterShadingLayers, CharacterSobelOptions } from "./character-sculpt-image-math";

// Each task processes at most this many pixels (Sobel additionally reads two halo rows).
const CHUNK_PIXELS = 16_384;
const MAX_EDGE = 2048;

export interface CharacterRasterWorkOptions {
  readonly signal?: AbortSignal;
  readonly assertCurrent?: () => void;
  readonly onProgress?: (completedPixels: number, totalPixels: number) => void;
}

function checkWork(options: CharacterRasterWorkOptions): void {
  if (options.signal?.aborted) {
    const error = new Error("캐릭터 레이어 계산을 취소했어요.");
    error.name = "AbortError";
    throw error;
  }
  options.assertCurrent?.();
}

/** A real task boundary, not a resolved Promise/microtask that starves input and paint. */
export function yieldCharacterRasterWork(options: CharacterRasterWorkOptions = {}): Promise<void> {
  checkWork(options);
  return new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", abort);
    };
    const abort = () => {
      cleanup();
      const error = new Error("캐릭터 레이어 계산을 취소했어요.");
      error.name = "AbortError";
      reject(error);
    };
    const timer = setTimeout(() => {
      cleanup();
      try {
        checkWork(options);
        resolve();
      } catch (error) {
        reject(error);
      }
    }, 0);
    options.signal?.addEventListener("abort", abort, { once: true });
    if (options.signal?.aborted) abort();
  });
}

function assertRaster(rgba: Uint8ClampedArray): void {
  if (!(rgba instanceof Uint8ClampedArray) || !(rgba.buffer instanceof ArrayBuffer) ||
    rgba.length === 0 || rgba.length % 4 !== 0 || rgba.length > MAX_EDGE * MAX_EDGE * 4) {
    throw new TypeError("캐릭터 레이어 RGBA 저장소가 올바르지 않거나 2K 예산을 초과했어요.");
  }
}

async function visitChunks(
  pixels: number,
  chunkPixels: number,
  visit: (start: number, end: number) => void,
  options: CharacterRasterWorkOptions,
): Promise<void> {
  for (let start = 0; start < pixels; start += chunkPixels) {
    checkWork(options);
    const end = Math.min(pixels, start + chunkPixels);
    visit(start, end);
    checkWork(options);
    options.onProgress?.(end, pixels);
    checkWork(options);
    if (end < pixels) await yieldCharacterRasterWork(options);
  }
}

export async function deriveCharacterShadingLayersCooperatively(
  flat: Uint8ClampedArray,
  beauty: Uint8ClampedArray,
  options: CharacterRasterWorkOptions = {},
): Promise<CharacterShadingLayers> {
  assertRaster(flat);
  assertRaster(beauty);
  if (flat.length !== beauty.length) throw new TypeError("음영을 분리할 두 패스의 크기가 달라요.");
  checkWork(options);
  const shadow = new Uint8ClampedArray(flat.length);
  const highlight = new Uint8ClampedArray(flat.length);
  await visitChunks(flat.length / 4, CHUNK_PIXELS, (start, end) => {
    const chunk = deriveCharacterShadingLayers(flat.subarray(start * 4, end * 4), beauty.subarray(start * 4, end * 4));
    shadow.set(chunk.shadow, start * 4);
    highlight.set(chunk.highlight, start * 4);
  }, options);
  return { shadow, highlight };
}

function assertStripeRaster(rgba: Uint8ClampedArray, width: number, height: number, message: string): void {
  assertRaster(rgba);
  if (!Number.isSafeInteger(width) || width < 1 || width > MAX_EDGE ||
    !Number.isSafeInteger(height) || height < 1 || height > MAX_EDGE || rgba.length !== width * height * 4) {
    throw new TypeError(message);
  }
}

/**
 * Full-width row stripes with a one-row halo above and below. A 3×3 neighbourhood never reaches past
 * the halo, so running the reference function on the haloed band and keeping the band's own rows
 * reproduces the whole-frame result exactly.
 */
async function visitHaloStripes(
  width: number,
  height: number,
  visit: (haloStart: number, haloEnd: number, offset: number, start: number, end: number) => void,
  options: CharacterRasterWorkOptions,
): Promise<void> {
  const rows = Math.max(1, Math.floor(CHUNK_PIXELS / width));
  await visitChunks(width * height, rows * width, (start, end) => {
    const firstRow = start / width;
    const lastRow = end / width;
    const haloStart = Math.max(0, firstRow - 1);
    const haloEnd = Math.min(height, lastRow + 1);
    visit(haloStart, haloEnd, (firstRow - haloStart) * width * 4, start, end);
  }, options);
}

/** Full-width stripes with a one-row halo on both sides exactly preserve the reference Sobel. */
export async function sobelEdgeAlphaCooperatively(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  sobelOptions: CharacterSobelOptions = {},
  options: CharacterRasterWorkOptions = {},
): Promise<Uint8ClampedArray> {
  assertRaster(rgba);
  if (!Number.isSafeInteger(width) || width < 1 || width > MAX_EDGE ||
    !Number.isSafeInteger(height) || height < 1 || height > MAX_EDGE || rgba.length !== width * height * 4) {
    throw new TypeError("에지 추출 버퍼 크기가 가로·세로와 맞지 않아요.");
  }
  checkWork(options);
  const output = new Uint8ClampedArray(rgba.length);
  const rows = Math.max(1, Math.floor(CHUNK_PIXELS / width));
  await visitChunks(width * height, rows * width, (start, end) => {
    const firstRow = start / width;
    const lastRow = end / width;
    const haloStart = Math.max(0, firstRow - 1);
    const haloEnd = Math.min(height, lastRow + 1);
    const chunk = sobelEdgeAlpha(rgba.subarray(haloStart * width * 4, haloEnd * width * 4), width, haloEnd - haloStart, sobelOptions);
    const offset = (firstRow - haloStart) * width * 4;
    output.set(chunk.subarray(offset, offset + (end - start) * 4), start * 4);
  }, options);
  return output;
}

/** `sobelEdgeSplit` in bounded stripes; identical to the reference on the whole frame. */
export async function sobelEdgeSplitCooperatively(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  sobelOptions: CharacterSobelOptions = {},
  options: CharacterRasterWorkOptions = {},
): Promise<CharacterLineSplit> {
  assertStripeRaster(rgba, width, height, "선 나누기 버퍼 크기가 가로·세로와 맞지 않아요.");
  checkWork(options);
  const outer = new Uint8ClampedArray(rgba.length);
  const inner = new Uint8ClampedArray(rgba.length);
  await visitHaloStripes(width, height, (haloStart, haloEnd, offset, start, end) => {
    const band = sobelEdgeSplit(rgba.subarray(haloStart * width * 4, haloEnd * width * 4), width, haloEnd - haloStart, sobelOptions);
    outer.set(band.outer.subarray(offset, offset + (end - start) * 4), start * 4);
    inner.set(band.inner.subarray(offset, offset + (end - start) * 4), start * 4);
  }, options);
  return { outer, inner };
}

/** `splitCharacterOutlineInk` in bounded stripes; identical to the reference on the whole frame. */
export async function splitCharacterOutlineInkCooperatively(
  ink: Uint8ClampedArray,
  base: Uint8ClampedArray,
  width: number,
  height: number,
  options: CharacterRasterWorkOptions = {},
  composition?: { readonly shaded: Uint8ClampedArray; readonly outlined: Uint8ClampedArray },
): Promise<CharacterLineSplit> {
  const message = "외곽선 나누기 버퍼 크기가 가로·세로와 맞지 않아요.";
  assertStripeRaster(ink, width, height, message);
  assertStripeRaster(base, width, height, message);
  if (composition) {
    assertStripeRaster(composition.shaded, width, height, message);
    assertStripeRaster(composition.outlined, width, height, message);
  }
  checkWork(options);
  const outer = new Uint8ClampedArray(ink.length);
  const inner = new Uint8ClampedArray(ink.length);
  await visitHaloStripes(width, height, (haloStart, haloEnd, offset, start, end) => {
    const from = haloStart * width * 4;
    const to = haloEnd * width * 4;
    const band = splitCharacterOutlineInk(ink.subarray(from, to), base.subarray(from, to), width, haloEnd - haloStart);
    const copy = (pixels: Uint8ClampedArray, destination: Uint8ClampedArray) =>
      destination.set(pixels.subarray(offset, offset + (end - start) * 4), start * 4);
    if (composition) {
      const coverage = base.subarray(from, to);
      const shaded = composition.shaded.subarray(from, to);
      const outlined = composition.outlined.subarray(from, to);
      copy(compensateCharacterOutlineByteComposition(band.outer,
        trapCharacterPsdCoverageUnderLine(coverage, band.outer, outlined), shaded, outlined), outer);
      copy(compensateCharacterOutlineByteComposition(band.inner, coverage, shaded, outlined), inner);
    } else {
      copy(band.outer, outer);
      copy(band.inner, inner);
    }
  }, options);
  return { outer, inner };
}

/** Reference alpha only: retain one byte per pixel, not a second RGBA pass. */
export async function outlineCompositeAlphaCooperatively(
  rgba: Uint8ClampedArray, options: CharacterRasterWorkOptions = {},
): Promise<Uint8ClampedArray> {
  assertRaster(rgba);
  const output = new Uint8ClampedArray(rgba.length / 4);
  await visitChunks(output.length, CHUNK_PIXELS, (start, end) => {
    for (let p = start; p < end; p += 1) output[p] = rgba[p * 4 + 3];
  }, options);
  return output;
}

export async function alphaOnlyCooperatively(
  rgba: Uint8ClampedArray,
  options: CharacterRasterWorkOptions = {},
): Promise<Uint8ClampedArray> {
  assertRaster(rgba);
  checkWork(options);
  const output = new Uint8ClampedArray(rgba.length);
  await visitChunks(rgba.length / 4, CHUNK_PIXELS, (start, end) => {
    output.set(alphaOnly(rgba.subarray(start * 4, end * 4)), start * 4);
  }, options);
  return output;
}
