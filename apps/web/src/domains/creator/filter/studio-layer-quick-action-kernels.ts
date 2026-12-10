/**
 * 레이어 퀵 액션 픽셀 커널(순수 함수).
 *
 * 퀵 액션 13종(기존 정의 `studio-photoshop-quick-actions.ts`와 같은 이름·분류·강도)이 선택한 레이어의 실제 픽셀에
 * 하는 일을 계산한다. 픽셀 동작 11종은 기존 보정 엔진(자동 보정·레벨·섀도/하이라이트·비네트·그레인·포토 필터)을
 * 그대로 부르고, 결과를 정의의 `defaultOpacity` 비율로 원본과 섞는다. 배경 동작 2종은 U²-Net-p 신뢰도(320×320)를
 * 레이어 자연 해상도로 쌍선형 확대해 쓴다.
 *
 * 규약:
 * - 알파는 바꾸지 않는다. 알파 0 픽셀은 RGB 바이트도 원래 값으로 둔다(보이지 않는 바이트 변화 금지).
 * - 위치와 무관한 동작은 보이는 픽셀(알파 > 0)만 모아 커널에 넣는다. 투명 픽셀이 자동 보정 통계를 흐리지 않게 한다.
 * - 배경 흐림은 알파 가중(premultiplied) 평균으로 계산해 투명 픽셀의 숨은 색이 번지지 않게 한다.
 * - 마스크는 `layer/studio-layer-mask.ts` 규약(RGB 흰색, 알파 = 마스크 값, 레이어와 같은 자연 해상도)을 따른다.
 * - 큰 버퍼는 행·픽셀 구간 단위로 나눠 부를 수 있어 호출부가 사이사이 화면에 양보할 수 있다.
 */
import { applyAutoAdjust } from "../studio-auto-adjust";
import { applyGrain } from "../studio-grain";
import { applyLevels, DEFAULT_LEVELS } from "../studio-levels";
import { applyPhotoFilter, PHOTO_FILTER_PRESETS } from "../studio-photo-filter";
import { applyShadowHighlight } from "../studio-shadow-highlight";
import { applyVignetteFx } from "./studio-filter-pack";

import type { StudioForegroundConfidenceMask } from "../studio-bg-remove";
import type { StudioImageDataLike } from "../studio-filters";

export const STUDIO_LAYER_QUICK_ACTION_IDS = [
  "remove_background",
  "blur_background",
  "auto_color",
  "auto_contrast",
  "lighten",
  "darken",
  "boost_shadows",
  "vignette",
  "film_grain",
  "warm_filter",
  "cool_filter",
  "sepia",
  "vintage",
] as const;

export type StudioLayerQuickActionId = (typeof STUDIO_LAYER_QUICK_ACTION_IDS)[number];
export type StudioLayerQuickActionBackgroundId = "remove_background" | "blur_background";
export type StudioLayerQuickActionPixelId = Exclude<StudioLayerQuickActionId, StudioLayerQuickActionBackgroundId>;
export type StudioLayerQuickActionCategoryId = "background" | "auto" | "lighting" | "stylize";

export const STUDIO_LAYER_QUICK_ACTION_CATEGORIES: ReadonlyArray<{
  readonly id: StudioLayerQuickActionCategoryId;
  readonly actions: readonly StudioLayerQuickActionId[];
}> = Object.freeze([
  { id: "background", actions: ["remove_background", "blur_background"] },
  { id: "auto", actions: ["auto_color", "auto_contrast"] },
  { id: "lighting", actions: ["lighten", "darken", "boost_shadows", "vignette"] },
  { id: "stylize", actions: ["film_grain", "warm_filter", "cool_filter", "sepia", "vintage"] },
]);

export function isStudioLayerQuickActionBackgroundId(id: string): id is StudioLayerQuickActionBackgroundId {
  return id === "remove_background" || id === "blur_background";
}

/** 커널 결과를 원본과 섞는 비율 — 기존 정의의 defaultOpacity/100(시험이 정의와 같음을 고정한다). */
export const STUDIO_LAYER_QUICK_ACTION_STRENGTH: Readonly<Record<StudioLayerQuickActionPixelId, number>> = Object.freeze({
  auto_color: 1,
  auto_contrast: 1,
  lighten: 0.5,
  darken: 0.5,
  boost_shadows: 0.5,
  vignette: 0.6,
  film_grain: 0.5,
  warm_filter: 0.5,
  cool_filter: 0.5,
  sepia: 0.5,
  vintage: 0.5,
});

/** 한 번에 처리할 픽셀 수 — 이 단위마다 호출부가 화면에 양보하고 취소를 확인한다. */
export const STUDIO_LAYER_QUICK_ACTION_PIXEL_CHUNK = 262_144;

/** 피사체가 보이는 영역의 이 비율보다 적거나 많으면 배경 동작을 하지 않는다. */
export const STUDIO_LAYER_QUICK_ACTION_MIN_SUBJECT_COVERAGE = 0.005;
export const STUDIO_LAYER_QUICK_ACTION_MAX_SUBJECT_COVERAGE = 0.995;

/** 배경 흐림 작업 버퍼의 긴 변 상한. 흐림은 저주파라 축소한 버퍼에서 계산해도 결과가 같게 보인다. */
const BLUR_WORK_LONG_SIDE = 768;
/** 원본 긴 변 대비 흐림 반경(박스 3회 = 가우시안 근사). */
const BLUR_RADIUS_RATIO = 0.012;

// 매트 가장자리 정리 구간 — 신뢰도 0.25 이하는 배경, 0.75 이상은 피사체.
const MATTE_LOW = 0.25;
const MATTE_HIGH = 0.75;

function presetColor(id: string): string {
  const preset = PHOTO_FILTER_PRESETS.find((entry) => entry.id === id);
  if (!preset) throw new Error(`포토 필터 프리셋이 없어요: ${id}`);
  return preset.value.color;
}

const WARM_COLOR = presetColor("warming-85");
const COOL_COLOR = presetColor("cooling-80");
const VINTAGE_COLOR = presetColor("vintage-film");

// W3C Filter Effects `sepia(1)` 행렬.
function applySepiaMatrix(img: StudioImageDataLike): void {
  const data = img.data;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i]!;
    const g = data[i + 1]!;
    const b = data[i + 2]!;
    data[i] = 0.393 * r + 0.769 * g + 0.189 * b;
    data[i + 1] = 0.349 * r + 0.686 * g + 0.168 * b;
    data[i + 2] = 0.272 * r + 0.534 * g + 0.131 * b;
  }
}

function applyQuickActionKernel(id: StudioLayerQuickActionPixelId, img: StudioImageDataLike): void {
  switch (id) {
    case "auto_color":
      applyAutoAdjust(img, { mode: "color", strength: 100 });
      return;
    case "auto_contrast":
      applyAutoAdjust(img, { mode: "contrast", strength: 100 });
      return;
    case "lighten":
      applyLevels(img, { ...DEFAULT_LEVELS, gamma: 1.6 });
      return;
    case "darken":
      applyLevels(img, { ...DEFAULT_LEVELS, gamma: 0.625 });
      return;
    case "boost_shadows":
      applyShadowHighlight(img, { shadows: 80, shadowsWidth: 50, highlights: 0, highlightsWidth: 50, midtoneContrast: 0 });
      return;
    case "vignette":
      applyVignetteFx(img, { darkness: 70, size: 45, roundness: 100, feather: 60 });
      return;
    case "film_grain":
      applyGrain(img, { type: "film", amount: 50, size: 1, seed: 1 });
      return;
    case "warm_filter":
      applyPhotoFilter(img, { color: WARM_COLOR, density: 60, preserveLuminosity: true });
      return;
    case "cool_filter":
      applyPhotoFilter(img, { color: COOL_COLOR, density: 60, preserveLuminosity: true });
      return;
    case "sepia":
      applySepiaMatrix(img);
      return;
    case "vintage":
      applyLevels(img, { ...DEFAULT_LEVELS, outBlack: 30, outWhite: 236 });
      applyPhotoFilter(img, { color: VINTAGE_COLOR, density: 50, preserveLuminosity: true });
      return;
  }
}

/** 위치(좌표)에 따라 결과가 달라지는 동작 — 보이는 픽셀만 모으면 좌표가 깨지므로 전체 프레임에서 계산한다. */
function isPositionDependent(id: StudioLayerQuickActionPixelId): boolean {
  return id === "vignette" || id === "film_grain";
}

/** 커널을 적용한 결과(섞기 전). compact는 보이는 픽셀만 순서대로, frame은 전체 프레임 복사본이다. */
export type StudioQuickActionPixelPlan =
  | { readonly kind: "compact"; readonly pixels: Uint8ClampedArray }
  | { readonly kind: "frame"; readonly pixels: Uint8ClampedArray };

export function countVisiblePixels(data: Uint8ClampedArray): number {
  let visible = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i]! > 0) visible += 1;
  return visible;
}

/** 원본(`source.data`)은 건드리지 않고 커널 결과 버퍼를 만든다. */
export function prepareQuickActionPixels(
  id: StudioLayerQuickActionPixelId,
  source: StudioImageDataLike,
): StudioQuickActionPixelPlan {
  const { data, width, height } = source;
  if (isPositionDependent(id)) {
    const frame = new Uint8ClampedArray(data.subarray(0, width * height * 4));
    applyQuickActionKernel(id, { data: frame, width, height });
    return { kind: "frame", pixels: frame };
  }
  const visible = countVisiblePixels(data);
  const compact = new Uint8ClampedArray(visible * 4);
  let j = 0;
  for (let i = 0; i < width * height * 4; i += 4) {
    if (data[i + 3]! === 0) continue;
    compact[j] = data[i]!;
    compact[j + 1] = data[i + 1]!;
    compact[j + 2] = data[i + 2]!;
    compact[j + 3] = data[i + 3]!;
    j += 4;
  }
  if (visible > 0) applyQuickActionKernel(id, { data: compact, width: visible, height: 1 });
  return { kind: "compact", pixels: compact };
}

/**
 * 캔버스는 픽셀을 premultiplied 8비트로 저장하므로, 알파가 낮은 픽셀의 RGB 변화는 인코딩 뒤 사라질 수 있다.
 * 저장값(채널×알파/255 반올림)이 실제로 달라질 때만 "바뀐 픽셀"로 세어 상태 문구가 과장되지 않게 한다.
 */
function premultipliedDiffers(before: number, next: number, alpha: number): boolean {
  if (alpha >= 255) return before !== next;
  return Math.round((before * alpha) / 255) !== Math.round((next * alpha) / 255);
}

/**
 * `target`(원본, 제자리 변경)의 [startPixel, endPixel) 구간을 커널 결과 쪽으로 `strength`만큼 섞는다.
 * 알파 0 픽셀과 알파 채널은 건드리지 않는다. 저장값이 달라진 보이는 픽셀 수와 다음 compact 위치를 돌려준다.
 */
export function blendQuickActionRange(
  target: Uint8ClampedArray,
  plan: StudioQuickActionPixelPlan,
  strength: number,
  startPixel: number,
  endPixel: number,
  compactStart: number,
): { changed: number; compactNext: number } {
  const after = plan.pixels;
  let compact = compactStart;
  let changed = 0;
  for (let pixel = startPixel; pixel < endPixel; pixel += 1) {
    const i = pixel * 4;
    const alpha = target[i + 3]!;
    if (alpha === 0) continue;
    const k = plan.kind === "compact" ? compact * 4 : i;
    if (plan.kind === "compact") compact += 1;
    let differs = false;
    for (let c = 0; c < 3; c += 1) {
      const before = target[i + c]!;
      const next = Math.round(before + (after[k + c]! - before) * strength);
      if (next !== before) {
        target[i + c] = next;
        differs ||= premultipliedDiffers(before, next, alpha);
      }
    }
    if (differs) changed += 1;
  }
  return { changed, compactNext: compact };
}

/** 보이는 픽셀 대비 비율을 화면용 문자열로 바꾼다(한 자리, 0.1% 미만은 "<0.1"). */
export function formatQuickActionPercent(part: number, total: number): string {
  if (!(total > 0) || !(part > 0)) return "0";
  const percent = (part / total) * 100;
  if (percent < 0.1) return "<0.1";
  return String(Math.round(percent * 10) / 10);
}

// ---------------------------------------------------------------------------
// 피사체 매트
// ---------------------------------------------------------------------------

function matteFromConfidence(confidence: number): number {
  const t = (confidence - MATTE_LOW) / (MATTE_HIGH - MATTE_LOW);
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return t * t * (3 - 2 * t);
}

interface AxisTable {
  readonly lo: Int32Array;
  readonly hi: Int32Array;
  readonly weight: Float32Array;
}

// 출력 좌표(픽셀 중심) → 입력 격자 쌍선형 표본 위치. 가장자리는 늘려 쓴다(clamp).
function axisTable(outputSize: number, inputSize: number, start = 0, end = outputSize): AxisTable {
  const count = Math.max(0, end - start);
  const lo = new Int32Array(count);
  const hi = new Int32Array(count);
  const weight = new Float32Array(count);
  const scale = inputSize / outputSize;
  for (let n = 0; n < count; n += 1) {
    let position = (start + n + 0.5) * scale - 0.5;
    if (position < 0) position = 0;
    if (position > inputSize - 1) position = inputSize - 1;
    const base = Math.floor(position);
    lo[n] = base;
    hi[n] = Math.min(inputSize - 1, base + 1);
    weight[n] = position - base;
  }
  return { lo, hi, weight };
}

function bilinearConfidence(mask: StudioForegroundConfidenceMask, cols: AxisTable, x: number, rows: AxisTable, y: number): number {
  const width = mask.width;
  const confidence = mask.confidence;
  const top = rows.lo[y]! * width;
  const bottom = rows.hi[y]! * width;
  const left = cols.lo[x]!;
  const right = cols.hi[x]!;
  const wx = cols.weight[x]!;
  const wy = rows.weight[y]!;
  const upper = confidence[top + left]! + (confidence[top + right]! - confidence[top + left]!) * wx;
  const lower = confidence[bottom + left]! + (confidence[bottom + right]! - confidence[bottom + left]!) * wx;
  return upper + (lower - upper) * wy;
}

/** 레이어 픽셀 (x, y)의 피사체 매트 값(0..1). 시험·점검용 단일 표본 함수다. */
export function sampleSubjectMatte(mask: StudioForegroundConfidenceMask, x: number, y: number, width: number, height: number): number {
  const cols = axisTable(width, mask.width, x, x + 1);
  const rows = axisTable(height, mask.height, y, y + 1);
  return matteFromConfidence(bilinearConfidence(mask, cols, 0, rows, 0));
}

/** 마스크 격자 칸마다 레이어의 해당 위치가 보이는지 보고, 보이는 칸 중 피사체(신뢰도 0.5 이상) 비율을 잰다. */
export function measureSubjectCoverage(
  mask: StudioForegroundConfidenceMask,
  source: StudioImageDataLike,
): { visibleCells: number; subjectCells: number; coverage: number } {
  let visibleCells = 0;
  let subjectCells = 0;
  for (let my = 0; my < mask.height; my += 1) {
    const sy = Math.min(source.height - 1, Math.floor(((my + 0.5) * source.height) / mask.height));
    for (let mx = 0; mx < mask.width; mx += 1) {
      const sx = Math.min(source.width - 1, Math.floor(((mx + 0.5) * source.width) / mask.width));
      if (source.data[(sy * source.width + sx) * 4 + 3]! === 0) continue;
      visibleCells += 1;
      if (mask.confidence[my * mask.width + mx]! >= 0.5) subjectCells += 1;
    }
  }
  return { visibleCells, subjectCells, coverage: visibleCells > 0 ? subjectCells / visibleCells : 0 };
}

export function classifySubjectCoverage(coverage: number): "ok" | "no-subject" | "no-background" {
  if (coverage < STUDIO_LAYER_QUICK_ACTION_MIN_SUBJECT_COVERAGE) return "no-subject";
  if (coverage > STUDIO_LAYER_QUICK_ACTION_MAX_SUBJECT_COVERAGE) return "no-background";
  return "ok";
}

// ---------------------------------------------------------------------------
// 배경 흐리게
// ---------------------------------------------------------------------------

/** 알파 가중(premultiplied) RGBA 흐림 버퍼. RGB 칸은 색×(알파/255), 네 번째 칸은 알파(0..255)다. */
export interface StudioQuickActionBlurField {
  readonly width: number;
  readonly height: number;
  readonly data: Float32Array;
}

function boxBlurPass(src: Float32Array, dst: Float32Array, width: number, height: number, radius: number, horizontal: boolean): void {
  const length = horizontal ? width : height;
  const lines = horizontal ? height : width;
  const stride = horizontal ? 4 : width * 4;
  const norm = 1 / (radius * 2 + 1);
  for (let line = 0; line < lines; line += 1) {
    const base = horizontal ? line * width * 4 : line * 4;
    for (let c = 0; c < 4; c += 1) {
      let sum = 0;
      for (let k = -radius; k <= radius; k += 1) {
        const at = Math.min(length - 1, Math.max(0, k));
        sum += src[base + at * stride + c]!;
      }
      for (let n = 0; n < length; n += 1) {
        dst[base + n * stride + c] = sum * norm;
        const leaving = Math.max(0, n - radius);
        const entering = Math.min(length - 1, n + radius + 1);
        sum += src[base + entering * stride + c]! - src[base + leaving * stride + c]!;
      }
    }
  }
}

/** 원본을 영역 평균으로 축소(긴 변 최대 768)하고 박스 블러를 3번 걸어 흐림 버퍼를 만든다. */
export function buildBackgroundBlurField(source: StudioImageDataLike): StudioQuickActionBlurField {
  const { width, height, data } = source;
  const longSide = Math.max(width, height);
  const scale = Math.min(1, BLUR_WORK_LONG_SIDE / longSide);
  const fieldWidth = Math.max(1, Math.round(width * scale));
  const fieldHeight = Math.max(1, Math.round(height * scale));
  const fullRadius = Math.max(2, Math.round(longSide * BLUR_RADIUS_RATIO));
  const radius = Math.max(1, Math.round(fullRadius * (fieldWidth / width)));
  const field = new Float32Array(fieldWidth * fieldHeight * 4);
  for (let fy = 0; fy < fieldHeight; fy += 1) {
    const y0 = Math.floor((fy * height) / fieldHeight);
    const y1 = Math.max(y0 + 1, Math.floor(((fy + 1) * height) / fieldHeight));
    for (let fx = 0; fx < fieldWidth; fx += 1) {
      const x0 = Math.floor((fx * width) / fieldWidth);
      const x1 = Math.max(x0 + 1, Math.floor(((fx + 1) * width) / fieldWidth));
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let y = y0; y < y1; y += 1) {
        for (let x = x0; x < x1; x += 1) {
          const i = (y * width + x) * 4;
          const alpha = data[i + 3]!;
          if (alpha === 0) continue;
          r += (data[i]! * alpha) / 255;
          g += (data[i + 1]! * alpha) / 255;
          b += (data[i + 2]! * alpha) / 255;
          a += alpha;
        }
      }
      const count = (y1 - y0) * (x1 - x0);
      const o = (fy * fieldWidth + fx) * 4;
      field[o] = r / count;
      field[o + 1] = g / count;
      field[o + 2] = b / count;
      field[o + 3] = a / count;
    }
  }
  const scratch = new Float32Array(field.length);
  for (let pass = 0; pass < 3; pass += 1) {
    boxBlurPass(field, scratch, fieldWidth, fieldHeight, radius, true);
    boxBlurPass(scratch, field, fieldWidth, fieldHeight, radius, false);
  }
  return { width: fieldWidth, height: fieldHeight, data: field };
}

/**
 * [startRow, endRow) 행의 배경 픽셀을 흐린 색 쪽으로 섞는다(제자리). 섞는 비율 = 1 - 피사체 매트.
 * 알파는 그대로, 알파 0 픽셀은 건드리지 않는다. 보이는 픽셀 중 바이트가 바뀐 수를 돌려준다.
 */
export function composeBackgroundBlurRange(
  target: Uint8ClampedArray,
  width: number,
  height: number,
  field: StudioQuickActionBlurField,
  mask: StudioForegroundConfidenceMask,
  startRow: number,
  endRow: number,
): number {
  const maskCols = axisTable(width, mask.width);
  const maskRows = axisTable(height, mask.height, startRow, endRow);
  const fieldCols = axisTable(width, field.width);
  const fieldRows = axisTable(height, field.height, startRow, endRow);
  const blur = field.data;
  const fieldStride = field.width * 4;
  let changed = 0;
  for (let y = startRow; y < endRow; y += 1) {
    const row = y - startRow;
    const top = fieldRows.lo[row]! * fieldStride;
    const bottom = fieldRows.hi[row]! * fieldStride;
    const wy = fieldRows.weight[row]!;
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      const pixelAlpha = target[i + 3]!;
      if (pixelAlpha === 0) continue;
      const background = 1 - matteFromConfidence(bilinearConfidence(mask, maskCols, x, maskRows, row));
      if (background <= 1 / 512) continue;
      const topLeft = top + fieldCols.lo[x]! * 4;
      const topRight = top + fieldCols.hi[x]! * 4;
      const bottomLeft = bottom + fieldCols.lo[x]! * 4;
      const bottomRight = bottom + fieldCols.hi[x]! * 4;
      const wx = fieldCols.weight[x]!;
      const upperAlpha = blur[topLeft + 3]! + (blur[topRight + 3]! - blur[topLeft + 3]!) * wx;
      const lowerAlpha = blur[bottomLeft + 3]! + (blur[bottomRight + 3]! - blur[bottomLeft + 3]!) * wx;
      const alpha = upperAlpha + (lowerAlpha - upperAlpha) * wy;
      if (alpha <= 1e-3) continue;
      let differs = false;
      for (let c = 0; c < 3; c += 1) {
        const before = target[i + c]!;
        const upper = blur[topLeft + c]! + (blur[topRight + c]! - blur[topLeft + c]!) * wx;
        const lower = blur[bottomLeft + c]! + (blur[bottomRight + c]! - blur[bottomLeft + c]!) * wx;
        const blurred = ((upper + (lower - upper) * wy) * 255) / alpha;
        const next = Math.round(before + (blurred - before) * background);
        if (next !== before) {
          target[i + c] = next;
          differs ||= premultipliedDiffers(before, next, pixelAlpha);
        }
      }
      if (differs) changed += 1;
    }
  }
  return changed;
}

// ---------------------------------------------------------------------------
// 배경 제거 마스크
// ---------------------------------------------------------------------------

/**
 * [startRow, endRow) 행의 레이어 마스크를 `out`(RGBA)에 쓴다. RGB는 흰색, 알파는 매트(켜진 기존 마스크가 있으면 곱).
 * 레이어에서 보이는 픽셀 기준으로, 이전 마스크(없으면 255)와 달라진 수와 절반 넘게 가려진 수를 센다.
 */
export function writeSubjectMaskRange(
  out: Uint8ClampedArray,
  layerRgba: Uint8ClampedArray,
  width: number,
  height: number,
  mask: StudioForegroundConfidenceMask,
  existingMask: Uint8ClampedArray | null,
  startRow: number,
  endRow: number,
): { changed: number; hidden: number } {
  const cols = axisTable(width, mask.width);
  const rows = axisTable(height, mask.height, startRow, endRow);
  let changed = 0;
  let hidden = 0;
  for (let y = startRow; y < endRow; y += 1) {
    const row = y - startRow;
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      const matte = matteFromConfidence(bilinearConfidence(mask, cols, x, rows, row));
      const previous = existingMask ? existingMask[i + 3]! : 255;
      const next = Math.round(previous * matte);
      out[i] = 255;
      out[i + 1] = 255;
      out[i + 2] = 255;
      out[i + 3] = next;
      if (layerRgba[i + 3]! === 0) continue;
      if (next !== previous) changed += 1;
      if (next < 128) hidden += 1;
    }
  }
  return { changed, hidden };
}
