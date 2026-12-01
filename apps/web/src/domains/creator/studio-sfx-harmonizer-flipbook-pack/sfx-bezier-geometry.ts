/**
 * 3차 베지어 호장(arc-length) 샘플링 · 읽기 방향 정규화 · 변환 AABB · 선분-사각형 교차 기하 엔진.
 */

import type { SfxWritingOrientation } from "./sfx-lexicon-catalog";

export interface Point2D {
  readonly x: number;
  readonly y: number;
}

export interface Rect2D {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface CubicBezierTrajectory {
  readonly p0: Point2D;
  readonly p1: Point2D;
  readonly p2: Point2D;
  readonly p3: Point2D;
}

export interface BezierPathSample {
  readonly index: number;
  readonly arcFraction: number;
  readonly t: number;
  readonly x: number;
  readonly y: number;
  readonly tangentDeg: number;
  readonly normalX: number;
  readonly normalY: number;
}

export interface SampledBezierPathResult {
  readonly ok: boolean;
  readonly totalArcLength: number;
  readonly samples: readonly BezierPathSample[];
  readonly errorCode?: "INVALID_TRAJECTORY" | "INVALID_SAMPLE_COUNT";
}

export const ARC_LUT_STEPS = 128;
export const MIN_CURVE_LENGTH_PX = 1e-3;

export function isPointFinite(point: Point2D | null | undefined): point is Point2D {
  return Boolean(point && Number.isFinite(point.x) && Number.isFinite(point.y));
}

export function isRectValid(rect: Rect2D | null | undefined): rect is Rect2D {
  return Boolean(
    rect &&
      Number.isFinite(rect.x) &&
      Number.isFinite(rect.y) &&
      Number.isFinite(rect.width) &&
      Number.isFinite(rect.height) &&
      rect.width > 0 &&
      rect.height > 0,
  );
}

export function clampFinite(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

/** 각도를 (-180, 180] 구간으로 접어 ±180° 경계 불연속을 제거한다. */
export function wrapAngle180(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  let wrapped = ((deg + 180) % 360 + 360) % 360 - 180;
  if (wrapped === -180) wrapped = 180;
  return wrapped;
}

/** 가로쓰기 접선각을 (-90, 90]으로 접은 뒤 [-45°, 45°]로 안정 클램프한다. */
export function computeHorizontalGlyphRotationDeg(tangentDeg: number): number {
  let folded = wrapAngle180(tangentDeg);
  if (folded > 90) folded -= 180;
  else if (folded <= -90) folded += 180;
  return Number(Math.max(-45, Math.min(45, folded)).toFixed(2));
}

/** 세로쓰기(수직 하향 90° = 정립 0°) 기준 회전을 (-180, 180] 연속 각도로 계산한다. */
export function computeVerticalGlyphRotationDeg(tangentDeg: number): number {
  const deltaFromDownward = wrapAngle180(tangentDeg - 90);
  const damped = Math.max(-22.5, Math.min(22.5, deltaFromDownward * 0.25));
  return Number(damped.toFixed(2));
}

/**
 * 가로쓰기 우→좌 곡선(`p0.x > p3.x`)이나 세로쓰기 하→상 곡선(`p0.y > p3.y`)에서
 * 읽기 순서가 뒤집히지 않도록 제어점 진행 방향을 정방향으로 정렬한다.
 */
export function normalizeReadingTrajectory(
  trajectory: CubicBezierTrajectory,
  orientation: SfxWritingOrientation,
): CubicBezierTrajectory {
  const shouldReverse =
    orientation === "vertical"
      ? trajectory.p0.y > trajectory.p3.y + 1e-3
      : trajectory.p0.x > trajectory.p3.x + 1e-3;
  if (!shouldReverse) return trajectory;
  return {
    p0: trajectory.p3,
    p1: trajectory.p2,
    p2: trajectory.p1,
    p3: trajectory.p0,
  };
}

export function evalCubicPoint(tr: CubicBezierTrajectory, t: number): Point2D {
  const u = 1 - t;
  const u2 = u * u;
  const t2 = t * t;
  const b0 = u2 * u;
  const b1 = 3 * u2 * t;
  const b2 = 3 * u * t2;
  const b3 = t2 * t;
  return {
    x: b0 * tr.p0.x + b1 * tr.p1.x + b2 * tr.p2.x + b3 * tr.p3.x,
    y: b0 * tr.p0.y + b1 * tr.p1.y + b2 * tr.p2.y + b3 * tr.p3.y,
  };
}

function evalCubicDerivative(tr: CubicBezierTrajectory, t: number): Point2D {
  const u = 1 - t;
  return {
    x:
      3 * u * u * (tr.p1.x - tr.p0.x) +
      6 * u * t * (tr.p2.x - tr.p1.x) +
      3 * t * t * (tr.p3.x - tr.p2.x),
    y:
      3 * u * u * (tr.p1.y - tr.p0.y) +
      6 * u * t * (tr.p2.y - tr.p1.y) +
      3 * t * t * (tr.p3.y - tr.p2.y),
  };
}

function evalCubicSecondDerivative(tr: CubicBezierTrajectory, t: number): Point2D {
  const u = 1 - t;
  return {
    x: 6 * u * (tr.p2.x - 2 * tr.p1.x + tr.p0.x) + 6 * t * (tr.p3.x - 2 * tr.p2.x + tr.p1.x),
    y: 6 * u * (tr.p2.y - 2 * tr.p1.y + tr.p0.y) + 6 * t * (tr.p3.y - 2 * tr.p2.y + tr.p1.y),
  };
}

/**
 * 1차 도함수가 0인 첨점·닫힌 루프(p0 == p3)에서도 2차 도함수 및 유한차분으로
 * 반드시 비영(non-zero) 단위 접선 벡터를 복구한다.
 */
function resolveUnitTangent(tr: CubicBezierTrajectory, t: number): Point2D {
  const d1 = evalCubicDerivative(tr, t);
  const len1 = Math.hypot(d1.x, d1.y);
  if (len1 >= 1e-6) return { x: d1.x / len1, y: d1.y / len1 };

  const eps = 1e-3;
  const pPrev = evalCubicPoint(tr, Math.max(0, t - eps));
  const pNext = evalCubicPoint(tr, Math.min(1, t + eps));
  const fdX = pNext.x - pPrev.x;
  const fdY = pNext.y - pPrev.y;
  const fdLen = Math.hypot(fdX, fdY);
  if (fdLen >= 1e-6) return { x: fdX / fdLen, y: fdY / fdLen };

  const d2 = evalCubicSecondDerivative(tr, t);
  const len2 = Math.hypot(d2.x, d2.y);
  if (len2 >= 1e-6) return { x: d2.x / len2, y: d2.y / len2 };

  const chordX = tr.p3.x - tr.p0.x;
  const chordY = tr.p3.y - tr.p0.y;
  const chordLen = Math.hypot(chordX, chordY);
  if (chordLen >= 1e-6) return { x: chordX / chordLen, y: chordY / chordLen };

  return { x: 1, y: 0 };
}

/**
 * 3차 베지어 궤적을 호장(arc-length) 기준으로 균등 매개변수화해 지정 개수(또는 지정 호장 비율)로 샘플링한다.
 */
export function sampleCubicBezierPath(
  trajectory: CubicBezierTrajectory,
  sampleCount: number,
  options?: { readonly marginFraction?: number; readonly arcFractions?: readonly number[] },
): SampledBezierPathResult {
  if (
    !isPointFinite(trajectory.p0) ||
    !isPointFinite(trajectory.p1) ||
    !isPointFinite(trajectory.p2) ||
    !isPointFinite(trajectory.p3)
  ) {
    return { ok: false, totalArcLength: 0, samples: [], errorCode: "INVALID_TRAJECTORY" };
  }
  if (!Number.isInteger(sampleCount) || sampleCount < 1 || sampleCount > 256) {
    return { ok: false, totalArcLength: 0, samples: [], errorCode: "INVALID_SAMPLE_COUNT" };
  }

  const cumulative = new Float64Array(ARC_LUT_STEPS + 1);
  let prev = evalCubicPoint(trajectory, 0);
  for (let i = 1; i <= ARC_LUT_STEPS; i += 1) {
    const pt = evalCubicPoint(trajectory, i / ARC_LUT_STEPS);
    cumulative[i] = cumulative[i - 1] + Math.hypot(pt.x - prev.x, pt.y - prev.y);
    prev = pt;
  }

  const totalArcLength = cumulative[ARC_LUT_STEPS];
  if (!Number.isFinite(totalArcLength) || totalArcLength < MIN_CURVE_LENGTH_PX) {
    return { ok: false, totalArcLength: 0, samples: [], errorCode: "INVALID_TRAJECTORY" };
  }

  const margin = clampFinite(
    options?.marginFraction ?? (sampleCount === 1 ? 0.5 : 0.08),
    0,
    0.45,
    0.08,
  );
  const customFractions = options?.arcFractions;
  const samples: BezierPathSample[] = [];

  for (let index = 0; index < sampleCount; index += 1) {
    const rawFrac =
      customFractions && customFractions.length === sampleCount
        ? clampFinite(customFractions[index], 0, 1, 0.5)
        : sampleCount === 1
          ? 0.5
          : margin + (index / (sampleCount - 1)) * (1 - margin * 2);
    const targetDist = rawFrac * totalArcLength;

    let lo = 0;
    let hi = ARC_LUT_STEPS;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (cumulative[mid] < targetDist) lo = mid + 1;
      else hi = mid;
    }

    const segIdx = Math.max(1, lo);
    const span = cumulative[segIdx] - cumulative[segIdx - 1];
    const localAlpha = span > 1e-9 ? (targetDist - cumulative[segIdx - 1]) / span : 0;
    const t = Math.min(1, Math.max(0, (segIdx - 1 + localAlpha) / ARC_LUT_STEPS));

    const pt = evalCubicPoint(trajectory, t);
    const tangent = resolveUnitTangent(trajectory, t);

    samples.push({
      index,
      arcFraction: Number(rawFrac.toFixed(4)),
      t: Number(t.toFixed(5)),
      x: Number(pt.x.toFixed(2)),
      y: Number(pt.y.toFixed(2)),
      tangentDeg: Number(((Math.atan2(tangent.y, tangent.x) * 180) / Math.PI).toFixed(2)),
      normalX: Number((-tangent.y).toFixed(4)),
      normalY: Number(tangent.x.toFixed(4)),
    });
  }

  return { ok: true, totalArcLength: Number(totalArcLength.toFixed(2)), samples };
}

/**
 * 글리프 중심 `(cx, cy)`에 `translate(cx cy) rotate(rotationDeg) skewX(slantDeg)` 변환을 적용한
 * 4꼭짓점 AABB에 `strokeWidthPx / 2` 외곽선 팽창을 더한 정확한 충돌 경계 상자를 계산한다.
 */
export function computeTransformedGlyphAabb(params: {
  readonly cx: number;
  readonly cy: number;
  readonly width: number;
  readonly height: number;
  readonly rotationDeg: number;
  readonly slantDeg: number;
  readonly strokeWidthPx: number;
}): Rect2D {
  const halfW = params.width / 2;
  const halfH = params.height / 2;
  const radRot = (params.rotationDeg * Math.PI) / 180;
  const cosR = Math.cos(radRot);
  const sinR = Math.sin(radRot);
  const tanSkew = Math.tan((params.slantDeg * Math.PI) / 180);
  const strokePad = Math.max(0, params.strokeWidthPx) / 2;

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  const corners: readonly [number, number][] = [
    [-halfW, -halfH],
    [halfW, -halfH],
    [halfW, halfH],
    [-halfW, halfH],
  ];

  for (const [lx, ly] of corners) {
    // SVG transform="translate(cx cy) rotate(r) skewX(s)" 순서: 먼저 skewX, 다음 rotate, 마지막 translate.
    const sx = lx + ly * tanSkew;
    const sy = ly;
    const wx = params.cx + sx * cosR - sy * sinR;
    const wy = params.cy + sx * sinR + sy * cosR;
    if (wx < minX) minX = wx;
    if (wy < minY) minY = wy;
    if (wx > maxX) maxX = wx;
    if (wy > maxY) maxY = wy;
  }

  const x = minX - strokePad;
  const y = minY - strokePad;
  const width = maxX - minX + strokePad * 2;
  const height = maxY - minY + strokePad * 2;

  return {
    x: Number(x.toFixed(2)),
    y: Number(y.toFixed(2)),
    width: Number(Math.max(0, width).toFixed(2)),
    height: Number(Math.max(0, height).toFixed(2)),
  };
}

export function rectsOverlap(a: Rect2D, b: Rect2D, clearancePx: number): boolean {
  return (
    a.x < b.x + b.width + clearancePx &&
    a.x + a.width + clearancePx > b.x &&
    a.y < b.y + b.height + clearancePx &&
    a.y + a.height + clearancePx > b.y
  );
}

/**
 * Liang-Barsky 슬랩 검사로 선분(a→b)이 clearancePx만큼 확장된 사각형(rect)과 교차하는지 판정한다.
 */
export function segmentIntersectsRect(
  a: Point2D,
  b: Point2D,
  rect: Rect2D,
  clearancePx: number,
): boolean {
  const minX = rect.x - clearancePx;
  const maxX = rect.x + rect.width + clearancePx;
  const minY = rect.y - clearancePx;
  const maxY = rect.y + rect.height + clearancePx;

  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let tMin = 0;
  let tMax = 1;

  const axes: readonly [number, number, number, number][] = [
    [dx, a.x, minX, maxX],
    [dy, a.y, minY, maxY],
  ];

  for (const [delta, start, lo, hi] of axes) {
    if (Math.abs(delta) < 1e-9) {
      if (start < lo || start > hi) return false;
    } else {
      let t1 = (lo - start) / delta;
      let t2 = (hi - start) / delta;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) return false;
    }
  }
  return true;
}

export function rectContainedIn(inner: Rect2D, outer: Rect2D): boolean {
  return (
    inner.x >= outer.x - 0.5 &&
    inner.y >= outer.y - 0.5 &&
    inner.x + inner.width <= outer.x + outer.width + 0.5 &&
    inner.y + inner.height <= outer.y + outer.height + 0.5
  );
}

export function computeUnionBounds(rects: readonly Rect2D[]): Rect2D {
  if (rects.length === 0) return { x: 0, y: 0, width: 0, height: 0 };
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const r of rects) {
    if (r.x < minX) minX = r.x;
    if (r.y < minY) minY = r.y;
    if (r.x + r.width > maxX) maxX = r.x + r.width;
    if (r.y + r.height > maxY) maxY = r.y + r.height;
  }
  return {
    x: Number(minX.toFixed(2)),
    y: Number(minY.toFixed(2)),
    width: Number(Math.max(0, maxX - minX).toFixed(2)),
    height: Number(Math.max(0, maxY - minY).toFixed(2)),
  };
}
