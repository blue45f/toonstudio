/**
 * Pure geometry helpers for Studio Path Boolean (`studio-path-boolean.ts`).
 *
 * Keeps polygonization, AABB fast-rejection, precomputed-trig ring/SVG rotation,
 * point-in-ring hierarchy tests, and keyhole hole-bridging isolated from the top-level
 * path-boolean adapter without back-importing the parent module.
 */

import {
  effectiveCornerRadius,
  normalizeShapeParams,
} from "../brush/studio-stroke-shapes";
import {
  ringSignedArea,
  round2,
  type StudioPathPolygon,
  type StudioPathRing,
} from "../vector/studio-polygon-union";

/** 결합 가능한 도형 종류 — 면이 없는 line/arrow 는 제외. */
export type StudioPathBooleanShapeKind =
  | "rect"
  | "ellipse"
  | "star"
  | "triangle"
  | "polygon"
  | "freehand";

/**
 * 도형 지오메트리 스펙 — DrawEl 저장 형태 그대로.
 *  - rect/ellipse/star/triangle/polygon: points = 드래그 시작/끝 두 모서리 [x1,y1,x2,y2]
 *  - freehand: points 가 곧 닫힌 폐곡선 링
 *  - rotationDeg: bbox 중심 기준 회전(도)
 */
export interface StudioPathBooleanShapeSpec {
  kind: StudioPathBooleanShapeKind;
  points: readonly number[];
  /** DrawEl.shapeParams 원본 — normalizeShapeParams 로 안전 정규화된다. */
  shapeParams?: unknown;
  rotationDeg?: number;
}

export interface StudioPathBooleanBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface StudioPathBooleanAabb {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

export type StudioSvgPathCommand =
  | { readonly op: "M" | "L"; readonly x: number; readonly y: number }
  | {
      readonly op: "C";
      readonly c1x: number;
      readonly c1y: number;
      readonly c2x: number;
      readonly c2y: number;
      readonly x: number;
      readonly y: number;
    }
  | { readonly op: "Z" };

export const STUDIO_PATH_BOOLEAN_MIN_CURVE_SEGMENTS = 64;
export const STUDIO_PATH_BOOLEAN_MAX_CURVE_SEGMENTS = 512;
/** bbox 한 변이 이보다 짧으면 면적 없는 도형으로 거부. */
export const STUDIO_PATH_BOOLEAN_MIN_SPAN = 0.01;
const CIRCLE_CUBIC_KAPPA = 0.552_284_749_830_793_6;

export function isFiniteNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

/** 평탄 [x0,y0,...] 링의 부호 있는 넓이(신발끈 공식 ÷2). 끝에 반복된 닫힘 정점은 0 기여. */
export function studioPathSignedArea(flat: readonly number[]): number {
  const n = Math.floor(flat.length / 2);
  if (n < 3) return 0;
  let doubled = 0;
  for (let i = 0; i < n; i += 1) {
    const j = (i + 1) % n;
    doubled += flat[i * 2]! * flat[j * 2 + 1]! - flat[j * 2]! * flat[i * 2 + 1]!;
  }
  return doubled / 2;
}

export function polygonAabb(rings: readonly StudioPathRing[]): StudioPathBooleanAabb | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let r = 0; r < rings.length; r += 1) {
    const ring = rings[r]!;
    for (let i = 0; i < ring.length; i += 1) {
      const point = ring[i]!;
      const x = point[0];
      const y = point[1];
      if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  if (
    !Number.isFinite(minX)
    || !Number.isFinite(minY)
    || !Number.isFinite(maxX)
    || !Number.isFinite(maxY)
  ) {
    return null;
  }
  return { minX, minY, maxX, maxY };
}

/** Strict AABB separation check — touching boundaries (maxX === minX) are NOT treated as disjoint. */
export function aabbsStrictlyDisjoint(
  a: StudioPathBooleanAabb | null,
  b: StudioPathBooleanAabb | null,
): boolean {
  if (!a || !b) return true;
  return a.maxX < b.minX || b.maxX < a.minX || a.maxY < b.minY || b.maxY < a.minY;
}

export function ringBounds(rings: readonly StudioPathRing[]): StudioPathBooleanBounds {
  const aabb = polygonAabb(rings);
  if (!aabb) return { x: 0, y: 0, width: 0, height: 0 };
  return {
    x: round2(aabb.minX),
    y: round2(aabb.minY),
    width: round2(aabb.maxX - aabb.minX),
    height: round2(aabb.maxY - aabb.minY),
  };
}

export function rotateRing(ring: StudioPathRing, cx: number, cy: number, deg: number): StudioPathRing {
  if (deg % 360 === 0) return ring.slice();
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const out: StudioPathRing = [];
  for (let i = 0; i < ring.length; i += 1) {
    const point = ring[i]!;
    const dx = point[0] - cx;
    const dy = point[1] - cy;
    out.push([cx + dx * cos - dy * sin, cy + dx * sin + dy * cos]);
  }
  return out;
}

export function flatToRing(flat: readonly number[]): StudioPathRing {
  const count = Math.floor(flat.length / 2);
  const ring: StudioPathRing = [];
  for (let i = 0; i < count; i += 1) {
    ring.push([flat[i * 2]!, flat[i * 2 + 1]!]);
  }
  return ring;
}

export function clampCurveSegments(raw: number | undefined): number {
  if (!isFiniteNumber(raw)) return STUDIO_PATH_BOOLEAN_MIN_CURVE_SEGMENTS;
  return Math.min(
    STUDIO_PATH_BOOLEAN_MAX_CURVE_SEGMENTS,
    Math.max(STUDIO_PATH_BOOLEAN_MIN_CURVE_SEGMENTS, Math.round(raw)),
  );
}

export function ellipseRing(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  segments: number,
): StudioPathRing {
  const ring: StudioPathRing = [];
  const step = (2 * Math.PI) / segments;
  for (let i = 0; i < segments; i += 1) {
    const angle = -Math.PI / 2 + i * step;
    ring.push([cx + rx * Math.cos(angle), cy + ry * Math.sin(angle)]);
  }
  return ring;
}

export function roundedRectRing(
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
  curveSegments: number,
): StudioPathRing {
  if (radius <= 0) {
    return [
      [x, y],
      [x + width, y],
      [x + width, y + height],
      [x, y + height],
    ];
  }
  const cornerSegments = Math.max(2, Math.round(curveSegments / 4));
  const ring: StudioPathRing = [];
  const step = Math.PI / 2 / cornerSegments;
  const corner = (cx: number, cy: number, fromAngle: number): void => {
    for (let i = 0; i <= cornerSegments; i += 1) {
      const angle = fromAngle + step * i;
      ring.push([cx + radius * Math.cos(angle), cy + radius * Math.sin(angle)]);
    }
  };
  corner(x + radius, y + radius, Math.PI);
  corner(x + width - radius, y + radius, -Math.PI / 2);
  corner(x + width - radius, y + height - radius, 0);
  corner(x + radius, y + height - radius, Math.PI / 2);
  return ring;
}

function pathNumber(value: number): string {
  const rounded = Math.round(value * 1_000) / 1_000;
  if (Object.is(rounded, -0)) return "0";
  return Number.isInteger(rounded)
    ? String(rounded)
    : rounded.toFixed(3).replace(/(?:\.0+|(\.\d+?)0+)$/u, "$1");
}

export function rotateSvgPathCommands(
  commands: readonly StudioSvgPathCommand[],
  cx: number,
  cy: number,
  rotationDeg: number,
): StudioSvgPathCommand[] {
  if (rotationDeg % 360 === 0) return [...commands];
  const radians = (rotationDeg * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const out: StudioSvgPathCommand[] = [];
  for (let i = 0; i < commands.length; i += 1) {
    const command = commands[i]!;
    if (command.op === "Z") {
      out.push(command);
      continue;
    }
    const dx = command.x - cx;
    const dy = command.y - cy;
    const x = cx + dx * cos - dy * sin;
    const y = cy + dx * sin + dy * cos;
    if (command.op !== "C") {
      out.push({ op: command.op, x, y });
      continue;
    }
    const d1x = command.c1x - cx;
    const d1y = command.c1y - cy;
    const d2x = command.c2x - cx;
    const d2y = command.c2y - cy;
    out.push({
      op: "C",
      c1x: cx + d1x * cos - d1y * sin,
      c1y: cy + d1x * sin + d1y * cos,
      c2x: cx + d2x * cos - d2y * sin,
      c2y: cy + d2x * sin + d2y * cos,
      x,
      y,
    });
  }
  return out;
}

export function svgPathData(commands: readonly StudioSvgPathCommand[]): string {
  return commands.map((command) => {
    if (command.op === "Z") return "Z";
    if (command.op === "C") {
      return `C ${pathNumber(command.c1x)} ${pathNumber(command.c1y)} ${pathNumber(command.c2x)} ${pathNumber(command.c2y)} ${pathNumber(command.x)} ${pathNumber(command.y)}`;
    }
    return `${command.op} ${pathNumber(command.x)} ${pathNumber(command.y)}`;
  }).join(" ");
}

export function ringPathCommands(ring: StudioPathRing): StudioSvgPathCommand[] {
  if (ring.length === 0) return [];
  const out: StudioSvgPathCommand[] = [{ op: "M", x: ring[0]![0], y: ring[0]![1] }];
  for (let i = 1; i < ring.length; i += 1) {
    out.push({ op: "L", x: ring[i]![0], y: ring[i]![1] });
  }
  out.push({ op: "Z" });
  return out;
}

export function buildCubicShapeSvgPathCommands(
  kind: "ellipse" | "rect",
  x: number,
  y: number,
  width: number,
  height: number,
  shapeParams: unknown,
): StudioSvgPathCommand[] {
  const cx = x + width / 2;
  const cy = y + height / 2;
  if (kind === "ellipse") {
    const rx = width / 2;
    const ry = height / 2;
    const kx = rx * CIRCLE_CUBIC_KAPPA;
    const ky = ry * CIRCLE_CUBIC_KAPPA;
    return [
      { op: "M", x: cx, y },
      { op: "C", c1x: cx + kx, c1y: y, c2x: x + width, c2y: cy - ky, x: x + width, y: cy },
      { op: "C", c1x: x + width, c1y: cy + ky, c2x: cx + kx, c2y: y + height, x: cx, y: y + height },
      { op: "C", c1x: cx - kx, c1y: y + height, c2x: x, c2y: cy + ky, x, y: cy },
      { op: "C", c1x: x, c1y: cy - ky, c2x: cx - kx, c2y: y, x: cx, y },
      { op: "Z" },
    ];
  }
  const params = normalizeShapeParams(shapeParams);
  const radius = effectiveCornerRadius(width, height, params.cornerRadius);
  if (radius <= 0) {
    return ringPathCommands([
      [x, y],
      [x + width, y],
      [x + width, y + height],
      [x, y + height],
    ]);
  }
  const k = radius * CIRCLE_CUBIC_KAPPA;
  return [
    { op: "M", x: x + radius, y },
    { op: "L", x: x + width - radius, y },
    { op: "C", c1x: x + width - radius + k, c1y: y, c2x: x + width, c2y: y + radius - k, x: x + width, y: y + radius },
    { op: "L", x: x + width, y: y + height - radius },
    { op: "C", c1x: x + width, c1y: y + height - radius + k, c2x: x + width - radius + k, c2y: y + height, x: x + width - radius, y: y + height },
    { op: "L", x: x + radius, y: y + height },
    { op: "C", c1x: x + radius - k, c1y: y + height, c2x: x, c2y: y + height - radius + k, x, y: y + height - radius },
    { op: "L", x, y: y + radius },
    { op: "C", c1x: x, c1y: y + radius - k, c2x: x + radius - k, c2y: y, x: x + radius, y },
    { op: "Z" },
  ];
}

export function pointInRing(point: [number, number], ring: StudioPathRing): boolean {
  let inside = false;
  const [x, y] = point;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index++) {
    const [xi, yi] = ring[index]!;
    const [xj, yj] = ring[previous]!;
    const intersects = (yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

export function containmentProbe(ring: StudioPathRing): [number, number] {
  const first = ring[0]!;
  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < ring.length; i += 1) {
    sumX += ring[i]![0];
    sumY += ring[i]![1];
  }
  const cx = sumX / ring.length;
  const cy = sumY / ring.length;
  return [
    first[0] + (cx - first[0]) * 0.000_001,
    first[1] + (cy - first[1]) * 0.000_001,
  ];
}

/**
 * 구멍 링을 외곽 링에 폭 0 브리지로 잇는 키홀 처리. 구멍은 외곽과 반대 방향으로 순회해
 * nonzero 채움 규칙에서도 뚫린 채 그려진다.
 */
export function keyholePolygon(polygon: StudioPathPolygon): StudioPathRing {
  let ring = [...polygon[0]!];
  const outerSign = Math.sign(ringSignedArea(ring)) || 1;
  for (let h = 1; h < polygon.length; h += 1) {
    let hole = [...polygon[h]!];
    if (Math.sign(ringSignedArea(hole)) === outerSign) hole = hole.slice().reverse();
    let holeAnchor = 0;
    for (let i = 1; i < hole.length; i += 1) {
      const [hx, hy] = hole[i]!;
      const [bx, by] = hole[holeAnchor]!;
      if (hx > bx || (hx === bx && hy < by)) holeAnchor = i;
    }
    let ringAnchor = 0;
    let bestDistance = Infinity;
    const anchorX = hole[holeAnchor]![0];
    const anchorY = hole[holeAnchor]![1];
    for (let i = 0; i < ring.length; i += 1) {
      const dx = ring[i]![0] - anchorX;
      const dy = ring[i]![1] - anchorY;
      const distance = dx * dx + dy * dy;
      if (distance < bestDistance) {
        bestDistance = distance;
        ringAnchor = i;
      }
    }
    const holeCycle: StudioPathRing = [];
    for (let step = 0; step <= hole.length; step += 1) {
      holeCycle.push(hole[(holeAnchor + step) % hole.length]!);
    }
    ring = [...ring.slice(0, ringAnchor + 1), ...holeCycle, ring[ringAnchor]!, ...ring.slice(ringAnchor + 1)];
  }
  return ring;
}
