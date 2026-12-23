/** 닫힌 도형의 윤곽을 점으로 편다. 칼로 자르는 계산은 `studio-stroke-knife.ts`에 있다. */

import {
  effectiveCornerRadius,
  normalizeShapeParams,
  polygonPathNodeLayoutInBounds,
} from "../brush/studio-stroke-shapes";

export interface ClosedShapeOutlineOptions {
  readonly polygonSides?: number;
  readonly starPoints?: number;
  readonly starInnerRatio?: number;
  readonly cornerRadius?: number;
}

function closeLoop(points: readonly number[]): number[] {
  if (points.length < 4) return [...points];
  return [...points, points[0] ?? 0, points[1] ?? 0];
}

function shapeBounds(points: readonly number[]): { minX: number; minY: number; maxX: number; maxY: number } | null {
  const count = Math.floor(points.length / 2);
  if (count < 2) return null;
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (let index = 0; index < count; index += 1) {
    const x = points[index * 2] ?? 0;
    const y = points[index * 2 + 1] ?? 0;
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  if (!(maxX > minX) || !(maxY > minY)) return null;
  return { minX, minY, maxX, maxY };
}

function appendQuarterArc(
  outline: number[],
  centerX: number,
  centerY: number,
  radius: number,
  startAngle: number,
  endAngle: number,
) {
  const steps = Math.max(4, Math.min(12, Math.ceil(radius / 2)));
  for (let step = 1; step < steps; step += 1) {
    const angle = startAngle + ((endAngle - startAngle) * step) / steps;
    outline.push(centerX + radius * Math.cos(angle), centerY + radius * Math.sin(angle));
  }
}

function roundedRectOutline(
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  cornerRadius: number,
): number[] {
  const { minX, minY, maxX, maxY } = bounds;
  const width = maxX - minX;
  const height = maxY - minY;
  const radius = effectiveCornerRadius(width, height, cornerRadius);
  if (radius < 0.5) return [minX, minY, maxX, minY, maxX, maxY, minX, maxY, minX, minY];
  const outline = [minX + radius, minY, maxX - radius, minY];
  appendQuarterArc(outline, maxX - radius, minY + radius, radius, -Math.PI / 2, 0);
  outline.push(maxX, minY + radius, maxX, maxY - radius);
  appendQuarterArc(outline, maxX - radius, maxY - radius, radius, 0, Math.PI / 2);
  outline.push(maxX - radius, maxY, minX + radius, maxY);
  appendQuarterArc(outline, minX + radius, maxY - radius, radius, Math.PI / 2, Math.PI);
  outline.push(minX, maxY - radius, minX, minY + radius);
  appendQuarterArc(outline, minX + radius, minY + radius, radius, Math.PI, Math.PI * 1.5);
  return closeLoop(outline);
}

function polygonOutline(bounds: { minX: number; minY: number; maxX: number; maxY: number }, sides: number): number[] {
  const width = bounds.maxX - bounds.minX;
  const height = bounds.maxY - bounds.minY;
  const layout = polygonPathNodeLayoutInBounds(bounds.minX, bounds.minY, width, height, sides);
  const world: number[] = [];
  for (let index = 0; index < layout.points.length; index += 2) {
    world.push((layout.points[index] ?? 0) + layout.x, (layout.points[index + 1] ?? 0) + layout.y);
  }
  return closeLoop(world);
}

function starOutline(
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  points: number,
  innerRatio: number,
): number[] {
  const centerX = (bounds.minX + bounds.maxX) / 2;
  const centerY = (bounds.minY + bounds.maxY) / 2;
  const outer = Math.max(0.1, Math.min(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY) / 2);
  const inner = Math.max(0.1, outer * innerRatio);
  const count = Math.max(3, Math.round(points));
  const outline: number[] = [];
  for (let index = 0; index < count * 2; index += 1) {
    const radius = index % 2 === 0 ? outer : inner;
    const angle = -Math.PI / 2 + (index * Math.PI) / count;
    outline.push(centerX + radius * Math.cos(angle), centerY + radius * Math.sin(angle));
  }
  return closeLoop(outline);
}

/** 도형의 두 꼭짓점을 화면에 보이는 닫힌 테두리 점으로 펼친다. */
export function closedShapeOutlinePoints(
  kind: string | undefined,
  points: readonly number[],
  options: ClosedShapeOutlineOptions = {},
): number[] | null {
  const bounds = shapeBounds(points);
  if (!bounds) return null;
  if (kind === "rect") {
    return roundedRectOutline(bounds, normalizeShapeParams(options).cornerRadius);
  }
  if (kind === "ellipse") {
    const centerX = (bounds.minX + bounds.maxX) / 2;
    const centerY = (bounds.minY + bounds.maxY) / 2;
    const radiusX = (bounds.maxX - bounds.minX) / 2;
    const radiusY = (bounds.maxY - bounds.minY) / 2;
    const steps = 24;
    const outline: number[] = [];
    for (let step = 0; step <= steps; step += 1) {
      const angle = (step / steps) * Math.PI * 2;
      outline.push(centerX + radiusX * Math.cos(angle), centerY + radiusY * Math.sin(angle));
    }
    return outline;
  }
  if (kind === "triangle") return polygonOutline(bounds, 3);
  if (kind === "polygon") return polygonOutline(bounds, normalizeShapeParams(options).polygonSides);
  if (kind === "star") {
    const { starPoints, starInnerRatio } = normalizeShapeParams(options);
    return starOutline(bounds, starPoints, starInnerRatio);
  }
  return null;
}
