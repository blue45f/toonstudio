/**
 * 캔버스 영역 도구 모델 — 영역 선택 분리, 개체·배경 분리, 낙서 화풍 계획,
 * 리퀴파이 밀기.
 *
 * - 사각·올가미·브러시 선택은 마스크(Uint8Array, 픽셀당 0..255)로 만들고,
 *   복사·잘라내기는 마스크 알파를 그대로 옮겨 새 레이어 픽셀과 남은 원본을
 *   돌려준다. 기기에서 끝나는 일은 여기서 실제로 처리한다.
 * - 개체 분리는 선택 영역을 잘라 새 레이어로, 배경만 남기기는 선택 밖을
 *   복사해 배경 레이어로 만든다. 둘 다 원본을 버리지 않는 쌍으로 낸다.
 * - 낙서 화풍 적용은 서버 처리가 필요해 계획만 세운다. 단가는 호출자가
 *   넘길 때만 총액을 계산하고, 승인 전에는 실행하지 않는다.
 * - 리퀴파이는 기존 변위 엔진(studio-liquify)을 그대로 쓴다.
 */
import {
  applyLiquifyDisplacement,
  buildLiquifyDisplacementField,
  type LiquifyPixelPoint,
} from "../studio-liquify";

export type RegionSelectionShape = "rect" | "lasso" | "brush";

export const REGION_SELECTION_SHAPE_LABELS: Readonly<
  Record<RegionSelectionShape, string>
> = Object.freeze({
  rect: "사각 선택",
  lasso: "올가미 선택",
  brush: "브러시 선택",
});

export interface RegionPoint {
  readonly x: number;
  readonly y: number;
}

export interface RegionMask {
  readonly width: number;
  readonly height: number;
  /** 픽셀당 선택 강도 0..255. */
  readonly alpha: Uint8Array;
  readonly selectedPixels: number;
  readonly coverage: number;
}

function clampSize(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}

function finishMask(width: number, height: number, alpha: Uint8Array): RegionMask {
  let selected = 0;
  for (const value of alpha) if (value > 0) selected += 1;
  const total = width * height;
  return Object.freeze({
    width,
    height,
    alpha,
    selectedPixels: selected,
    coverage: total > 0 ? selected / total : 0,
  });
}

export function rectRegionMask(
  width: number,
  height: number,
  rect: { readonly x: number; readonly y: number; readonly w: number; readonly h: number },
): RegionMask {
  const w = clampSize(width);
  const h = clampSize(height);
  const alpha = new Uint8Array(w * h);
  const x0 = Math.max(0, Math.floor(Math.min(rect.x, rect.x + rect.w)));
  const x1 = Math.min(w, Math.ceil(Math.max(rect.x, rect.x + rect.w)));
  const y0 = Math.max(0, Math.floor(Math.min(rect.y, rect.y + rect.h)));
  const y1 = Math.min(h, Math.ceil(Math.max(rect.y, rect.y + rect.h)));
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) alpha[y * w + x] = 255;
  }
  return finishMask(w, h, alpha);
}

function pointInPolygon(x: number, y: number, polygon: readonly RegionPoint[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const a = polygon[i]!;
    const b = polygon[j]!;
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

export function lassoRegionMask(
  width: number,
  height: number,
  polygon: readonly RegionPoint[],
): RegionMask {
  const w = clampSize(width);
  const h = clampSize(height);
  const alpha = new Uint8Array(w * h);
  if (polygon.length < 3) return finishMask(w, h, alpha);
  const xs = polygon.map((point) => point.x);
  const ys = polygon.map((point) => point.y);
  const x0 = Math.max(0, Math.floor(Math.min(...xs)));
  const x1 = Math.min(w, Math.ceil(Math.max(...xs)));
  const y0 = Math.max(0, Math.floor(Math.min(...ys)));
  const y1 = Math.min(h, Math.ceil(Math.max(...ys)));
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      if (pointInPolygon(x + 0.5, y + 0.5, polygon)) alpha[y * w + x] = 255;
    }
  }
  return finishMask(w, h, alpha);
}

export function brushRegionMask(
  width: number,
  height: number,
  strokes: readonly (readonly RegionPoint[])[],
  radiusPx: number,
): RegionMask {
  const w = clampSize(width);
  const h = clampSize(height);
  const alpha = new Uint8Array(w * h);
  const radius = Number.isFinite(radiusPx) ? Math.max(0, radiusPx) : 0;
  if (radius <= 0) return finishMask(w, h, alpha);
  for (const stroke of strokes) {
    for (const point of stroke) {
      const x0 = Math.max(0, Math.floor(point.x - radius));
      const x1 = Math.min(w, Math.ceil(point.x + radius));
      const y0 = Math.max(0, Math.floor(point.y - radius));
      const y1 = Math.min(h, Math.ceil(point.y + radius));
      for (let y = y0; y < y1; y += 1) {
        for (let x = x0; x < x1; x += 1) {
          const distance = Math.hypot(x + 0.5 - point.x, y + 0.5 - point.y);
          if (distance > radius) continue;
          // 경계는 부드럽게: 중심 255에서 가장자리로 갈수록 옅어진다.
          const strength = Math.round(255 * Math.min(1, (radius - distance) / Math.max(1, radius * 0.25) + 0.25));
          const index = y * w + x;
          if (strength > alpha[index]!) alpha[index] = Math.min(255, strength);
        }
      }
    }
  }
  return finishMask(w, h, alpha);
}

export function invertRegionMask(mask: RegionMask): RegionMask {
  const alpha = new Uint8Array(mask.alpha.length);
  for (let i = 0; i < alpha.length; i += 1) alpha[i] = 255 - mask.alpha[i]!;
  return finishMask(mask.width, mask.height, alpha);
}

export interface RegionLayerPixels {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8ClampedArray;
}

function assertPixels(pixels: RegionLayerPixels, mask: RegionMask): void {
  if (pixels.width !== mask.width || pixels.height !== mask.height
    || pixels.rgba.length !== mask.width * mask.height * 4) {
    throw new Error("영역 마스크와 픽셀 크기가 맞지 않아요.");
  }
}

/** 마스크 강도만큼 알파를 곱한 새 레이어 픽셀. 원본은 건드리지 않는다. */
export function extractRegionLayer(
  pixels: RegionLayerPixels,
  mask: RegionMask,
): RegionLayerPixels {
  assertPixels(pixels, mask);
  const rgba = new Uint8ClampedArray(pixels.rgba.length);
  for (let i = 0; i < mask.alpha.length; i += 1) {
    const strength = mask.alpha[i]! / 255;
    if (strength <= 0) continue;
    const offset = i * 4;
    rgba[offset] = pixels.rgba[offset]!;
    rgba[offset + 1] = pixels.rgba[offset + 1]!;
    rgba[offset + 2] = pixels.rgba[offset + 2]!;
    rgba[offset + 3] = Math.round(pixels.rgba[offset + 3]! * strength);
  }
  return Object.freeze({ width: pixels.width, height: pixels.height, rgba });
}

/** 마스크 영역을 지운 원본. 경계 반투명은 남은 강도만큼 알파를 줄인다. */
export function clearRegionFromSource(
  pixels: RegionLayerPixels,
  mask: RegionMask,
): RegionLayerPixels {
  assertPixels(pixels, mask);
  const rgba = new Uint8ClampedArray(pixels.rgba);
  for (let i = 0; i < mask.alpha.length; i += 1) {
    const strength = mask.alpha[i]! / 255;
    if (strength <= 0) continue;
    const offset = i * 4;
    rgba[offset + 3] = Math.round(pixels.rgba[offset + 3]! * (1 - strength));
    if (rgba[offset + 3] === 0) {
      rgba[offset] = 0;
      rgba[offset + 1] = 0;
      rgba[offset + 2] = 0;
    }
  }
  return Object.freeze({ width: pixels.width, height: pixels.height, rgba });
}

export type RegionSeparateMode = "copy" | "cut" | "object" | "background-only";

export interface RegionSeparation {
  readonly mode: RegionSeparateMode;
  /** 새 레이어로 분리된 픽셀. */
  readonly layer: RegionLayerPixels;
  /** 분리 뒤 원본 자리에 남는 픽셀. copy·background-only는 원본 그대로다. */
  readonly remaining: RegionLayerPixels;
  readonly summaryKo: string;
}

/**
 * 영역 분리 한 번의 결과 쌍.
 * - copy: 선택을 복사, 원본 유지
 * - cut·object: 선택을 잘라 새 레이어로, 원본에는 배경이 남음
 * - background-only: 선택 밖(배경)만 복사해 배경 레이어로, 원본 유지
 */
export function separateRegion(
  pixels: RegionLayerPixels,
  mask: RegionMask,
  mode: RegionSeparateMode,
): RegionSeparation {
  if (mask.selectedPixels === 0) throw new Error("선택된 영역이 없어요. 먼저 영역을 선택해 주세요.");
  if (mode === "background-only") {
    return Object.freeze({
      mode,
      layer: extractRegionLayer(pixels, invertRegionMask(mask)),
      remaining: pixels,
      summaryKo: "배경만 새 레이어로 복사해요. 원본은 그대로 남아요.",
    });
  }
  const layer = extractRegionLayer(pixels, mask);
  if (mode === "copy") {
    return Object.freeze({
      mode,
      layer,
      remaining: pixels,
      summaryKo: "선택 영역을 새 레이어로 복사해요. 원본은 그대로 남아요.",
    });
  }
  return Object.freeze({
    mode,
    layer,
    remaining: clearRegionFromSource(pixels, mask),
    summaryKo: mode === "object"
      ? "개체를 새 레이어로 분리하고 원본에는 배경을 남겨요."
      : "선택 영역을 잘라 새 레이어로 옮겨요.",
  });
}

/* 낙서 화풍 적용 — 서버 처리 계획과 승인 게이트 */

export interface DoodleStylePlan {
  readonly regionPixels: number;
  readonly coverage: number;
  /** 화풍 강도 0..1. */
  readonly strength: number;
  /** 단가가 있을 때만 계산한다. 없으면 null — 견적을 지어내지 않는다. */
  readonly estimatedCredits: number | null;
  readonly requiresApproval: true;
  readonly execution: "server-pending";
  readonly summaryKo: string;
}

export function buildDoodleStylePlan(input: {
  readonly mask: RegionMask;
  readonly strength?: number;
  /** 영역 1건당 크레딧. 없으면 총액을 계산하지 않는다. */
  readonly unitCredit?: number | null;
}): DoodleStylePlan {
  const strength = Number.isFinite(input.strength)
    ? Math.min(1, Math.max(0, input.strength!))
    : 0.6;
  const unit = input.unitCredit != null && Number.isFinite(input.unitCredit) && input.unitCredit > 0
    ? input.unitCredit
    : null;
  return Object.freeze({
    regionPixels: input.mask.selectedPixels,
    coverage: input.mask.coverage,
    strength,
    estimatedCredits: unit === null ? null : Math.ceil(unit * Math.max(0.1, input.mask.coverage)),
    requiresApproval: true,
    execution: "server-pending",
    summaryKo: input.mask.selectedPixels === 0
      ? "적용할 영역을 먼저 선택해 주세요."
      : "낙서 영역에 화풍을 입히는 서버 처리가 필요해요. 승인 전에는 실행하지 않아요.",
  });
}

/* 리퀴파이 — 기존 변위 엔진으로 픽셀을 민다 */

export function liquifyPushRegion(
  pixels: RegionLayerPixels,
  points: readonly LiquifyPixelPoint[],
  radiusPx: number,
  strength: number,
): RegionLayerPixels {
  const field = buildLiquifyDisplacementField(
    points, radiusPx, strength, pixels.width, pixels.height,
  );
  if (!field) return pixels;
  const rgba = new Uint8ClampedArray(pixels.rgba);
  applyLiquifyDisplacement(
    { data: new Uint8ClampedArray(pixels.rgba), width: pixels.width, height: pixels.height },
    { data: rgba, width: pixels.width, height: pixels.height },
    field,
  );
  return Object.freeze({ width: pixels.width, height: pixels.height, rgba });
}
