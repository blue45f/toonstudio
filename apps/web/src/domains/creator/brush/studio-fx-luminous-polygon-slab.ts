/**
 * Packed typed-array polygon storage and zero-allocation path tracing for luminous ribbons.
 *
 * Body quads occupy 8 doubles in `bodyCoords`; round joins and caps store only `(cx, cy, radius)`
 * in `circleCoords` (3 doubles instead of 48). Object-shaped `StudioFxLuminousRibbonPolygon` views
 * are materialized lazily only if a caller reads `plan.polygons`, keeping live drawing drafts free
 * of per-polygon object and frozen-array boxing.
 */

import { TAU } from "./studio-fx-brush-sampling";

export type LuminousPolygonRole =
  | "body"
  | "join"
  | "start-cap"
  | "end-cap";

export interface LuminousPolygonView {
  readonly points: readonly number[];
  readonly role: LuminousPolygonRole;
}

export interface LuminousPolygonPathSink {
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  closePath(): void;
}

export interface FxLuminousPolygonSlab {
  bodyCoords: Float64Array;
  bodyCount: number;
  circleCoords: Float64Array;
  circleCount: number;
  polyKind: Uint8Array;
  polyRole: Uint8Array;
  polyOffset: Int32Array;
  polygonCount: number;
  materialized: LuminousPolygonView[] | null;
  materializedValidCount: number;
  frozenMaterialized: readonly LuminousPolygonView[] | null;
}

const POLY_KIND_BODY = 0;
const POLY_KIND_CIRCLE = 1;
const BODY_FLOATS = 8;
const CIRCLE_FLOATS = 3;
const ROUND_STEPS = 24;
const ROUND_FLOATS = ROUND_STEPS * 2;
const QUANTIZE_SCALE = 10_000;

const ROLE_CODES: Record<LuminousPolygonRole, number> = {
  body: 0,
  join: 1,
  "start-cap": 2,
  "end-cap": 3,
};

const ROLE_NAMES: readonly LuminousPolygonRole[] = [
  "body",
  "join",
  "start-cap",
  "end-cap",
];

const ROUND_COS = new Float64Array(ROUND_STEPS);
const ROUND_SIN = new Float64Array(ROUND_STEPS);
for (let step = 0; step < ROUND_STEPS; step += 1) {
  const angle = TAU * step / ROUND_STEPS;
  ROUND_COS[step] = Math.cos(angle);
  ROUND_SIN[step] = Math.sin(angle);
}

const roundPointsScratch = new Float64Array(ROUND_FLOATS);
const bodyPointsScratch = new Float64Array(BODY_FLOATS);
const planSlabMap = new WeakMap<object, FxLuminousPolygonSlab>();

export function quantizeFxLuminous(value: number): number {
  const result = Math.round(value * QUANTIZE_SCALE) / QUANTIZE_SCALE;
  return result === 0 ? 0 : result;
}

function growFloat64(arr: Float64Array, used: number, needed: number, minCap: number): Float64Array {
  if (arr.length >= needed) return arr;
  let nextCap = Math.max(minCap, arr.length * 2);
  while (nextCap < needed) nextCap *= 2;
  const grown = new Float64Array(nextCap);
  grown.set(arr.subarray(0, used));
  return grown;
}

function growUint8(arr: Uint8Array, used: number, needed: number, minCap: number): Uint8Array {
  if (arr.length >= needed) return arr;
  let nextCap = Math.max(minCap, arr.length * 2);
  while (nextCap < needed) nextCap *= 2;
  const grown = new Uint8Array(nextCap);
  grown.set(arr.subarray(0, used));
  return grown;
}

function growInt32(arr: Int32Array, used: number, needed: number, minCap: number): Int32Array {
  if (arr.length >= needed) return arr;
  let nextCap = Math.max(minCap, arr.length * 2);
  while (nextCap < needed) nextCap *= 2;
  const grown = new Int32Array(nextCap);
  grown.set(arr.subarray(0, used));
  return grown;
}

export function createFxLuminousPolygonSlab(initialSectionCapacity = 16): FxLuminousPolygonSlab {
  const cap = Math.max(4, initialSectionCapacity);
  return {
    bodyCoords: new Float64Array(cap * BODY_FLOATS),
    bodyCount: 0,
    circleCoords: new Float64Array((cap + 2) * CIRCLE_FLOATS),
    circleCount: 0,
    polyKind: new Uint8Array(cap * 2 + 2),
    polyRole: new Uint8Array(cap * 2 + 2),
    polyOffset: new Int32Array(cap * 2 + 2),
    polygonCount: 0,
    materialized: null,
    materializedValidCount: 0,
    frozenMaterialized: null,
  };
}

export function resetFxLuminousPolygonSlab(slab: FxLuminousPolygonSlab): void {
  slab.bodyCount = 0;
  slab.circleCount = 0;
  slab.polygonCount = 0;
  slab.materializedValidCount = 0;
  slab.frozenMaterialized = null;
  if (slab.materialized) slab.materialized.length = 0;
}

export function truncateFxLuminousPolygonSlab(
  slab: FxLuminousPolygonSlab,
  targetPolygonCount: number,
): void {
  const currentCount = slab.polygonCount;
  if (targetPolygonCount >= currentCount) return;
  const clampedTarget = Math.max(0, targetPolygonCount);
  let bodies = slab.bodyCount;
  let circles = slab.circleCount;
  const kind = slab.polyKind;
  for (let index = currentCount - 1; index >= clampedTarget; index -= 1) {
    if (kind[index] === POLY_KIND_BODY) bodies -= 1;
    else circles -= 1;
  }
  slab.polygonCount = clampedTarget;
  slab.bodyCount = bodies;
  slab.circleCount = circles;
  if (slab.materializedValidCount > clampedTarget) {
    slab.materializedValidCount = clampedTarget;
  }
  if (slab.materialized && slab.materialized.length > clampedTarget) {
    slab.materialized.length = clampedTarget;
  }
  slab.frozenMaterialized = null;
}

function ensureMetaCapacity(slab: FxLuminousPolygonSlab, nextCount: number): void {
  const prev = slab.polygonCount;
  if (slab.polyKind.length >= nextCount) return;
  slab.polyKind = growUint8(slab.polyKind, prev, nextCount, 64);
  slab.polyRole = growUint8(slab.polyRole, prev, nextCount, 64);
  slab.polyOffset = growInt32(slab.polyOffset, prev, nextCount, 64);
}

function signedAreaArrayLike(points: ArrayLike<number>, len: number): number {
  if (len < 6) return 0;
  let area = 0;
  for (let index = 0; index + 3 < len; index += 2) {
    area += points[index]! * points[index + 3]!
      - points[index + 2]! * points[index + 1]!;
  }
  area += points[len - 2]! * points[1]! - points[0]! * points[len - 1]!;
  return area * 0.5;
}

function reversePairsInPlace(points: Float64Array, len: number): void {
  let left = 0;
  let right = len - 2;
  while (left < right) {
    const lx = points[left]!;
    const ly = points[left + 1]!;
    points[left] = points[right]!;
    points[left + 1] = points[right + 1]!;
    points[right] = lx;
    points[right + 1] = ly;
    left += 2;
    right -= 2;
  }
}

export function pushFxLuminousBodyQuad(
  slab: FxLuminousPolygonSlab,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  x3: number,
  y3: number,
): void {
  const bodyIndex = slab.bodyCount;
  const base = bodyIndex * BODY_FLOATS;
  const needed = base + BODY_FLOATS;
  if (slab.bodyCoords.length < needed) {
    slab.bodyCoords = growFloat64(slab.bodyCoords, base, needed, 64 * BODY_FLOATS);
  }
  const coords = slab.bodyCoords;
  coords[base] = x0;
  coords[base + 1] = y0;
  coords[base + 2] = x1;
  coords[base + 3] = y1;
  coords[base + 4] = x2;
  coords[base + 5] = y2;
  coords[base + 6] = x3;
  coords[base + 7] = y3;
  slab.bodyCount = bodyIndex + 1;

  const polyIndex = slab.polygonCount;
  ensureMetaCapacity(slab, polyIndex + 1);
  slab.polyKind[polyIndex] = POLY_KIND_BODY;
  slab.polyRole[polyIndex] = ROLE_CODES.body;
  slab.polyOffset[polyIndex] = base;
  slab.polygonCount = polyIndex + 1;
}

export function pushFxLuminousBodyFromSection(
  slab: FxLuminousPolygonSlab,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  fromRadius: number,
  toRadius: number,
  length: number,
): void {
  const dx = toX - fromX;
  const dy = toY - fromY;
  const invLen = 1 / length;
  const normalX = -dy * invLen;
  const normalY = dx * invLen;
  const r0x = normalX * fromRadius;
  const r0y = normalY * fromRadius;
  const r1x = normalX * toRadius;
  const r1y = normalY * toRadius;
  bodyPointsScratch[0] = quantizeFxLuminous(fromX - r0x);
  bodyPointsScratch[1] = quantizeFxLuminous(fromY - r0y);
  bodyPointsScratch[2] = quantizeFxLuminous(toX - r1x);
  bodyPointsScratch[3] = quantizeFxLuminous(toY - r1y);
  bodyPointsScratch[4] = quantizeFxLuminous(toX + r1x);
  bodyPointsScratch[5] = quantizeFxLuminous(toY + r1y);
  bodyPointsScratch[6] = quantizeFxLuminous(fromX + r0x);
  bodyPointsScratch[7] = quantizeFxLuminous(fromY + r0y);
  if (signedAreaArrayLike(bodyPointsScratch, BODY_FLOATS) < 0) {
    reversePairsInPlace(bodyPointsScratch, BODY_FLOATS);
  }
  pushFxLuminousBodyQuad(
    slab,
    bodyPointsScratch[0]!,
    bodyPointsScratch[1]!,
    bodyPointsScratch[2]!,
    bodyPointsScratch[3]!,
    bodyPointsScratch[4]!,
    bodyPointsScratch[5]!,
    bodyPointsScratch[6]!,
    bodyPointsScratch[7]!,
  );
}

export function pushFxLuminousCirclePolygon(
  slab: FxLuminousPolygonSlab,
  cx: number,
  cy: number,
  radius: number,
  role: "join" | "start-cap" | "end-cap",
): void {
  const circleIndex = slab.circleCount;
  const base = circleIndex * CIRCLE_FLOATS;
  const needed = base + CIRCLE_FLOATS;
  if (slab.circleCoords.length < needed) {
    slab.circleCoords = growFloat64(slab.circleCoords, base, needed, 64 * CIRCLE_FLOATS);
  }
  const coords = slab.circleCoords;
  coords[base] = cx;
  coords[base + 1] = cy;
  coords[base + 2] = radius;
  slab.circleCount = circleIndex + 1;

  const polyIndex = slab.polygonCount;
  ensureMetaCapacity(slab, polyIndex + 1);
  slab.polyKind[polyIndex] = POLY_KIND_CIRCLE;
  slab.polyRole[polyIndex] = ROLE_CODES[role];
  slab.polyOffset[polyIndex] = base;
  slab.polygonCount = polyIndex + 1;
}

function writeRoundCoordsToScratch(cx: number, cy: number, radius: number): void {
  for (let step = 0; step < ROUND_STEPS; step += 1) {
    const offset = step * 2;
    roundPointsScratch[offset] = quantizeFxLuminous(cx + ROUND_COS[step]! * radius);
    roundPointsScratch[offset + 1] = quantizeFxLuminous(cy + ROUND_SIN[step]! * radius);
  }
  if (radius < 0.01 && signedAreaArrayLike(roundPointsScratch, ROUND_FLOATS) < 0) {
    reversePairsInPlace(roundPointsScratch, ROUND_FLOATS);
  }
}

function materializePolygonAt(
  slab: FxLuminousPolygonSlab,
  index: number,
  freeze: boolean,
): LuminousPolygonView {
  const role = ROLE_NAMES[slab.polyRole[index]!]!;
  const offset = slab.polyOffset[index]!;
  let points: number[];
  if (slab.polyKind[index] === POLY_KIND_BODY) {
    const coords = slab.bodyCoords;
    points = [
      coords[offset]!, coords[offset + 1]!, coords[offset + 2]!, coords[offset + 3]!,
      coords[offset + 4]!, coords[offset + 5]!, coords[offset + 6]!, coords[offset + 7]!,
    ];
  } else {
    const coords = slab.circleCoords;
    writeRoundCoordsToScratch(coords[offset]!, coords[offset + 1]!, coords[offset + 2]!);
    points = new Array<number>(ROUND_FLOATS);
    for (let i = 0; i < ROUND_FLOATS; i += 1) points[i] = roundPointsScratch[i]!;
  }
  if (freeze) {
    Object.freeze(points);
    return Object.freeze({ points, role });
  }
  return { points, role };
}

export function readFxLuminousSlabPolygons(
  slab: FxLuminousPolygonSlab,
  freeze: boolean,
): readonly LuminousPolygonView[] {
  if (freeze) {
    if (slab.frozenMaterialized !== null) return slab.frozenMaterialized;
    const count = slab.polygonCount;
    const list = new Array<LuminousPolygonView>(count);
    for (let index = 0; index < count; index += 1) {
      list[index] = materializePolygonAt(slab, index, true);
    }
    const frozen = Object.freeze(list);
    slab.frozenMaterialized = frozen;
    return frozen;
  }
  const list = (slab.materialized ??= []);
  const count = slab.polygonCount;
  if (list.length > count) list.length = count;
  const valid = Math.min(slab.materializedValidCount, count);
  for (let index = valid; index < count; index += 1) {
    list[index] = materializePolygonAt(slab, index, false);
  }
  slab.materializedValidCount = count;
  return list;
}

export function registerFxLuminousPlanSlab(plan: object, slab: FxLuminousPolygonSlab): void {
  planSlabMap.set(plan, slab);
}

export function getFxLuminousPlanSlab(plan: object): FxLuminousPolygonSlab | undefined {
  return planSlabMap.get(plan);
}

export function traceFxLuminousPolygonSlabRange(
  sink: LuminousPolygonPathSink,
  slab: FxLuminousPolygonSlab,
  fromPolygonIndex: number,
  toPolygonIndex: number,
): void {
  const from = Math.max(0, Math.min(fromPolygonIndex, slab.polygonCount));
  const to = Math.max(from, Math.min(toPolygonIndex, slab.polygonCount));
  const kind = slab.polyKind;
  const offsets = slab.polyOffset;
  const bodyCoords = slab.bodyCoords;
  const circleCoords = slab.circleCoords;
  for (let index = from; index < to; index += 1) {
    const offset = offsets[index]!;
    if (kind[index] === POLY_KIND_BODY) {
      sink.moveTo(bodyCoords[offset]!, bodyCoords[offset + 1]!);
      sink.lineTo(bodyCoords[offset + 2]!, bodyCoords[offset + 3]!);
      sink.lineTo(bodyCoords[offset + 4]!, bodyCoords[offset + 5]!);
      sink.lineTo(bodyCoords[offset + 6]!, bodyCoords[offset + 7]!);
      sink.closePath();
      continue;
    }
    const cx = circleCoords[offset]!;
    const cy = circleCoords[offset + 1]!;
    const radius = circleCoords[offset + 2]!;
    if (radius >= 0.01) {
      sink.moveTo(
        quantizeFxLuminous(cx + ROUND_COS[0]! * radius),
        quantizeFxLuminous(cy + ROUND_SIN[0]! * radius),
      );
      for (let step = 1; step < ROUND_STEPS; step += 1) {
        sink.lineTo(
          quantizeFxLuminous(cx + ROUND_COS[step]! * radius),
          quantizeFxLuminous(cy + ROUND_SIN[step]! * radius),
        );
      }
      sink.closePath();
      continue;
    }
    writeRoundCoordsToScratch(cx, cy, radius);
    sink.moveTo(roundPointsScratch[0]!, roundPointsScratch[1]!);
    for (let pt = 2; pt < ROUND_FLOATS; pt += 2) {
      sink.lineTo(roundPointsScratch[pt]!, roundPointsScratch[pt + 1]!);
    }
    sink.closePath();
  }
}
