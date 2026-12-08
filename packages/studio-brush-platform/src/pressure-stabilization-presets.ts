import { applyStabilizer } from "./stabilizer";

import type { ModeledSampleIR, StabilizerGraphIR } from "@toonstudio/studio-project-model";

/**
 * 웹툰 잉크 펜·지우개용 선 보정(0~100%) 및 4종 필압 곡선 프리셋 처리기.
 *
 * - 선 보정 `0%`: 원본 통과 (`none`, strength = 0)
 * - 선 보정 `1~60%`: 반응성이 빠른 지수 이동 평균(`ema`) + 끝점 테일 수렴
 * - 선 보정 `61~100%`: 장거리 펜선에 적합한 임계 감쇠 스프링(`spring`) + 끝점 테일 수렴
 * - 필압 곡선 프리셋 1~4: 3차 베지어 단조 응답 LUT로 필압 두께 조절(`pressureAffectsThickness`) 계산
 */

export const INK_PRESSURE_CURVE_IDS = ["curve-1", "curve-2", "curve-3", "curve-4"] as const;
export type InkPressureCurveId = (typeof INK_PRESSURE_CURVE_IDS)[number];

export interface InkPressureCurvePreset {
  readonly id: InkPressureCurveId;
  readonly index: 1 | 2 | 3 | 4;
  readonly labelKo: string;
  readonly labelEn: string;
  /** Cubic Bezier control points (0,0) -> (p1x,p1y) -> (p2x,p2y) -> (1,1) */
  readonly controlPoints: readonly [number, number, number, number];
  /** 17-tap uniform LUT [0..1] -> [0..1] */
  readonly lut: readonly number[];
}

function evalCubicBezier1D(t: number, p1: number, p2: number): number {
  const u = 1 - t;
  return 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t;
}

function sampleBezierYAtX(x: number, p1x: number, p1y: number, p2x: number, p2y: number): number {
  const target = Math.min(1, Math.max(0, x));
  if (target <= 0) return 0;
  if (target >= 1) return 1;
  let lo = 0;
  let hi = 1;
  let mid = target;
  for (let iter = 0; iter < 18; iter += 1) {
    mid = (lo + hi) * 0.5;
    const estX = evalCubicBezier1D(mid, p1x, p2x);
    if (estX < target) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return Math.min(1, Math.max(0, evalCubicBezier1D(mid, p1y, p2y)));
}

function buildLut(p1x: number, p1y: number, p2x: number, p2y: number, taps = 17): readonly number[] {
  const out: number[] = [];
  for (let i = 0; i < taps; i += 1) {
    const x = i / (taps - 1);
    out.push(Number(sampleBezierYAtX(x, p1x, p1y, p2x, p2y).toFixed(4)));
  }
  return Object.freeze(out);
}

export const INK_PRESSURE_CURVE_PRESETS: readonly InkPressureCurvePreset[] = Object.freeze([
  {
    id: "curve-1",
    index: 1,
    labelKo: "필압 곡선 1 · 표준 선형",
    labelEn: "Pressure curve 1 · Linear",
    controlPoints: [0.33, 0.33, 0.67, 0.67],
    lut: buildLut(0.33, 0.33, 0.67, 0.67),
  },
  {
    id: "curve-2",
    index: 2,
    labelKo: "필압 곡선 2 · 부드러운 잉크",
    labelEn: "Pressure curve 2 · Soft ink",
    controlPoints: [0.22, 0.56, 0.58, 0.9],
    lut: buildLut(0.22, 0.56, 0.58, 0.9),
  },
  {
    id: "curve-3",
    index: 3,
    labelKo: "필압 곡선 3 · 탄력 G펜",
    labelEn: "Pressure curve 3 · Crisp G-pen",
    controlPoints: [0.46, 0.12, 0.72, 0.88],
    lut: buildLut(0.46, 0.12, 0.72, 0.88),
  },
  {
    id: "curve-4",
    index: 4,
    labelKo: "필압 곡선 4 · 강한 필압 테이퍼",
    labelEn: "Pressure curve 4 · Heavy taper",
    controlPoints: [0.62, 0.08, 0.86, 0.52],
    lut: buildLut(0.62, 0.08, 0.86, 0.52),
  },
]);

export function getInkPressureCurvePreset(id: InkPressureCurveId): InkPressureCurvePreset {
  const preset = INK_PRESSURE_CURVE_PRESETS.find((item) => item.id === id) ?? INK_PRESSURE_CURVE_PRESETS[0];
  if (!preset) throw new Error("필압 곡선 프리셋을 찾을 수 없어요.");
  return preset;
}

/**
 * 0~100% 선 보정 퍼센트를 `StabilizerGraphIR` 설정으로 변환한다.
 */
export function stabilizationPercentToGraphConfig(percent: number): StabilizerGraphIR {
  const clampedPct = Number.isFinite(percent)
    ? Math.min(100, Math.max(0, Math.round(percent)))
    : 35;
  if (clampedPct === 0) {
    return { kind: "none", strength: 0, predictionMs: 0 };
  }
  const strength = Number((clampedPct / 100).toFixed(3));
  return {
    kind: clampedPct >= 61 ? "spring" : "ema",
    strength,
    predictionMs: 0,
  };
}

/**
 * 원시 필압(`0..1`)과 프리셋 곡선, 기본 브러시 크기(`px`), 필압 두께 활성 여부로 실제 스탬프 반경/두께(`px`)를 계산한다.
 */
export function evaluatePressureStrokeWidthPx(input: {
  readonly baseSizePx: number;
  readonly rawPressure: number;
  readonly pressureAffectsThickness: boolean;
  readonly curveId: InkPressureCurveId;
  readonly minWidthRatio?: number;
}): number {
  const cleanSize = Number.isFinite(input.baseSizePx)
    ? Math.min(256, Math.max(1, input.baseSizePx))
    : 12;
  if (!input.pressureAffectsThickness) {
    return cleanSize;
  }
  const preset = getInkPressureCurvePreset(input.curveId);
  const p = Number.isFinite(input.rawPressure)
    ? Math.min(1, Math.max(0, input.rawPressure))
    : 0.5;
  const [p1x, p1y, p2x, p2y] = preset.controlPoints;
  const mapped = sampleBezierYAtX(p, p1x, p1y, p2x, p2y);
  const ratio = input.minWidthRatio ?? 0.18;
  const minRatio = Number.isFinite(ratio) ? Math.min(0.95, Math.max(0.08, ratio)) : 0.18;
  return Number((cleanSize * (minRatio + (1 - minRatio) * mapped)).toFixed(3));
}

export interface SimplePointerStrokePoint {
  readonly x: number;
  readonly y: number;
  readonly pressure: number;
  readonly tMs: number;
}

export interface StabilizedInkStrokeSegmentPoint extends SimplePointerStrokePoint {
  readonly widthPx: number;
}

/**
 * 포인터 샘플 시퀀스에 선 보정(0~100%)과 필압 곡선 프리셋을 한 번에 적용해
 * 시작점·끝점 드리프트가 없는 렌더링용 획 좌표·두께 배열을 생성한다.
 */
export function processStabilizedInkStroke(
  rawPoints: readonly SimplePointerStrokePoint[],
  options: {
    readonly baseSizePx: number;
    readonly stabilizationPercent: number;
    readonly pressureAffectsThickness: boolean;
    readonly curveId: InkPressureCurveId;
  },
): StabilizedInkStrokeSegmentPoint[] {
  if (rawPoints.length === 0) return [];
  const valid = rawPoints.filter((point) => Number.isFinite(point.x)
    && Number.isFinite(point.y) && Number.isFinite(point.tMs));
  const modeled: ModeledSampleIR[] = valid.map((pt, index) => ({
    x: pt.x,
    y: pt.y,
    tMs: pt.tMs,
    pressure: Math.min(1, Math.max(0, Number.isFinite(pt.pressure) ? pt.pressure : 0.5)),
    velocity: 0,
    altitudeDeg: 90,
    azimuthDeg: 0,
    source: "coalesced",
    sourceSampleIndex: index,
  }));

  const config = stabilizationPercentToGraphConfig(options.stabilizationPercent);
  const stabilized = applyStabilizer(modeled, config);

  return stabilized.map((sample) => ({
    x: sample.x,
    y: sample.y,
    tMs: sample.tMs,
    pressure: sample.pressure,
    widthPx: evaluatePressureStrokeWidthPx({
      baseSizePx: options.baseSizePx,
      rawPressure: sample.pressure,
      pressureAffectsThickness: options.pressureAffectsThickness,
      curveId: options.curveId,
    }),
  }));
}
