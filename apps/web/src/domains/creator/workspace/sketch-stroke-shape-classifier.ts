export interface StudioSketchPoint {
  readonly x: number;
  readonly y: number;
}

export interface StudioSketchStroke {
  readonly points: readonly StudioSketchPoint[];
}

export type StudioSketchShapeKind =
  | "circle"
  | "ellipse"
  | "rectangle"
  | "triangle"
  | "diamond"
  | "star"
  | "heart"
  | "line"
  | "blob"
  | "open-curve"
  | "scribble";

export interface StudioSketchShapeHypothesis {
  readonly kind: StudioSketchShapeKind;
  /** 한국어 모양 이름 (안내·텍스트 검색 폴백 쿼리로 그대로 쓴다). */
  readonly label: string;
  /** 0..1 — 기하 증거가 강할수록 높다. */
  readonly confidence: number;
}

export interface StudioSketchBounds {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly width: number;
  readonly height: number;
}

export interface StudioSketchFeatures {
  readonly strokeCount: number;
  readonly pointCount: number;
  readonly bounds: StudioSketchBounds | null;
  /** width / height. 빈 스케치는 1. */
  readonly aspectRatio: number;
  /** 전체 획 길이 / 바운딩 박스 대각선. 스케일 불변 복잡도 지표. */
  readonly normalizedLength: number;
  /** 길이 가중 닫힌 획 비율 0..1. */
  readonly closedRatio: number;
  readonly isClosed: boolean;
  /** 날카로운 방향 전환(≥55°) 개수 — 다각형 모서리 수의 근사. */
  readonly cornerCount: number;
  /**
   * 대표 닫힌 획의 모서리 중 바운딩 박스 변의 중점 근처에 있는 비율 0..1.
   * 마름모는 1에 가깝고 축 정렬 사각형은 0에 가깝다. 모서리가 없으면 0.
   */
  readonly midpointVertexRatio: number;
  /** 완만한 방향 전환(15°~55°) 구간의 비율 0..1. */
  readonly curveRatio: number;
  /** 중심점 기준 반경의 변동계수. 원≈0, 별은 크다. 닫힌 획이 없으면 null. */
  readonly radialCv: number | null;
  /** 반경 극대점 수. 별의 뾰족 수·하트 볼록 수의 근사. */
  readonly radialPeaks: number;
  /**
   * 위쪽 오목 비율: 위 중앙 최소 반경 / 위 측면 최대 반경.
   * 하트의 노치는 0.42 이하, 타원은 0.5 안팎. 닫힌 획이 없으면 null.
   */
  readonly notchRatio: number | null;
  /** 0..1, 1 = 완전 좌우 대칭. */
  readonly horizontalSymmetry: number;
  /** 0..1, 1 = 완전 상하 대칭. */
  readonly verticalSymmetry: number;
  readonly dominantDirection: "horizontal" | "vertical" | "diagonal" | "mixed";
  /** 신뢰도 내림차순 모양 가설. 판정할 증거가 없으면 비어 있다. */
  readonly hypotheses: readonly StudioSketchShapeHypothesis[];
}

export const STUDIO_SKETCH_SHAPE_LABELS: Readonly<
  Record<StudioSketchShapeKind, string>
> = Object.freeze({
  circle: "원",
  ellipse: "타원",
  rectangle: "사각형",
  triangle: "삼각형",
  diamond: "마름모",
  star: "별",
  heart: "하트",
  line: "선",
  blob: "닫힌 모양",
  "open-curve": "곡선",
  scribble: "자유 낙서",
});

// ---------------------------------------------------------------------------
// 기하 유틸
// ---------------------------------------------------------------------------

function distance(a: StudioSketchPoint, b: StudioSketchPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function strokeLength(points: readonly StudioSketchPoint[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    total += distance(points[i - 1]!, points[i]!);
  }
  return total;
}

/** 유한 좌표만 남기고, 사실상 같은 점이 연속되면 하나로 접는다. */
export function cleanPoints(
  points: readonly StudioSketchPoint[],
): StudioSketchPoint[] {
  const out: StudioSketchPoint[] = [];
  for (const point of points) {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
    const last = out[out.length - 1];
    if (last && distance(last, point) < 1e-9) continue;
    out.push({ x: point.x, y: point.y });
  }
  return out;
}

/** 호 길이 기준 등간격 재표본. 점 밀도가 달라도 각도 분석이 흔들리지 않는다. */
function resample(
  points: readonly StudioSketchPoint[],
  count: number,
): StudioSketchPoint[] {
  if (points.length === 0) return [];
  if (points.length === 1 || count <= 1) return [points[0]!];
  const total = strokeLength(points);
  if (total <= 0) return [points[0]!];
  const step = total / count;
  const out: StudioSketchPoint[] = [points[0]!];
  let walked = 0;
  let nextAt = step;
  for (let i = 1; i < points.length && out.length < count; i += 1) {
    const prev = points[i - 1]!;
    const curr = points[i]!;
    const seg = distance(prev, curr);
    while (seg > 0 && walked + seg >= nextAt && out.length < count) {
      const t = (nextAt - walked) / seg;
      out.push({
        x: prev.x + (curr.x - prev.x) * t,
        y: prev.y + (curr.y - prev.y) * t,
      });
      nextAt += step;
    }
    walked += seg;
  }
  const last = points[points.length - 1]!;
  if (out[out.length - 1] !== last) out.push(last);
  return out;
}

/** 두 벡터 사이 각도(도). 벡터가 퇴화하면 0. */
function turnDegrees(
  a: StudioSketchPoint,
  b: StudioSketchPoint,
  c: StudioSketchPoint,
): number {
  const v1x = b.x - a.x;
  const v1y = b.y - a.y;
  const v2x = c.x - b.x;
  const v2y = c.y - b.y;
  const m1 = Math.hypot(v1x, v1y);
  const m2 = Math.hypot(v2x, v2y);
  if (m1 <= 0 || m2 <= 0) return 0;
  const cos = Math.min(
    1,
    Math.max(-1, (v1x * v2x + v1y * v2y) / (m1 * m2)),
  );
  return (Math.acos(cos) * 180) / Math.PI;
}

export interface StrokeAnalysis {
  readonly points: readonly StudioSketchPoint[];
  readonly length: number;
  readonly closed: boolean;
  readonly corners: number;
  readonly cornerPoints: readonly StudioSketchPoint[];
  readonly gentleTurns: number;
  readonly sampledTurns: number;
}

/** 점과 선분의 거리 (RDP 단순화용). */
function pointSegmentDistance(
  point: StudioSketchPoint,
  a: StudioSketchPoint,
  b: StudioSketchPoint,
): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 0) return distance(point, a);
  const t = Math.min(1, Math.max(0,
    ((point.x - a.x) * dx + (point.y - a.y) * dy) / lenSq));
  return Math.hypot(point.x - (a.x + dx * t), point.y - (a.y + dy * t));
}

/** Ramer–Douglas–Peucker 단순화. 손떨림을 걷어내고 의도한 꼭짓점만 남긴다. */
function simplifyRdp(
  points: readonly StudioSketchPoint[],
  epsilon: number,
): StudioSketchPoint[] {
  if (points.length <= 2) return [...points];
  const first = points[0]!;
  const last = points[points.length - 1]!;
  let maxDist = 0;
  let maxIndex = 0;
  for (let i = 1; i + 1 < points.length; i += 1) {
    const d = pointSegmentDistance(points[i]!, first, last);
    if (d > maxDist) {
      maxDist = d;
      maxIndex = i;
    }
  }
  if (maxDist <= epsilon) return [first, last];
  const left = simplifyRdp(points.slice(0, maxIndex + 1), epsilon);
  const right = simplifyRdp(points.slice(maxIndex), epsilon);
  return [...left.slice(0, -1), ...right];
}

/**
 * 획의 꼭짓점 열. 닫힌 획은 시작점에서 가장 먼 점을 기준으로 두 사슬로
 * 나눠 단순화한다 (시작=끝인 퇴화 구간에서 RDP가 무너지는 것을 피하고,
 * 이음새에 있는 모서리도 꼭짓점으로 잡기 위해서다).
 */
function strokeVertices(
  points: readonly StudioSketchPoint[],
  closed: boolean,
  epsilon: number,
): StudioSketchPoint[] {
  if (!closed || points.length < 4) return simplifyRdp(points, epsilon);
  const ring = distance(points[0]!, points[points.length - 1]!) <= epsilon
    ? points.slice(0, -1)
    : points;
  // 꼭짓점이 이미 4개 이하면 그 자체가 단순화 결과다 (RDP 퇴화 방지).
  if (ring.length <= 4) return [...ring];
  let farIndex = 0;
  let farDist = 0;
  ring.forEach((point, index) => {
    const d = distance(point, ring[0]!);
    if (d > farDist) {
      farDist = d;
      farIndex = index;
    }
  });
  if (farIndex === 0) return simplifyRdp(points, epsilon);
  const chainA = ring.slice(0, farIndex + 1);
  const chainB = [...ring.slice(farIndex), ring[0]!];
  const simpleA = simplifyRdp(chainA, epsilon);
  const simpleB = simplifyRdp(chainB, epsilon);
  return [...simpleA, ...simpleB.slice(1, -1)];
}

export function analyzeStroke(raw: readonly StudioSketchPoint[]): StrokeAnalysis | null {
  const points = cleanPoints(raw);
  if (points.length === 0) return null;
  const length = strokeLength(points);
  const endGap = points.length > 1
    ? distance(points[0]!, points[points.length - 1]!)
    : 0;
  const closed = length > 0 && endGap <= length * 0.18;
  // 곡률(완만한 회전 비율)은 거친 재표본(32)으로 읽는다.
  const sampled = resample(points, 32);
  let gentleTurns = 0;
  let sampledTurns = 0;
  for (let i = 1; i + 1 < sampled.length; i += 1) {
    const turn = turnDegrees(sampled[i - 1]!, sampled[i]!, sampled[i + 1]!);
    sampledTurns += 1;
    if (turn >= 12 && turn < 55) gentleTurns += 1;
  }
  // 모서리는 단순화 꼭짓점의 방향 전환(≥50°)으로 센다 — 재표본 간격에
  // 꼭짓점이 묻혀 각도가 희석되는 문제를 피한다.
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const point of points) {
    if (point.x < minX) minX = point.x;
    if (point.y < minY) minY = point.y;
    if (point.x > maxX) maxX = point.x;
    if (point.y > maxY) maxY = point.y;
  }
  const epsilon = Math.hypot(maxX - minX, maxY - minY) * 0.025;
  const vertices = strokeVertices(points, closed, Math.max(epsilon, 1e-6));
  const cornerPoints: StudioSketchPoint[] = [];
  const vCount = vertices.length;
  const from = closed ? 0 : 1;
  const to = closed ? vCount - 1 : vCount - 2;
  for (let i = from; i <= to; i += 1) {
    const prev = vertices[(i - 1 + vCount) % vCount]!;
    const curr = vertices[i % vCount]!;
    const next = vertices[(i + 1) % vCount]!;
    if (turnDegrees(prev, curr, next) >= 50) cornerPoints.push(curr);
  }
  return {
    points,
    length,
    closed,
    corners: cornerPoints.length,
    cornerPoints,
    gentleTurns,
    sampledTurns,
  };
}

/** 대표 닫힌 획의 모서리가 변 중점에 몰려 있는지 (마름모 판정 보조). */
export function midpointVertexRatio(
  strokes: readonly StrokeAnalysis[],
  bounds: StudioSketchBounds | null,
): number {
  if (!bounds) return 0;
  const dominant = strokes
    .filter((stroke) => stroke.closed && stroke.cornerPoints.length > 0)
    .sort((a, b) => b.length - a.length)[0];
  if (!dominant) return 0;
  const diagonal = Math.hypot(bounds.width, bounds.height);
  if (diagonal <= 0) return 0;
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cy = (bounds.minY + bounds.maxY) / 2;
  const midpoints = [
    { x: cx, y: bounds.minY },
    { x: cx, y: bounds.maxY },
    { x: bounds.minX, y: cy },
    { x: bounds.maxX, y: cy },
  ];
  const near = dominant.cornerPoints.filter((point) =>
    midpoints.some((mid) => distance(point, mid) <= diagonal * 0.14));
  return near.length / dominant.cornerPoints.length;
}

/** 닫힌 획들의 반경 통계. 가장 긴 닫힌 획 하나를 모양의 대표로 삼는다. */
export function radialStats(
  strokes: readonly StrokeAnalysis[],
): { cv: number; peaks: number; notchRatio: number | null } | null {
  const closed = strokes
    .filter((stroke) => stroke.closed && stroke.points.length >= 4)
    .sort((a, b) => b.length - a.length)[0];
  if (!closed) return null;
  const sampled = resample(closed.points, 72);
  const cx = sampled.reduce((sum, p) => sum + p.x, 0) / sampled.length;
  const cy = sampled.reduce((sum, p) => sum + p.y, 0) / sampled.length;
  const radii = sampled.map((p) => Math.hypot(p.x - cx, p.y - cy));
  const mean = radii.reduce((sum, r) => sum + r, 0) / radii.length;
  if (mean <= 0) return null;
  const variance =
    radii.reduce((sum, r) => sum + (r - mean) * (r - mean), 0) / radii.length;
  const cv = Math.sqrt(variance) / mean;
  let peaks = 0;
  for (let i = 0; i < radii.length; i += 1) {
    const prev = radii[(i - 1 + radii.length) % radii.length]!;
    const curr = radii[i]!;
    const next = radii[(i + 1) % radii.length]!;
    if (curr >= prev && curr > next && curr > mean * 1.06) peaks += 1;
  }
  // 하트의 위쪽 오목(노치) 판정: 위 중앙 구역의 최소 반경이 위 측면
  // 구역의 최대 반경보다 확연히 작으면 오목이 있는 것이다. 타원은
  // 위 중앙이 최소여도 측면과 비율이 완만해(≥0.7) 여기서 갈린다.
  let topMin = Number.POSITIVE_INFINITY;
  let sideMax = 0;
  sampled.forEach((point, index) => {
    const deg = (Math.atan2(point.y - cy, point.x - cx) * 180) / Math.PI;
    const r = radii[index]!;
    if (deg >= -120 && deg <= -60) topMin = Math.min(topMin, r);
    if ((deg >= -160 && deg < -120) || (deg > -60 && deg <= -20)) {
      sideMax = Math.max(sideMax, r);
    }
  });
  const notchRatio = Number.isFinite(topMin) && sideMax > 0
    ? topMin / sideMax
    : null;
  return { cv, peaks, notchRatio };
}

/** 축 대칭 점수: 점을 축으로 접어 최근접 짝과의 평균 거리를 정규화한다. */
export function symmetryScore(
  points: readonly StudioSketchPoint[],
  axis: "x" | "y",
  center: number,
  diagonal: number,
): number {
  if (points.length < 4 || diagonal <= 0) return 0;
  const sampled = resample(points, 48);
  let total = 0;
  for (const point of sampled) {
    const mirrored = axis === "x"
      ? { x: center * 2 - point.x, y: point.y }
      : { x: point.x, y: center * 2 - point.y };
    let best = Number.POSITIVE_INFINITY;
    for (const candidate of sampled) {
      const d = distance(mirrored, candidate);
      if (d < best) best = d;
    }
    total += best;
  }
  const mean = total / sampled.length;
  return Math.min(1, Math.max(0, 1 - (mean / diagonal) * 2.4));
}

export function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

// ---------------------------------------------------------------------------
// 특징 추출 + 모양 분류
// ---------------------------------------------------------------------------

export function classify(features: Omit<StudioSketchFeatures, "hypotheses">): StudioSketchShapeHypothesis[] {
  const hypotheses: StudioSketchShapeHypothesis[] = [];
  const push = (kind: StudioSketchShapeKind, confidence: number) => {
    if (confidence > 0.05) {
      hypotheses.push({
        kind,
        label: STUDIO_SKETCH_SHAPE_LABELS[kind],
        confidence: Math.round(clamp01(confidence) * 1000) / 1000,
      });
    }
  };
  const { aspectRatio, cornerCount, curveRatio, radialCv, radialPeaks } = features;
  const nearSquare = aspectRatio >= 0.78 && aspectRatio <= 1.28;

  if (features.strokeCount >= 3 || features.normalizedLength > 7) {
    push("scribble", 0.72);
  }

  if (features.isClosed) {
    const cv = radialCv ?? 0.3;
    if (radialPeaks >= 4 && cv >= 0.2) {
      push("star", 0.55 + Math.min(0.35, (radialPeaks - 4) * 0.06 + cv * 0.3));
    }
    if (
      cornerCount <= 2 && cv <= 0.13 && nearSquare
    ) {
      push("circle", 0.62 + (0.13 - cv) * 1.6 + (features.horizontalSymmetry + features.verticalSymmetry) * 0.06);
    } else if (cornerCount <= 2 && cv <= 0.4 && !nearSquare) {
      push("ellipse", 0.55 + Math.max(0, 0.3 - cv) * 0.5);
    }
    if (cornerCount >= 3 && cornerCount <= 5) {
      if (cornerCount === 3) {
        push("triangle", 0.66 + features.horizontalSymmetry * 0.12);
      } else if (cornerCount === 4) {
        // 마름모는 꼭짓점이 변 중점에 온 사각형 — 모서리 위치로 가른다.
        if (features.midpointVertexRatio >= 0.5) {
          push("diamond", 0.64 + features.midpointVertexRatio * 0.12);
          push("rectangle", 0.4);
        } else {
          push("rectangle", 0.6 + (features.horizontalSymmetry + features.verticalSymmetry) * 0.08);
          if (nearSquare && cv >= 0.14) push("diamond", 0.42);
        }
      } else {
        push("rectangle", 0.4);
      }
    }
    if (
      features.notchRatio !== null && features.notchRatio <= 0.42
      && radialPeaks >= 2 && radialPeaks <= 3
      && features.verticalSymmetry >= 0.5
      && cv >= 0.14 && cv <= 0.5 && cornerCount <= 3
    ) {
      push("heart", 0.52 + features.verticalSymmetry * 0.18 + (0.42 - features.notchRatio) * 0.3);
    }
    if (hypotheses.length === 0 || hypotheses[0]!.confidence < 0.45) {
      push("blob", Math.max(0.42, 0.6 - curveRatio * 0.1));
    }
  } else if (features.strokeCount >= 1 && features.pointCount >= 3) {
    const thin = features.bounds
      ? Math.min(features.bounds.width, features.bounds.height)
        / Math.max(1e-9, Math.max(features.bounds.width, features.bounds.height))
      : 1;
    if (cornerCount <= 1 && curveRatio <= 0.25 && thin <= 0.3) {
      push("line", 0.68);
    } else if (curveRatio > 0.2) {
      push("open-curve", 0.5 + curveRatio * 0.25);
    } else {
      push("line", 0.4);
    }
  }

  return hypotheses.sort((a, b) => b.confidence - a.confidence).slice(0, 3);
}
