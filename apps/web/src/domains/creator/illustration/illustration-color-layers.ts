import { yieldStudioMainThread } from "../workspace/pixel-edit-async";
import { studioRestrictedPaletteDistanceSq } from "../workspace/restricted-palette";

import type { IllustrationGenerationResult } from "./illustration-generation";
import type { IllustrationPixelLayer } from "./illustration-layer-separation";
import { illustrationPngByteLength, inspectIllustrationOutputImage, ILLUSTRATION_MAX_RESULT_BYTES } from "./illustration-output-validation";
import {
  assertIllustrationDimensions, assertIllustrationRaster, decodeIllustrationImage, encodeIllustrationPng,
  inspectIllustrationDataUrl, ILLUSTRATION_MAX_OUTPUT_PIXELS, throwIfIllustrationAborted, type IllustrationRaster,
} from "./illustration-raster";
import type { IllustrationRenderedLayer, IllustrationRenderedResult } from "./illustration-workbench-bridge";

export const ILLUSTRATION_MAX_COLOR_LAYERS = 8;
/** 입력 한 장과 출력 레이어의 RGBA 픽셀 합계. PNG 압축 바이트 예산은 별도로 검사한다. */
export const ILLUSTRATION_COLOR_PIXEL_BUDGET = ILLUSTRATION_MAX_OUTPUT_PIXELS;
const HISTOGRAM_SIZE = 32 * 32 * 32;
const YIELD_PIXELS = 131_072;
const REFINEMENT_PASSES = 4;
type Rgb = readonly [number, number, number];
type ColorWork = Generator<void, IllustrationPixelLayer[], void>;

interface ColorBucket {
  readonly key: number;
  readonly weight: number;
  readonly rgb: Rgb;
}

/** 최대 8장은 상한이다. 4MP 입력은 입력을 포함한 16MP 예산 때문에 최대 3장이 된다. */
export function illustrationColorLayerLimit(width: number, height: number): number {
  assertIllustrationDimensions(width, height);
  return Math.min(ILLUSTRATION_MAX_COLOR_LAYERS, Math.floor(ILLUSTRATION_COLOR_PIXEL_BUDGET / (width * height)) - 1);
}

function colorKey(data: Uint8ClampedArray, offset: number): number {
  return (data[offset] >> 3) << 10 | (data[offset + 1] >> 3) << 5 | data[offset + 2] >> 3;
}

function nearestColor(rgb: Rgb, palette: readonly Rgb[]): number {
  let nearest = 0, minimum = Infinity;
  for (let index = 0; index < palette.length; index += 1) {
    const distance = studioRestrictedPaletteDistanceSq(rgb, palette[index]);
    if (distance < minimum) { minimum = distance; nearest = index; }
  }
  return nearest;
}

function hexColor(rgb: Rgb): string {
  return "#" + rgb.map((value) => Math.round(value).toString(16).padStart(2, "0")).join("").toUpperCase();
}

/** 5비트 히스토그램은 소속 판정에만 쓴다. 출력 픽셀은 양자화하지 않는다. */
function* colorHistogram(source: IllustrationRaster, signal?: AbortSignal): Generator<void, ColorBucket[], void> {
  const weights = new Uint32Array(HISTOGRAM_SIZE);
  const sums = new Float64Array(HISTOGRAM_SIZE * 3);
  let sinceYield = 0;
  for (let row = 0; row < source.height; row += 1) {
    throwIfIllustrationAborted(signal);
    for (let offset = row * source.width * 4, end = offset + source.width * 4; offset < end; offset += 4) {
      const alpha = source.data[offset + 3];
      if (alpha === 0) continue;
      const key = colorKey(source.data, offset);
      weights[key] += alpha;
      for (let channel = 0; channel < 3; channel += 1) sums[key * 3 + channel] += source.data[offset + channel] * alpha;
    }
    sinceYield += source.width;
    if (sinceYield >= YIELD_PIXELS) { sinceYield = 0; yield; }
  }
  const buckets: ColorBucket[] = [];
  for (let key = 0; key < HISTOGRAM_SIZE; key += 1) {
    const weight = weights[key];
    if (weight > 0) buckets.push({ key, weight,
      rgb: [sums[key * 3] / weight, sums[key * 3 + 1] / weight, sums[key * 3 + 2] / weight] });
  }
  return buckets;
}

/** 색의 빈도와 거리를 함께 써 대표색을 결정한다. 작은 유색 영역도 가까운 색에 모두 섞이지 않게 한다. */
function* colorSeeds(buckets: readonly ColorBucket[], maximum: number, signal?: AbortSignal): Generator<void, Rgb[], void> {
  let first = buckets[0];
  if (!first) return [];
  for (const bucket of buckets) if (bucket.weight > first.weight) first = bucket;
  const palette: Rgb[] = [first.rgb];
  const distances = new Float64Array(buckets.length).fill(Infinity);
  while (palette.length < maximum) {
    throwIfIllustrationAborted(signal);
    const newest = palette[palette.length - 1];
    let candidate: ColorBucket | undefined, maximumScore = 0;
    for (let index = 0; index < buckets.length; index += 1) {
      const bucket = buckets[index];
      distances[index] = Math.min(distances[index], studioRestrictedPaletteDistanceSq(bucket.rgb, newest));
      const score = distances[index] * bucket.weight;
      if (score > maximumScore) { maximumScore = score; candidate = bucket; }
    }
    if (!candidate) break;
    palette.push(candidate.rgb);
    yield;
  }
  return palette;
}

function* refineColors(buckets: readonly ColorBucket[], initial: Rgb[], signal?: AbortSignal): Generator<void, {
  readonly labels: Uint8Array;
  readonly colors: readonly Rgb[];
  readonly weights: Float64Array;
}, void> {
  let colors = initial;
  const labels = new Uint8Array(HISTOGRAM_SIZE);
  let weights = new Float64Array(colors.length);
  for (let pass = 0; pass <= REFINEMENT_PASSES; pass += 1) {
    throwIfIllustrationAborted(signal);
    weights = new Float64Array(colors.length);
    const sums = new Float64Array(colors.length * 3);
    for (const bucket of buckets) {
      const index = nearestColor(bucket.rgb, colors);
      labels[bucket.key] = index; weights[index] += bucket.weight;
      for (let channel = 0; channel < 3; channel += 1) sums[index * 3 + channel] += bucket.rgb[channel] * bucket.weight;
    }
    colors = colors.map((old, index): Rgb => weights[index] === 0 ? old : [
      sums[index * 3] / weights[index], sums[index * 3 + 1] / weights[index], sums[index * 3 + 2] / weights[index],
    ]);
    yield;
  }
  return { labels, colors, weights };
}

/** 같은 픽셀 절차를 동기 순수 함수와 UI에 제어를 돌려주는 비동기 경로가 공유한다. */
function* partitionSteps(source: IllustrationRaster, signal?: AbortSignal): ColorWork {
  throwIfIllustrationAborted(signal);
  assertIllustrationRaster(source);
  const limit = illustrationColorLayerLimit(source.width, source.height);
  const buckets = yield* colorHistogram(source, signal);
  throwIfIllustrationAborted(signal);
  if (buckets.length === 0) return [{ name: "밑색 1 · 투명", width: source.width, height: source.height,
    data: source.data.slice(), blendMode: "normal" }];
  const seeds = yield* colorSeeds(buckets, Math.min(limit, buckets.length), signal);
  const grouped = yield* refineColors(buckets, seeds, signal);
  const order = grouped.colors.map((rgb, index) => ({ rgb, index, weight: grouped.weights[index] }))
    .filter((entry) => entry.weight > 0)
    .sort((left, right) => right.weight - left.weight || left.index - right.index);
  const compact = new Uint8Array(grouped.colors.length);
  const layers: IllustrationPixelLayer[] = [];
  for (const entry of order) {
    throwIfIllustrationAborted(signal);
    compact[entry.index] = layers.length;
    layers.push({ name: "밑색 " + (layers.length + 1) + " · " + hexColor(entry.rgb), width: source.width, height: source.height,
      data: new Uint8ClampedArray(source.data.length), blendMode: "normal" });
    yield;
  }
  let sinceYield = 0;
  for (let row = 0; row < source.height; row += 1) {
    throwIfIllustrationAborted(signal);
    for (let offset = row * source.width * 4, end = offset + source.width * 4; offset < end; offset += 4) {
      // 완전 투명한 픽셀의 숨은 RGB도 첫 레이어 한 곳에만 보관한다.
      const index = source.data[offset + 3] === 0 ? 0 : compact[grouped.labels[colorKey(source.data, offset)]];
      const target = layers[index].data;
      for (let channel = 0; channel < 4; channel += 1) target[offset + channel] = source.data[offset + channel];
    }
    sinceYield += source.width;
    if (sinceYield >= YIELD_PIXELS) { sinceYield = 0; yield; }
  }
  throwIfIllustrationAborted(signal);
  return layers;
}

/**
 * 실제 색이 비슷한 픽셀을 최대 8개 편집 레이어로 배정한다. 입력 크기에 따라 상한은 줄어든다.
 * 모든 원본 RGBA는 한 레이어에만 복사하므로 source-over 합성의 premultiplied RGBA가 완전히 보존된다.
 * 인물 부위·가려진 내용·원래 PSD 구조를 추정하지 않으며 원본 버퍼도 수정하지 않는다.
 */
export function partitionIllustrationColors(source: IllustrationRaster, signal?: AbortSignal): IllustrationPixelLayer[] {
  const work = partitionSteps(source, signal);
  let next = work.next();
  while (!next.done) next = work.next();
  return next.value;
}

function abortable<T>(pending: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return pending;
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(new DOMException("색상 레이어 처리를 취소했어요.", "AbortError"));
    if (signal.aborted) abort();
    else signal.addEventListener("abort", abort, { once: true });
    pending.then((value) => {
      signal.removeEventListener("abort", abort);
      if (signal.aborted) abort(); else resolve(value);
    }, (error: unknown) => {
      signal.removeEventListener("abort", abort);
      if (signal.aborted) abort(); else reject(error);
    });
  });
}

async function yieldForColorWork(signal?: AbortSignal): Promise<void> {
  throwIfIllustrationAborted(signal);
  await abortable(yieldStudioMainThread(), signal);
  throwIfIllustrationAborted(signal);
}

function checkedPng(raster: IllustrationRaster, signal?: AbortSignal): { readonly dataUrl: string; readonly bytes: number } {
  throwIfIllustrationAborted(signal);
  const dataUrl = encodeIllustrationPng(raster);
  throwIfIllustrationAborted(signal);
  const bytes = illustrationPngByteLength(dataUrl);
  // 잘못된 크기·잘린 PNG를 결과로 넘기지 않는다. bridge에서 다시 검사할 수 있는 실제 PNG다.
  inspectIllustrationOutputImage(dataUrl, raster.width, raster.height);
  return { dataUrl, bytes };
}

/** 생성 한 번의 실제 이미지를 색상별 편집 레이어로 바꾼다. 네트워크·모델을 다시 호출하지 않는다. */
export async function separateIllustrationColorResult(
  generated: IllustrationGenerationResult,
  signal?: AbortSignal,
): Promise<IllustrationRenderedResult> {
  throwIfIllustrationAborted(signal);
  assertIllustrationDimensions(generated.width, generated.height);
  if (typeof generated.model !== "string" || !generated.model.trim()) throw new TypeError("생성 결과의 모델 정보를 확인하지 못했어요.");
  const { width, height, contentType } = inspectIllustrationDataUrl(generated.dataUrl);
  if (width !== generated.width || height !== generated.height) throw new RangeError("생성 이미지 헤더의 크기가 응답과 달라요.");
  const source = await abortable(decodeIllustrationImage(generated.dataUrl, signal), signal);
  throwIfIllustrationAborted(signal);
  assertIllustrationRaster(source);
  if (source.width !== width || source.height !== height) throw new RangeError("생성 이미지의 실제 크기가 응답과 달라요.");
  const work = partitionSteps(source, signal);
  let next = work.next();
  while (!next.done) { await yieldForColorWork(signal); next = work.next(); }
  const pixels = next.value;
  const layers: IllustrationRenderedLayer[] = [];
  let bytes = 0;
  for (const layer of pixels) {
    await yieldForColorWork(signal);
    const png = checkedPng(layer, signal);
    bytes += png.bytes;
    if (bytes > ILLUSTRATION_MAX_RESULT_BYTES) throw new RangeError("색상 레이어 PNG 전체가 72MiB 한도를 넘었어요.");
    layers.push({ name: layer.name, dataUrl: png.dataUrl, width, height, blendMode: "normal" });
  }
  let previewDataUrl = generated.dataUrl;
  if (contentType !== "image/png") {
    await yieldForColorWork(signal);
    previewDataUrl = checkedPng(source, signal).dataUrl;
  }
  throwIfIllustrationAborted(signal);
  return {
    layers, model: generated.model, previewDataUrl, resampling: "nearest",
    note: "색상군을 나눈 " + layers.length + "개 편집 레이어예요. 실제 색의 유사도로 묶고 원본의 색과 투명도를 보존해요. "
      + "입력 크기에 따라 최대 8개 안에서 레이어 수를 조절하며, 인물 부위나 원래 PSD 구조를 추정하지 않아요.",
  };
}
