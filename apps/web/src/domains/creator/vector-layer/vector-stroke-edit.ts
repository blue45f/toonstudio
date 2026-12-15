/**
 * 벡터 스트로크 사후 편집 (T2). 모두 순수 함수이며 원본을 변경하지 않는다.
 *
 * 1. 선 굵기 일괄 조정: 선택/레이어 전체 스트로크의 폭 프로파일 스케일 (0.1x~5x)
 * 2. 브러시 모양 교체: 둥근/납작/캘리그래피 팁 프로파일 프리셋 적용
 * 3. 벡터 지우개: 지우개 스트로크와 교차·접촉한 스트로크 전체 삭제
 */

import {
  eraseVectorPolylinesAtIntersections,
  type PolylineIntersectionRecord,
  type VectorEraserInput,
  type VectorIntersectionEraserOptions,
  type VectorPolylinePoint,
  type VectorPolylineStroke,
} from "../drawing/colordrop-quickshape/studio-vector-intersection-eraser";
import {
  clampVectorWidthScale,
  VECTOR_STROKE_MIN_WIDTH_PX,
  type VectorBrushShapeId,
  type VectorPoint2D,
  type VectorStroke,
} from "./vector-layer-model";
import { vectorStrokeAnchorAngles } from "./vector-stroke-path";

function finiteNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/* ------------------------------------------------------------------ */
/* 1. 선 굵기 일괄 조정                                                  */
/* ------------------------------------------------------------------ */

export interface ScaleVectorStrokeWidthsOptions {
  /** 지정하면 해당 id의 스트로크만 조정한다. 생략하면 전체. */
  readonly strokeIds?: readonly string[];
}

/**
 * 스트로크 폭 프로파일에 배율을 곱한다. 배율은 0.1~5로 클램프되며,
 * 결과 폭은 VECTOR_STROKE_MIN_WIDTH_PX 하한을 강제한다.
 */
export function scaleVectorStrokeWidths(
  strokes: readonly VectorStroke[],
  scale: number,
  options: ScaleVectorStrokeWidthsOptions = {}
): VectorStroke[] {
  const clampedScale = clampVectorWidthScale(scale);
  const scope =
    options.strokeIds && options.strokeIds.length > 0
      ? new Set(options.strokeIds)
      : null;
  return strokes.map((stroke) => {
    if (scope && !scope.has(stroke.id)) return stroke;
    return {
      ...stroke,
      widths: stroke.widths.map((width) =>
        Math.max(
          VECTOR_STROKE_MIN_WIDTH_PX,
          finiteNumber(width, 1) * clampedScale
        )
      ),
    };
  });
}

/* ------------------------------------------------------------------ */
/* 2. 브러시 모양 교체                                                  */
/* ------------------------------------------------------------------ */

export interface ReplaceVectorBrushShapeOptions {
  /** 캘리그래피 펜촉 각도(도). 기본 45. */
  readonly nibAngleDegrees?: number;
}

/**
 * 스트로크의 브러시 팁 프로파일을 교체한다.
 *
 * 프리셋은 "현재" 폭 프로파일에 상대 배율을 곱하는 방식이다(CSP의 브러시 팁
 * 교체와 동일한 멘탈 모델). 같은 프리셋을 반복 적용하면 효과가 누적되므로,
 * 되돌리려면 교체 전 스냅샷을 보관해야 한다.
 *
 * - round: 프로파일을 그대로 두고 모양 id만 교체한다(균일 팁).
 * - flat: 양 끝이 가늘어지는 치즐형 배율 `0.55 + 0.45·sin(π·t)` 적용.
 * - calligraphy: 펜촉 각도 대비 진행 방향에 따라
 *   `0.35 + 0.65·|sin(진행각 − 펜촉각)|` 배율 적용.
 */
export function replaceVectorBrushShape(
  stroke: VectorStroke,
  shapeId: VectorBrushShapeId,
  options: ReplaceVectorBrushShapeOptions = {}
): VectorStroke {
  if (shapeId === "round") {
    return { ...stroke, brushShapeId: shapeId };
  }
  if (shapeId === "flat") {
    const anchorCount = stroke.widths.length;
    const widths = stroke.widths.map((width, index) => {
      const t = anchorCount > 1 ? index / (anchorCount - 1) : 0;
      const factor = 0.55 + 0.45 * Math.sin(Math.PI * t);
      return Math.max(
        VECTOR_STROKE_MIN_WIDTH_PX,
        finiteNumber(width, 1) * factor
      );
    });
    return { ...stroke, brushShapeId: shapeId, widths };
  }
  const nibAngle =
    (finiteNumber(options.nibAngleDegrees, 45) * Math.PI) / 180;
  const angles = vectorStrokeAnchorAngles(stroke);
  const widths = stroke.widths.map((width, index) => {
    const angle = angles[index] ?? 0;
    const factor = 0.35 + 0.65 * Math.abs(Math.sin(angle - nibAngle));
    return Math.max(
      VECTOR_STROKE_MIN_WIDTH_PX,
      finiteNumber(width, 1) * factor
    );
  });
  return { ...stroke, brushShapeId: shapeId, widths };
}

/* ------------------------------------------------------------------ */
/* 3. 벡터 지우개 (선분 교차 판정)                                       */
/* ------------------------------------------------------------------ */

function orientation(
  a: VectorPoint2D,
  b: VectorPoint2D,
  c: VectorPoint2D
): number {
  const value =
    (b.y - a.y) * (c.x - b.x) - (b.x - a.x) * (c.y - b.y);
  if (Math.abs(value) < 1e-9) return 0;
  return value > 0 ? 1 : 2;
}

function onSegment(
  a: VectorPoint2D,
  point: VectorPoint2D,
  b: VectorPoint2D
): boolean {
  return (
    point.x <= Math.max(a.x, b.x) + 1e-9
    && point.x >= Math.min(a.x, b.x) - 1e-9
    && point.y <= Math.max(a.y, b.y) + 1e-9
    && point.y >= Math.min(a.y, b.y) - 1e-9
  );
}

/**
 * 두 선분의 교차 판정. 끝점 접촉과 동일선상 겹침도 교차로 본다.
 * (벡터 지우개가 "스치기만 해도" 지워지는 CSP 동작과 일치)
 */
export function segmentsIntersect(
  a1: VectorPoint2D,
  a2: VectorPoint2D,
  b1: VectorPoint2D,
  b2: VectorPoint2D
): boolean {
  const o1 = orientation(a1, a2, b1);
  const o2 = orientation(a1, a2, b2);
  const o3 = orientation(b1, b2, a1);
  const o4 = orientation(b1, b2, a2);
  if (o1 !== o2 && o3 !== o4) return true;
  if (o1 === 0 && onSegment(a1, b1, a2)) return true;
  if (o2 === 0 && onSegment(a1, b2, a2)) return true;
  if (o3 === 0 && onSegment(b1, a1, b2)) return true;
  if (o4 === 0 && onSegment(b1, a2, b2)) return true;
  return false;
}

/** 점 p와 선분 ab 사이의 최단 거리. */
export function pointToSegmentDistance(
  p: VectorPoint2D,
  a: VectorPoint2D,
  b: VectorPoint2D
): number {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const lengthSquared = abx * abx + aby * aby;
  if (lengthSquared < 1e-12) {
    return Math.hypot(p.x - a.x, p.y - a.y);
  }
  const t = Math.min(
    1,
    Math.max(0, ((p.x - a.x) * abx + (p.y - a.y) * aby) / lengthSquared)
  );
  return Math.hypot(p.x - (a.x + abx * t), p.y - (a.y + aby * t));
}

/**
 * 마우스·트랙패드 등 필압이 0.0으로 들어오는 포인터에서 벡터 지우개 교차점 판정 반경이
 * 0px로 붕괴하지 않도록 보장하는 화면 기준 최소 반경(px)과 줌 하한.
 */
export const VECTOR_ERASER_MIN_SCREEN_RADIUS_PX = 3;
export const VECTOR_ERASER_MIN_ZOOM = 0.05;

export interface VectorEraserRadiusFloorOptions {
  /** 현재 뷰포트 줌 배율(기본 1). 0.05 미만은 0.05로 클램프된다. */
  readonly zoom?: number;
  /** 포인터 필압(0..1). 마우스/트랙패드 0.0 입력에서도 최소 반경 하한을 강제한다. */
  readonly pressure?: number;
}

/**
 * 벡터 지우개 교차·접촉 판정에 사용하는 유효 반경(캔버스 좌표 px)을 계산한다.
 * 필압이 0.0이거나 계산 반경이 0px로 수렴하더라도
 * `Math.max(computedRadius, 3 / Math.max(zoom, 0.05))` 하한을 보장한다.
 */
export function resolveVectorEraserHitRadius(
  baseRadiusPx: number,
  options: VectorEraserRadiusFloorOptions = {},
): number {
  const safeBase = Math.max(0, finiteNumber(baseRadiusPx, 0));
  const effectivePressure =
    options.pressure !== undefined
      ? Math.min(1, Math.max(0, finiteNumber(options.pressure, 1)))
      : 1;
  const computedRadius = safeBase * effectivePressure;
  const zoom = finiteNumber(options.zoom, 1);
  return Math.max(
    computedRadius,
    VECTOR_ERASER_MIN_SCREEN_RADIUS_PX / Math.max(zoom, VECTOR_ERASER_MIN_ZOOM),
  );
}

/**
 * 지우개 폴리라인이 스트로크 중심선과 교차하는지 판정한다.
 * 중심선 교차(끝점 접촉 포함) 또는 지우개 반경+스트로크 반경 이내 접촉이면 true.
 */
export function vectorEraserHitsStroke(
  strokeSamples: readonly VectorPoint2D[],
  strokeWidths: readonly number[],
  eraserPoints: readonly VectorPoint2D[],
  eraserWidth: number,
  options: VectorEraserRadiusFloorOptions = {}
): boolean {
  if (strokeSamples.length === 0 || eraserPoints.length === 0) return false;
  const eraserRadius = resolveVectorEraserHitRadius(
    Math.max(0, finiteNumber(eraserWidth, 0)) / 2,
    options,
  );
  const eraserSegments: Array<readonly [VectorPoint2D, VectorPoint2D]> = [];
  if (eraserPoints.length === 1) {
    const point = eraserPoints[0]!;
    eraserSegments.push([point, point]);
  } else {
    for (let index = 0; index < eraserPoints.length - 1; index += 1) {
      eraserSegments.push([eraserPoints[index]!, eraserPoints[index + 1]!]);
    }
  }
  const strokeSegments: Array<{
    readonly a: VectorPoint2D;
    readonly b: VectorPoint2D;
    readonly width: number;
  }> = [];
  for (let index = 0; index < strokeSamples.length - 1; index += 1) {
    strokeSegments.push({
      a: strokeSamples[index]!,
      b: strokeSamples[index + 1]!,
      width: Math.max(
        strokeWidths[index] ?? 0,
        strokeWidths[index + 1] ?? 0,
        VECTOR_STROKE_MIN_WIDTH_PX
      ),
    });
  }
  if (strokeSegments.length === 0 && strokeSamples.length === 1) {
    // 점 스트로크: 중심이 지우개 반경+자신 반경 안에 들어가면 접촉.
    const center = strokeSamples[0]!;
    const radius = (strokeWidths[0] ?? 0) / 2;
    return eraserSegments.some(
      ([a, b]) => pointToSegmentDistance(center, a, b) <= eraserRadius + radius
    );
  }
  return strokeSegments.some((strokeSegment) =>
    eraserSegments.some(([ea, eb]) => {
      if (segmentsIntersect(strokeSegment.a, strokeSegment.b, ea, eb)) {
        return true;
      }
      const touchDistance =
        eraserRadius + strokeSegment.width / 2 + 1;
      return (
        pointToSegmentDistance(strokeSegment.a, ea, eb) <= touchDistance
        || pointToSegmentDistance(strokeSegment.b, ea, eb) <= touchDistance
        || pointToSegmentDistance(ea, strokeSegment.a, strokeSegment.b)
          <= touchDistance
        || pointToSegmentDistance(eb, strokeSegment.a, strokeSegment.b)
          <= touchDistance
      );
    })
  );
}

export interface EraseVectorStrokesResult {
  /** 지우개를 피한 스트로크. */
  readonly kept: VectorStroke[];
  /** 지우개와 교차·접촉해 삭제된 스트로크. */
  readonly removed: VectorStroke[];
}

export interface EraseVectorStrokesOptions extends VectorEraserRadiusFloorOptions {
  /** 패스 샘플링 밀도(세그먼트당). 기본 8. */
  readonly samplesPerSegment?: number;
}

/**
 * 벡터 지우개: 지우개 스트로크와 교차하거나 접촉한 벡터 스트로크 전체를 삭제한다.
 * 선을 "조각"내지 않고 획 단위로 삭제하는 CSP 벡터 지우개 기본 동작이다.
 */
export function eraseVectorStrokes(
  strokes: readonly VectorStroke[],
  eraserPoints: readonly VectorPoint2D[],
  eraserWidth: number,
  options: EraseVectorStrokesOptions = {}
): EraseVectorStrokesResult {
  const kept: VectorStroke[] = [];
  const removed: VectorStroke[] = [];
  const perSegment = Math.max(
    1,
    Math.floor(finiteNumber(options.samplesPerSegment, 8))
  );
  for (const stroke of strokes) {
    // 앵커 자체로 폴리라인을 만들되, 곡선 구간은 세그먼트당 샘플로 보강한다.
    const samples: VectorPoint2D[] = [];
    const widths: number[] = [];
    stroke.segments.forEach((segment, segmentIndex) => {
      const widthStart = stroke.widths[segmentIndex] ?? 1;
      const widthEnd = stroke.widths[segmentIndex + 1] ?? widthStart;
      for (let step = 0; step < perSegment; step += 1) {
        const t = step / perSegment;
        const mt = 1 - t;
        samples.push({
          x:
            mt * mt * mt * segment.p0.x
            + 3 * mt * mt * t * segment.p1.x
            + 3 * mt * t * t * segment.p2.x
            + t * t * t * segment.p3.x,
          y:
            mt * mt * mt * segment.p0.y
            + 3 * mt * mt * t * segment.p1.y
            + 3 * mt * t * t * segment.p2.y
            + t * t * t * segment.p3.y,
        });
        widths.push(widthStart + (widthEnd - widthStart) * t);
      }
    });
    const lastSegment = stroke.segments[stroke.segments.length - 1];
    if (lastSegment) {
      samples.push({ x: lastSegment.p3.x, y: lastSegment.p3.y });
      widths.push(stroke.widths[stroke.widths.length - 1] ?? 1);
    }
    const hit = vectorEraserHitsStroke(
      samples,
      widths,
      eraserPoints,
      eraserWidth,
      { zoom: options.zoom, pressure: options.pressure },
    );
    if (hit) removed.push(stroke);
    else kept.push(stroke);
  }
  return { kept, removed };
}

/* ------------------------------------------------------------------ */
/* 4. 선 폭 프로파일 스무딩 및 제어점 단순화 (CSP 선 수정 도구)            */
/* ------------------------------------------------------------------ */

/**
 * 앵커별 선 굵기(widths)에 3점 이항 라플라시안 스무딩(0.25, 0.5, 0.25)을 적용해
 * 스타일러스 필압 노이즈로 인한 급격한 굵기 변동을 매끄럽게 정돈한다.
 */
export function smoothVectorStrokeWidths(
  stroke: VectorStroke,
  passes = 2
): VectorStroke {
  const safePasses = Math.max(0, Math.min(16, Math.floor(finiteNumber(passes, 2))));
  if (safePasses === 0 || stroke.widths.length < 3) {
    return { ...stroke, widths: [...stroke.widths] };
  }
  let current = stroke.widths.map((w) =>
    Math.max(VECTOR_STROKE_MIN_WIDTH_PX, finiteNumber(w, 1))
  );
  for (let pass = 0; pass < safePasses; pass += 1) {
    const next = [...current];
    for (let i = 1; i < current.length - 1; i += 1) {
      const smoothed =
        0.25 * current[i - 1]! + 0.5 * current[i]! + 0.25 * current[i + 1]!;
      next[i] = Math.max(VECTOR_STROKE_MIN_WIDTH_PX, smoothed);
    }
    current = next;
  }
  return {
    ...stroke,
    widths: current,
  };
}

function rdpAnchorIndices(
  points: readonly VectorPoint2D[],
  epsilon: number
): number[] {
  if (points.length <= 2) {
    return points.map((_, i) => i);
  }
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;

  const stack: Array<readonly [number, number]> = [[0, points.length - 1]];
  while (stack.length > 0) {
    const [startIdx, endIdx] = stack.pop()!;
    if (endIdx - startIdx <= 1) continue;
    const a = points[startIdx]!;
    const b = points[endIdx]!;
    let maxDist = -1;
    let splitIdx = -1;
    for (let i = startIdx + 1; i < endIdx; i += 1) {
      const d = pointToSegmentDistance(points[i]!, a, b);
      if (d > maxDist) {
        maxDist = d;
        splitIdx = i;
      }
    }
    if (maxDist > epsilon && splitIdx !== -1) {
      keep[splitIdx] = 1;
      stack.push([startIdx, splitIdx], [splitIdx, endIdx]);
    }
  }

  const indices: number[] = [];
  for (let i = 0; i < points.length; i += 1) {
    if (keep[i] === 1) indices.push(i);
  }
  return indices;
}

/**
 * 클립스튜디오 '벡터선 단순화(Simplify Vector Line)' 도구와 동일하게
 * Ramer–Douglas–Peucker 알고리즘으로 불필요한 중간 앵커를 제거하고
 * Catmull-Rom 3차 베지어 곡선을 재구성한다.
 */
export function simplifyVectorStrokeAnchors(
  stroke: VectorStroke,
  epsilonPx = 1.5
): VectorStroke {
  const safeEps = Math.max(0, finiteNumber(epsilonPx, 1.5));
  if (stroke.segments.length <= 1 || safeEps <= 0) {
    return stroke;
  }

  const anchors: VectorPoint2D[] = [];
  stroke.segments.forEach((seg, idx) => {
    if (idx === 0) anchors.push(seg.p0);
    anchors.push(seg.p3);
  });

  const keptIndices = rdpAnchorIndices(anchors, safeEps);
  if (keptIndices.length >= anchors.length) {
    return stroke;
  }

  const keptAnchors = keptIndices.map((idx) => anchors[idx]!);
  const keptWidths = keptIndices.map((idx) =>
    Math.max(VECTOR_STROKE_MIN_WIDTH_PX, finiteNumber(stroke.widths[idx], 1))
  );

  const newSegments = [];
  for (let i = 0; i < keptAnchors.length - 1; i += 1) {
    const pPrev = keptAnchors[Math.max(0, i - 1)]!;
    const pCurr = keptAnchors[i]!;
    const pNext = keptAnchors[i + 1]!;
    const pAfter = keptAnchors[Math.min(keptAnchors.length - 1, i + 2)]!;
    newSegments.push({
      p0: { x: pCurr.x, y: pCurr.y },
      p1: {
        x: pCurr.x + (pNext.x - pPrev.x) / 6,
        y: pCurr.y + (pNext.y - pPrev.y) / 6,
      },
      p2: {
        x: pNext.x - (pAfter.x - pCurr.x) / 6,
        y: pNext.y - (pAfter.y - pCurr.y) / 6,
      },
      p3: { x: pNext.x, y: pNext.y },
    });
  }

  return {
    ...stroke,
    segments: newSegments,
    widths: keptWidths,
  };
}

/* ------------------------------------------------------------------ */
/* 5. 클린룸 벡터 교차점 지우개 (CSP '교차점까지 지우기' 진입점 연결)         */
/* ------------------------------------------------------------------ */

export interface VectorStrokeIntersectionEraseResult {
  readonly strokes: readonly VectorStroke[];
  readonly removedStrokeIds: readonly string[];
  readonly intersections: readonly PolylineIntersectionRecord[];
  readonly erasedSpanCount: number;
  readonly splitStrokeCount: number;
}

function polylinePointsToVectorStroke(
  template: VectorStroke,
  id: string,
  points: readonly VectorPolylinePoint[],
): VectorStroke {
  const widths = points.map((pt) =>
    Math.max(VECTOR_STROKE_MIN_WIDTH_PX, finiteNumber(pt.width, 1)),
  );
  const segments = [];
  for (let i = 0; i < points.length - 1; i += 1) {
    const pPrev = points[Math.max(0, i - 1)]!;
    const pCurr = points[i]!;
    const pNext = points[i + 1]!;
    const pAfter = points[Math.min(points.length - 1, i + 2)]!;
    segments.push({
      p0: { x: pCurr.x, y: pCurr.y },
      p1: { x: pCurr.x + (pNext.x - pPrev.x) / 6, y: pCurr.y + (pNext.y - pPrev.y) / 6 },
      p2: { x: pNext.x - (pAfter.x - pCurr.x) / 6, y: pNext.y - (pAfter.y - pCurr.y) / 6 },
      p3: { x: pNext.x, y: pNext.y },
    });
  }
  return {
    ...template,
    id,
    segments,
    widths,
    closed: false,
  };
}

/**
 * 벡터 레이어 스트로크 배열에 클린룸 교차점 지우개를 적용한다.
 * 히트되지 않은 스트로크는 원본 참조를 보존하고, 분할·트리밍된 조각만 베지어 세그먼트로 재구성한다.
 */
export function eraseVectorStrokesToIntersection(
  strokes: readonly VectorStroke[],
  eraser: VectorEraserInput,
  options: VectorIntersectionEraserOptions
    & VectorEraserRadiusFloorOptions
    & { readonly samplesPerSegment?: number } = {},
): VectorStrokeIntersectionEraseResult {
  const perSeg = Math.max(2, Math.min(24, Math.floor(finiteNumber(options.samplesPerSegment, 8))));
  const strokeById = new Map<string, VectorStroke>();
  const polylines: VectorPolylineStroke[] = [];

  for (const stroke of strokes) {
    strokeById.set(stroke.id, stroke);
    const pts: VectorPolylinePoint[] = [];
    stroke.segments.forEach((seg, segIdx) => {
      const w0 = stroke.widths[segIdx] ?? 1;
      const w1 = stroke.widths[segIdx + 1] ?? w0;
      for (let step = 0; step < perSeg; step += 1) {
        const t = step / perSeg;
        const mt = 1 - t;
        pts.push({
          x:
            mt * mt * mt * seg.p0.x
            + 3 * mt * mt * t * seg.p1.x
            + 3 * mt * t * t * seg.p2.x
            + t * t * t * seg.p3.x,
          y:
            mt * mt * mt * seg.p0.y
            + 3 * mt * mt * t * seg.p1.y
            + 3 * mt * t * t * seg.p2.y
            + t * t * t * seg.p3.y,
          width: w0 + (w1 - w0) * t,
        });
      }
    });
    const lastSeg = stroke.segments[stroke.segments.length - 1];
    if (lastSeg) {
      pts.push({
        x: lastSeg.p3.x,
        y: lastSeg.p3.y,
        width: stroke.widths[stroke.widths.length - 1] ?? 1,
      });
    }
    polylines.push({
      id: stroke.id,
      points: pts,
      closed: Boolean(stroke.closed),
      color: stroke.color,
    });
  }

  const rawById = new Map<string, VectorPolylineStroke>();
  for (const pl of polylines) rawById.set(pl.id, pl);

  const effectiveRadiusPx = resolveVectorEraserHitRadius(eraser.radiusPx, {
    zoom: options.zoom,
    pressure: options.pressure,
  });
  const normalizedEraser: VectorEraserInput = {
    ...eraser,
    radiusPx: effectiveRadiusPx,
  };

  const erased = eraseVectorPolylinesAtIntersections(polylines, normalizedEraser, options);
  const rebuilt: VectorStroke[] = [];
  for (const piece of erased.strokes) {
    const baseId = piece.id.split("#seg-")[0] ?? piece.id;
    const original = strokeById.get(baseId);
    if (!original) continue;
    if (piece === rawById.get(original.id)) {
      rebuilt.push(original);
    } else {
      rebuilt.push(polylinePointsToVectorStroke(original, piece.id, piece.points));
    }
  }

  return {
    strokes: rebuilt,
    removedStrokeIds: erased.removedStrokeIds,
    intersections: erased.intersections,
    erasedSpanCount: erased.erasedSpanCount,
    splitStrokeCount: erased.splitStrokeCount,
  };
}

