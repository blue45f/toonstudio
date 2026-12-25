/**
 * Type-only contracts and internal geometry shapes for `studio-pathfinder-vector-engine.ts`.
 * Kept strictly type-only so `studio-pathfinder-vector-engine.ts` preserves zero value imports.
 */

export type StudioPathfinderBooleanMode = "union" | "intersect" | "difference" | "exclusion";

/** 오프셋 코너 조인 방식 — SVG stroke-linejoin 과 같은 어휘를 쓴다. */
export type StudioPathfinderJoinStyle = "miter" | "bevel" | "round";

export interface StudioPathfinderOffsetOptions {
  /** 바깥 코너 조인. 기본 "miter". */
  readonly join?: StudioPathfinderJoinStyle;
  /** miter 길이/|반경| 이 이 값을 넘으면 bevel 로 폴백. 기본 4, 하한 1. */
  readonly miterLimit?: number;
  /** round 아크의 최대 간격 각(라디안). 기본 π/12(15°), 상한 π/2. */
  readonly roundStepAngle?: number;
}

export interface StudioPathfinderPoint {
  readonly x: number;
  readonly y: number;
}

export interface StudioPathfinderPolygon {
  readonly points: readonly StudioPathfinderPoint[];
}

/** 불리언 결과 영역 1개 — 외곽 링(양의 면적)과 그 안의 구멍 링들(음의 면적). */
export interface StudioPathfinderRegion {
  readonly outer: StudioPathfinderPolygon;
  readonly holes: readonly StudioPathfinderPolygon[];
}

export interface StudioPathfinderBooleanResult {
  readonly regions: readonly StudioPathfinderRegion[];
}

export interface MutablePoint {
  x: number;
  y: number;
}

export interface NormalizedRing {
  readonly points: MutablePoint[];
  readonly signedArea: number;
}

export interface RawSegment {
  readonly ax: number;
  readonly ay: number;
  readonly bx: number;
  readonly by: number;
  readonly poly: 0 | 1;
}

export interface SplitPoint {
  t: number;
  x: number;
  y: number;
}

export interface AtomicEdge {
  readonly from: number;
  readonly to: number;
  readonly poly: 0 | 1;
}

export interface UndirectedEdge {
  readonly lo: number;
  readonly hi: number;
  /** A 링의 순회 방향: 1 = lo→hi, -1 = hi→lo, 0 = 없음, 2 = 양방향(퇴화) */
  aDir: number;
  bDir: number;
}

export interface BoundaryHalf {
  readonly from: number;
  readonly to: number;
  readonly angle: number;
  used: boolean;
}

export interface ClassifiedRing {
  points: MutablePoint[];
  area: number;
}

export interface UnitSegment {
  readonly dx: number;
  readonly dy: number;
  readonly nx: number;
  readonly ny: number;
}
