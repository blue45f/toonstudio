/**
 * Studio Path Boolean — 벡터 패스 불리언(도형 결합: 합치기/빼기/교차/제외)의
 * 문서 어댑터와 결정적 호환 엔진.
 *
 * 제품의 우선 계산 경로는 전용 Worker에서 실행되는 CanvasKit PathOps다. 이 모듈은
 * DrawEl을 정확한 cubic SVG 입력으로 직렬화하고 CanvasKit의 portable contour 영수증을
 * 현재 points 기반 문서 경계로 투영한다. Worker/WASM을 시작할 수 없는 환경에서는
 * polygon-clipping(Martinez-Rueda) 기반 호환 경로도 제공한다.
 *
 * 순수·결정적 — DOM/Konva/난수/시간 의존 없음. 입력 배열은 절대 변형하지 않는다.
 */

import {
  effectiveCornerRadius,
  normalizeShapeParams,
  polygonPathPointsInBounds,
  starPathPoints,
} from "./brush/studio-stroke-shapes";

import type { StudioPortablePathGeometryContour } from "./render/studio-canvaskit-adapter";
import type { StudioPathBooleanReasonCode, StudioPathBooleanReasonParams } from "./workspace/path-boolean-reason";
import type { DrawEl, El } from "./studio-element-model";
import {
  dedupeRing,
  loadPolygonClipping,
  MIN_RING_AREA,
  normalizeMultiPolygon,
  ringSignedArea,
  roundRing,
  type StudioPathPolygon,
  type StudioPathRing,
} from "./vector/studio-polygon-union";
import {
  aabbsStrictlyDisjoint,
  buildCubicShapeSvgPathCommands,
  clampCurveSegments,
  containmentProbe,
  ellipseRing,
  flatToRing,
  isFiniteNumber,
  keyholePolygon,
  pointInRing,
  polygonAabb,
  ringBounds,
  ringPathCommands,
  rotateRing,
  rotateSvgPathCommands,
  roundedRectRing,
  STUDIO_PATH_BOOLEAN_MAX_CURVE_SEGMENTS,
  STUDIO_PATH_BOOLEAN_MIN_CURVE_SEGMENTS,
  STUDIO_PATH_BOOLEAN_MIN_SPAN,
  studioPathSignedArea,
  svgPathData,
  type StudioPathBooleanBounds,
  type StudioPathBooleanShapeKind,
  type StudioPathBooleanShapeSpec,
} from "./workspace/studio-path-boolean-geometry";

export type { StudioPathBooleanReasonCode, StudioPathBooleanReasonParams } from "./workspace/path-boolean-reason";
export {
  STUDIO_PATH_BOOLEAN_MAX_CURVE_SEGMENTS,
  STUDIO_PATH_BOOLEAN_MIN_CURVE_SEGMENTS,
  studioPathSignedArea,
  type StudioPathBooleanBounds,
  type StudioPathBooleanShapeKind,
  type StudioPathBooleanShapeSpec,
};

// ---------------------------------------------------------------------------
// 카탈로그
// ---------------------------------------------------------------------------

export type StudioPathBooleanOp = "union" | "subtract" | "intersect" | "exclude";

/** 패널 칩 목록 — id/라벨/설명(EXTENDED_BLEND_MODES 와 동일 관례). */
export const STUDIO_PATH_BOOLEAN_OPS: {
  id: StudioPathBooleanOp;
  label: string;
  tip: string;
}[] = [
  { id: "union", label: "합치기", tip: "두 도형을 하나의 바깥 윤곽선으로 합칩니다." },
  { id: "subtract", label: "빼기", tip: "아래 도형에서 위 도형과 겹친 부분을 도려냅니다." },
  { id: "intersect", label: "교차", tip: "두 도형이 서로 겹치는 부분만 남깁니다." },
  { id: "exclude", label: "제외", tip: "겹치는 부분만 비워내고 겹치지 않은 바깥쪽만 남깁니다." },
];

export function isStudioPathBooleanOp(value: string): value is StudioPathBooleanOp {
  return STUDIO_PATH_BOOLEAN_OPS.some((op) => op.id === value);
}

/** 히스토리 라벨·상태 문구용 한글 라벨 조회(모르는 id 는 그대로 반환). */
export function studioPathBooleanOpLabel(id: string): string {
  return STUDIO_PATH_BOOLEAN_OPS.find((op) => op.id === id)?.label ?? id;
}

export interface StudioShapeToPolygonOptions {
  /** 곡선(타원/둥근 모서리) 세그먼트 수. 64 미만은 64 로, 512 초과는 512 로 클램프. */
  curveSegments?: number;
}

export type StudioShapeToPolygonResult =
  | { ok: true; polygon: StudioPathPolygon }
  | { ok: false; reason: string; reasonCode: StudioPathBooleanReasonCode; params?: StudioPathBooleanReasonParams };

/** 결과 조각 1개 — points 는 첫 정점을 끝에 반복한 "명시적으로 닫힌" 평탄 링. */
export interface StudioPathBooleanPiece {
  points: number[];
  holeCount: number;
  bounds: StudioPathBooleanBounds;
}

export interface StudioPathBooleanOutput {
  pieces: StudioPathBooleanPiece[];
  bounds: StudioPathBooleanBounds;
}

export type StudioPathBooleanCombineResult =
  | { ok: true; output: StudioPathBooleanOutput }
  | { ok: false; reason: string; reasonCode: StudioPathBooleanReasonCode; params?: StudioPathBooleanReasonParams };

export type StudioPathBooleanSvgInputResult =
  | Readonly<{ ok: true; pathData: string }>
  | Readonly<{ ok: false; reason: string; reasonCode: StudioPathBooleanReasonCode; params?: StudioPathBooleanReasonParams }>;

/**
 * 결과 DrawEl 의 sampleSpacing — 어떤 유한값이든 StudioDrawNode 가 스무딩 없는
 * (tension 0, points 그대로) 브랜치를 타게 만든다. 3 은 legacy 렌더 간격과 동일한 관례값.
 */
export const STUDIO_PATH_BOOLEAN_RESULT_SAMPLE_SPACING = 3;

// ---------------------------------------------------------------------------
// 1) 도형 → 폴리곤 링
// ---------------------------------------------------------------------------

/**
 * 도형 스펙 → 폴리곤([외곽 링]). 렌더와 동일한 배치 규칙:
 * rect=bbox+모서리 반경, ellipse=bbox 내접, star=중심+min(w,h)/2 외접(Konva Star),
 * triangle/polygon=bbox 정합(polygonPathPointsInBounds), freehand=points 자체가 링.
 */
export function studioShapeToPolygon(
  spec: StudioPathBooleanShapeSpec,
  options: StudioShapeToPolygonOptions = {},
): StudioShapeToPolygonResult {
  const flat = spec.points;
  if (!Array.isArray(flat) || flat.length % 2 !== 0 || !flat.every(isFiniteNumber)) {
    return { ok: false, reason: "corruptCoordinates", reasonCode: "corruptCoordinates" };
  }
  const curveSegments = clampCurveSegments(options.curveSegments);
  const rotationDeg = isFiniteNumber(spec.rotationDeg) ? spec.rotationDeg : 0;

  let ring: StudioPathRing;
  if (spec.kind === "freehand") {
    ring = dedupeRing(roundRing(flatToRing(flat)));
    if (ring.length < 3) {
      return { ok: false, reason: "tooFewPoints", reasonCode: "tooFewPoints" };
    }
  } else {
    if (flat.length < 4) {
      return { ok: false, reason: "corruptCoordinates", reasonCode: "corruptCoordinates" };
    }
    const [x1, y1, x2, y2] = [flat[0]!, flat[1]!, flat[2]!, flat[3]!];
    const x = Math.min(x1, x2);
    const y = Math.min(y1, y2);
    const width = Math.abs(x2 - x1);
    const height = Math.abs(y2 - y1);
    if (width < STUDIO_PATH_BOOLEAN_MIN_SPAN || height < STUDIO_PATH_BOOLEAN_MIN_SPAN) {
      return { ok: false, reason: "flatShape", reasonCode: "flatShape" };
    }
    const params = normalizeShapeParams(spec.shapeParams);
    if (spec.kind === "rect") {
      const radius = effectiveCornerRadius(width, height, params.cornerRadius);
      ring = roundedRectRing(x, y, width, height, radius, curveSegments);
    } else if (spec.kind === "ellipse") {
      ring = ellipseRing(x + width / 2, y + height / 2, width / 2, height / 2, curveSegments);
    } else if (spec.kind === "star") {
      ring = flatToRing(
        starPathPoints(x + width / 2, y + height / 2, Math.min(width, height) / 2, params),
      );
    } else {
      const sides = spec.kind === "triangle" ? 3 : params.polygonSides;
      ring = flatToRing(polygonPathPointsInBounds(x, y, width, height, sides));
    }
  }

  if (rotationDeg % 360 !== 0) {
    const bounds = ringBounds([ring]);
    ring = rotateRing(ring, bounds.x + bounds.width / 2, bounds.y + bounds.height / 2, rotationDeg);
  }
  ring = dedupeRing(roundRing(ring));
  if (ring.length < 3 || Math.abs(ringSignedArea(ring)) < MIN_RING_AREA) {
    return { ok: false, reason: "flatShape", reasonCode: "flatShape" };
  }
  return { ok: true, polygon: [ring] };
}

// ---------------------------------------------------------------------------
// 고품질 Worker 입력/출력 어댑터
// ---------------------------------------------------------------------------

/**
 * Converts a current Studio shape into canonical SVG path input for CanvasKit PathOps.
 * Ellipses and rounded rectangles remain cubic curves instead of straight segments.
 */
export function studioPathBooleanShapeToSvgPathData(
  spec: StudioPathBooleanShapeSpec,
): StudioPathBooleanSvgInputResult {
  const admitted = studioShapeToPolygon(spec);
  if (!admitted.ok) return admitted;

  const rotationDeg = isFiniteNumber(spec.rotationDeg) ? spec.rotationDeg : 0;
  if (spec.kind === "freehand") {
    return { ok: true, pathData: svgPathData(ringPathCommands(admitted.polygon[0]!)) };
  }
  if (spec.kind !== "ellipse" && spec.kind !== "rect") {
    return { ok: true, pathData: svgPathData(ringPathCommands(admitted.polygon[0]!)) };
  }

  const [x1, y1, x2, y2] = [spec.points[0]!, spec.points[1]!, spec.points[2]!, spec.points[3]!];
  const x = Math.min(x1, x2);
  const y = Math.min(y1, y2);
  const width = Math.abs(x2 - x1);
  const height = Math.abs(y2 - y1);
  const commands = rotateSvgPathCommands(
    buildCubicShapeSvgPathCommands(spec.kind, x, y, width, height, spec.shapeParams),
    x + width / 2,
    y + height / 2,
    rotationDeg,
  );
  return { ok: true, pathData: svgPathData(commands) };
}

/**
 * Rebuilds outer/hole hierarchy from CanvasKit's winding-normalized portable contours, then
 * adapts it to the existing points-based document representation.
 */
export function studioPathBooleanOutputFromPortableContours(
  contours: readonly StudioPortablePathGeometryContour[],
  op: StudioPathBooleanOp,
): StudioPathBooleanCombineResult {
  const rings = contours
    .filter((contour) => contour.closed)
    .map((contour) => dedupeRing(roundRing(flatToRing(contour.points))))
    .filter((ring) => ring.length >= 3 && Math.abs(ringSignedArea(ring)) >= MIN_RING_AREA)
    .map((ring, inputIndex) => ({
      ring,
      inputIndex,
      area: Math.abs(ringSignedArea(ring)),
      parent: -1,
      depth: 0,
    }))
    .sort((left, right) => right.area - left.area || left.inputIndex - right.inputIndex);

  for (let index = 0; index < rings.length; index += 1) {
    const child = rings[index]!;
    const probe = containmentProbe(child.ring);
    let parent = -1;
    let parentArea = Infinity;
    for (let candidateIndex = 0; candidateIndex < index; candidateIndex += 1) {
      const candidate = rings[candidateIndex]!;
      if (candidate.area < parentArea && pointInRing(probe, candidate.ring)) {
        parent = candidateIndex;
        parentArea = candidate.area;
      }
    }
    child.parent = parent;
    child.depth = parent < 0 ? 0 : rings[parent]!.depth + 1;
  }

  const polygons: StudioPathPolygon[] = [];
  const polygonByRing = new Map<number, StudioPathPolygon>();
  for (let index = 0; index < rings.length; index += 1) {
    const entry = rings[index]!;
    if (entry.depth % 2 === 0) {
      const polygon: StudioPathPolygon = [entry.ring];
      polygons.push(polygon);
      polygonByRing.set(index, polygon);
      continue;
    }
    let ancestor = entry.parent;
    while (ancestor >= 0 && rings[ancestor]!.depth % 2 !== 0) {
      ancestor = rings[ancestor]!.parent;
    }
    polygonByRing.get(ancestor)?.push(entry.ring);
  }
  return studioPathBooleanOutputFromPolygons(polygons, op);
}

/**
 * 폴리곤 2개를 불리언 결합한 MultiPolygon(정규형). subtract 는 a(아래) − b(위).
 * intersect 연산에서 AABB가 엄격히 분리된 두 도형은 polygon-clipping 호출 없이 즉시 `[]`를 반환한다.
 * union/subtract/exclude 는 단일 입력 내부의 자기교차(bowtie 등) 해소를 보존하기 위해 polygon-clipping 을 거친다.
 */
export async function combineStudioShapePolygons(
  a: StudioPathPolygon,
  b: StudioPathPolygon,
  op: StudioPathBooleanOp,
): Promise<StudioPathPolygon[]> {
  if (op === "intersect" && aabbsStrictlyDisjoint(polygonAabb(a), polygonAabb(b))) {
    return [];
  }
  const lib = await loadPolygonClipping();
  const raw =
    op === "union"
      ? lib.union(a, b)
      : op === "subtract"
        ? lib.difference(a, b)
        : op === "intersect"
          ? lib.intersection(a, b)
          : lib.xor(a, b);
  return normalizeMultiPolygon(raw);
}

// ---------------------------------------------------------------------------
// 3) 결과 → DrawEl 표현
// ---------------------------------------------------------------------------

const EMPTY_RESULT_REASON_CODES: Record<StudioPathBooleanOp, StudioPathBooleanReasonCode> = {
  union: "emptyUnion",
  subtract: "emptySubtract",
  intersect: "emptyIntersect",
  exclude: "emptyExclude",
};

/** 정규형 MultiPolygon → 조각(키홀 평탄 링)+bbox. 비면 op 별 사유로 실패. */
export function studioPathBooleanOutputFromPolygons(
  polygons: StudioPathPolygon[],
  op: StudioPathBooleanOp,
): StudioPathBooleanCombineResult {
  const pieces: StudioPathBooleanPiece[] = [];
  const allRings: StudioPathRing[] = [];
  for (const polygon of polygons) {
    if (polygon.length === 0) continue;
    const keyholed = keyholePolygon(polygon);
    if (keyholed.length < 3) continue;
    const flat: number[] = [];
    for (const [x, y] of keyholed) flat.push(x, y);
    flat.push(keyholed[0]![0], keyholed[0]![1]);
    pieces.push({
      points: flat,
      holeCount: polygon.length - 1,
      bounds: ringBounds(polygon),
    });
    allRings.push(...polygon);
  }
  if (pieces.length === 0) {
    return { ok: false, reason: EMPTY_RESULT_REASON_CODES[op], reasonCode: EMPTY_RESULT_REASON_CODES[op] };
  }
  return { ok: true, output: { pieces, bounds: ringBounds(allRings) } };
}

/**
 * 전체 파이프라인 — 스펙 2개를 결합해 조각 목록으로. a=아래(base), b=위(top).
 * 실패는 전부 { ok:false, reasonCode } 구조화 사유로 수렴하며 예외를 던지지 않는다.
 */
export async function combineStudioShapes(
  a: StudioPathBooleanShapeSpec,
  b: StudioPathBooleanShapeSpec,
  op: StudioPathBooleanOp,
  options: StudioShapeToPolygonOptions = {},
): Promise<StudioPathBooleanCombineResult> {
  const polygonA = studioShapeToPolygon(a, options);
  if (!polygonA.ok) return { ok: false, reason: "prefixBelow", reasonCode: "prefixBelow", params: { innerCode: polygonA.reasonCode } };
  const polygonB = studioShapeToPolygon(b, options);
  if (!polygonB.ok) return { ok: false, reason: "prefixAbove", reasonCode: "prefixAbove", params: { innerCode: polygonB.reasonCode } };
  let combined: StudioPathPolygon[];
  try {
    combined = await combineStudioShapePolygons(polygonA.polygon, polygonB.polygon, op);
  } catch {
    return { ok: false, reason: "engineFailed", reasonCode: "engineFailed" };
  }
  return studioPathBooleanOutputFromPolygons(combined, op);
}

// ---------------------------------------------------------------------------
// DrawEl 연동 헬퍼(선택 게이트 · 결과 시드)
// ---------------------------------------------------------------------------

/** DrawEl → 결합 스펙. 결합 불가(지우개/선·화살표/대칭 적용)는 null. */
export function drawElToStudioPathBooleanSpec(el: DrawEl): StudioPathBooleanShapeSpec | null {
  if (el.mode === "eraser") return null;
  if (el.symmetry && el.symmetry.type !== "none") return null;
  const kind = el.kind ?? "freehand";
  if (kind === "line" || kind === "arrow") return null;
  return { kind, points: el.points, shapeParams: el.shapeParams };
}

/** 선택이 "결합 가능한 도형 정확히 2개"인지 검사 — 아니면 패널에 보여줄 사유 코드. */
export function studioPathBooleanUnavailableReason(
  selection: readonly El[],
): StudioPathBooleanReasonCode | null {
  if (selection.length !== 2) return "gateTwoShapes";
  for (const el of selection) {
    if (el.type !== "draw") return "gateDrawShapesOnly";
    if (el.mode === "eraser") return "gateEraser";
    if (el.symmetry && el.symmetry.type !== "none") return "gateSymmetry";
    const kind = el.kind ?? "freehand";
    if (kind === "line" || kind === "arrow") return "gateLineArrow";
  }
  return null;
}

/** 결과 조각 1개 → DrawEl 시드(id 제외). 스타일은 아래(base) 도형에서 계승한다. */
export function studioPathBooleanPieceToDrawElSeed(
  piece: StudioPathBooleanPiece,
  base: Pick<DrawEl, "stroke" | "strokeWidth" | "fill" | "opacity">,
): Omit<DrawEl, "id"> {
  return {
    type: "draw",
    kind: "freehand",
    mode: "pen",
    points: [...piece.points],
    stroke: base.stroke,
    strokeWidth: base.strokeWidth,
    ...(base.fill !== undefined ? { fill: base.fill } : {}),
    ...(base.opacity !== undefined ? { opacity: base.opacity } : {}),
    sampleSpacing: STUDIO_PATH_BOOLEAN_RESULT_SAMPLE_SPACING,
  };
}
