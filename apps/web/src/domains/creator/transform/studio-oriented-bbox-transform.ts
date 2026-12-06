/**
 * 오브젝트 회전 방향에 맞춘 바운딩 박스(OBB) 추출 및 로컬 축 기반 변형 엔진.
 *
 * 회전된 레이어·선택 오브젝트를 캔버스 축이 아닌 오브젝트 고유의 주축(OBB)에 맞춰
 * 스케일·회전·이동하고, 필요 시 축 정렬 바운딩 박스(AABB)로 재설정한다.
 */

import {
  applyCornerPinTransform,
  type CornerPinPoint,
  type CornerPinQuad,
  type CornerPinTransformOptions,
} from "./studio-corner-pin-transform";
import type { StudioImageDataLike } from "../studio-filters";

export interface OrientedBoundingBox {
  readonly center: CornerPinPoint;
  readonly width: number;
  readonly height: number;
  readonly angleRad: number;
  readonly angleDeg: number;
  readonly axisU: CornerPinPoint;
  readonly axisV: CornerPinPoint;
  readonly corners: CornerPinQuad;
}

export interface OrientedBboxComputeOptions { readonly paddingPx?: number; readonly minExtent?: number }
export interface OrientedBboxImageOptions extends OrientedBboxComputeOptions { readonly alphaThreshold?: number }
export interface OrientedBboxTransformSpec {
  readonly scaleU?: number; readonly scaleV?: number;
  readonly deltaAngleDeg?: number; readonly translateX?: number; readonly translateY?: number;
  readonly pivot?: CornerPinPoint; readonly clampMinExtent?: number;
}
export interface OrientedBboxRasterOptions extends CornerPinTransformOptions { readonly clipToTargetObb?: boolean }

function normalizeAngleRad(rad: number): number {
  let a = rad % (Math.PI * 2);
  if (a <= -Math.PI) a += Math.PI * 2;
  if (a > Math.PI) a -= Math.PI * 2;
  return Object.is(a, -0) ? 0 : a;
}

export function buildOrientedBoundingBox(
  center: CornerPinPoint,
  width: number,
  height: number,
  angleRad: number,
): OrientedBoundingBox {
  const safeAngle = normalizeAngleRad(Number.isFinite(angleRad) ? angleRad : 0);
  const safeW = Number.isFinite(width) ? Math.max(1e-3, width) : 1;
  const safeH = Number.isFinite(height) ? Math.max(1e-3, height) : 1;
  const cos = Math.cos(safeAngle);
  const sin = Math.sin(safeAngle);
  const axisU: CornerPinPoint = { x: cos, y: sin };
  const axisV: CornerPinPoint = { x: -sin, y: cos };
  const hw = safeW * 0.5;
  const hh = safeH * 0.5;
  return {
    center: { x: center.x, y: center.y },
    width: safeW,
    height: safeH,
    angleRad: safeAngle,
    angleDeg: (safeAngle * 180) / Math.PI,
    axisU,
    axisV,
    corners: {
      topLeft: { x: center.x - axisU.x * hw - axisV.x * hh, y: center.y - axisU.y * hw - axisV.y * hh },
      topRight: { x: center.x + axisU.x * hw - axisV.x * hh, y: center.y + axisU.y * hw - axisV.y * hh },
      bottomRight: { x: center.x + axisU.x * hw + axisV.x * hh, y: center.y + axisU.y * hw + axisV.y * hh },
      bottomLeft: { x: center.x - axisU.x * hw + axisV.x * hh, y: center.y - axisU.y * hw + axisV.y * hh },
    },
  };
}

function convexHull2d(points: readonly CornerPinPoint[]): readonly CornerPinPoint[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const deduped: CornerPinPoint[] = [];
  for (const pt of sorted) {
    const last = deduped[deduped.length - 1];
    if (!last || Math.abs(last.x - pt.x) > 1e-6 || Math.abs(last.y - pt.y) > 1e-6) {
      deduped.push(pt);
    }
  }
  if (deduped.length <= 2) return deduped;
  const cross = (o: CornerPinPoint, a: CornerPinPoint, b: CornerPinPoint) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

  const lower: CornerPinPoint[] = [];
  for (const p of deduped) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: CornerPinPoint[] = [];
  for (let i = deduped.length - 1; i >= 0; i--) {
    const p = deduped[i]!;
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0) upper.pop();
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return [...lower, ...upper];
}

function projectHullBox(hull: readonly CornerPinPoint[], angleRad: number, padding: number, minExtent: number): OrientedBoundingBox {
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const pt of hull) {
    const u = pt.x * cos + pt.y * sin;
    const v = -pt.x * sin + pt.y * cos;
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }
  const cu = (minU + maxU) * 0.5;
  const cv = (minV + maxV) * 0.5;
  const center = { x: cu * cos - cv * sin, y: cu * sin + cv * cos };
  const width = Math.max(minExtent, maxU - minU + padding * 2);
  const height = Math.max(minExtent, maxV - minV + padding * 2);
  return buildOrientedBoundingBox(center, width, height, angleRad);
}

/** 점 집합의 볼록 껍질 변을 순회해 최소 면적 회전 바운딩 박스(OBB)를 계산한다. */
export function computeOrientedBoundingBoxFromPoints(
  points: readonly CornerPinPoint[],
  options: OrientedBboxComputeOptions = {},
): OrientedBoundingBox {
  const padding = Number.isFinite(options.paddingPx) ? Math.max(0, options.paddingPx!) : 0;
  const minExtent = Number.isFinite(options.minExtent) ? Math.max(1e-3, options.minExtent!) : 1;
  const valid = points.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  if (valid.length === 0) return buildOrientedBoundingBox({ x: 0, y: 0 }, minExtent, minExtent, 0);
  if (valid.length === 1) return buildOrientedBoundingBox(valid[0]!, Math.max(minExtent, padding * 2), Math.max(minExtent, padding * 2), 0);

  const hull = convexHull2d(valid);
  if (hull.length <= 2) {
    const p0 = hull[0]!;
    const p1 = hull[hull.length - 1]!;
    let angle = Math.atan2(p1.y - p0.y, p1.x - p0.x);
    if (Math.abs(angle) > Math.PI * 0.5) angle = normalizeAngleRad(angle + Math.PI);
    return projectHullBox(hull, angle, padding, minExtent);
  }

  let best: OrientedBoundingBox | null = null;
  let bestArea = Infinity;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i]!;
    const b = hull[(i + 1) % hull.length]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    if (dx * dx + dy * dy <= 1e-12) continue;
    let angle = Math.atan2(dy, dx);
    if (angle <= -Math.PI * 0.5) angle += Math.PI;
    if (angle > Math.PI * 0.5) angle -= Math.PI;
    const candidate = projectHullBox(hull, angle, padding, minExtent);
    const area = candidate.width * candidate.height;
    const better =
      area < bestArea - 1e-6 ||
      (Math.abs(area - bestArea) <= 1e-6 && best !== null && Math.abs(candidate.angleRad) < Math.abs(best.angleRad));
    if (better) {
      bestArea = area;
      best = candidate;
    }
  }
  return best ?? projectHullBox(hull, 0, padding, minExtent);
}

/** RGBA 이미지 전경(알파 임계값 이상)의 주사선 경계를 추출해 OBB를 계산한다. */
export function computeOrientedBoundingBoxFromImage(
  image: StudioImageDataLike,
  options: OrientedBboxImageOptions = {},
): OrientedBoundingBox {
  const { width, height, data } = image;
  const threshold = Number.isFinite(options.alphaThreshold) ? Math.max(1, Math.min(255, Math.round(options.alphaThreshold!))) : 8;
  const edgePoints: CornerPinPoint[] = [];
  for (let y = 0; y < height; y++) {
    let minX = -1;
    let maxX = -1;
    const rowOff = y * width * 4;
    for (let x = 0; x < width; x++) {
      if ((data[rowOff + x * 4 + 3] ?? 0) >= threshold) {
        if (minX < 0) minX = x;
        maxX = x;
      }
    }
    if (minX >= 0) {
      edgePoints.push({ x: minX, y }, { x: minX, y: y + 1 }, { x: maxX + 1, y }, { x: maxX + 1, y: y + 1 });
    }
  }
  if (edgePoints.length === 0) {
    return buildOrientedBoundingBox({ x: width * 0.5, y: height * 0.5 }, Math.max(1, options.minExtent ?? 1), Math.max(1, options.minExtent ?? 1), 0);
  }
  return computeOrientedBoundingBoxFromPoints(edgePoints, options);
}

/** OBB의 로컬 U/V 축을 기준으로 스케일, 회전, 이동을 적용한다. */
export function transformOrientedBoundingBox(
  obb: OrientedBoundingBox,
  spec: OrientedBboxTransformSpec,
): OrientedBoundingBox {
  const scaleU = Number.isFinite(spec.scaleU) ? spec.scaleU! : 1;
  const scaleV = Number.isFinite(spec.scaleV) ? spec.scaleV! : 1;
  const deltaRad = ((Number.isFinite(spec.deltaAngleDeg) ? spec.deltaAngleDeg! : 0) * Math.PI) / 180;
  const tx = Number.isFinite(spec.translateX) ? spec.translateX! : 0;
  const ty = Number.isFinite(spec.translateY) ? spec.translateY! : 0;
  const minExt = Number.isFinite(spec.clampMinExtent) ? Math.max(1e-3, spec.clampMinExtent!) : 1;
  const pivot = spec.pivot ?? obb.center;

  const dcX = obb.center.x - pivot.x;
  const dcY = obb.center.y - pivot.y;
  const pu = (dcX * obb.axisU.x + dcY * obb.axisU.y) * scaleU;
  const pv = (dcX * obb.axisV.x + dcY * obb.axisV.y) * scaleV;

  const nextAngle = normalizeAngleRad(obb.angleRad + deltaRad);
  const cos = Math.cos(nextAngle);
  const sin = Math.sin(nextAngle);
  const nextCenter: CornerPinPoint = {
    x: pivot.x + pu * cos - pv * sin + tx,
    y: pivot.y + pu * sin + pv * cos + ty,
  };
  return buildOrientedBoundingBox(
    nextCenter,
    Math.max(minExt, obb.width * Math.abs(scaleU)),
    Math.max(minExt, obb.height * Math.abs(scaleV)),
    nextAngle,
  );
}

/** OBB 핸들을 캔버스 축 정렬 바운딩 박스(AABB) 또는 회전 0도 상태로 재설정한다. */
export function resetOrientedBoundingBox(
  obb: OrientedBoundingBox,
  mode: "tight-aabb" | "unrotate" = "tight-aabb",
): OrientedBoundingBox {
  if (mode === "unrotate") return buildOrientedBoundingBox(obb.center, obb.width, obb.height, 0);
  const pts = [obb.corners.topLeft, obb.corners.topRight, obb.corners.bottomRight, obb.corners.bottomLeft];
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return buildOrientedBoundingBox({ x: (minX + maxX) * 0.5, y: (minY + maxY) * 0.5 }, maxX - minX, maxY - minY, 0);
}

export function toLocalObbCoordinates(point: CornerPinPoint, obb: OrientedBoundingBox): CornerPinPoint {
  const dx = point.x - obb.center.x;
  const dy = point.y - obb.center.y;
  return { x: dx * obb.axisU.x + dy * obb.axisU.y, y: dx * obb.axisV.x + dy * obb.axisV.y };
}

export function pointInOrientedBoundingBox(point: CornerPinPoint, obb: OrientedBoundingBox, marginPx = 0): boolean {
  const local = toLocalObbCoordinates(point, obb);
  return Math.abs(local.x) <= obb.width * 0.5 + marginPx && Math.abs(local.y) <= obb.height * 0.5 + marginPx;
}

/** 원본 OBB 영역의 래스터 픽셀을 목표 OBB 사각형으로 변환·리샘플링한다. */
export function applyOrientedBboxTransform(
  source: StudioImageDataLike,
  sourceObb: OrientedBoundingBox,
  targetObb: OrientedBoundingBox,
  options: OrientedBboxRasterOptions = {},
): StudioImageDataLike {
  const result = applyCornerPinTransform(source, targetObb.corners, {
    ...options,
    sourceQuad: options.sourceQuad ?? sourceObb.corners,
  });
  if (options.clipToTargetObb === false) return result;
  const clipped = new Uint8ClampedArray(result.data);
  for (let y = 0; y < result.height; y++) {
    for (let x = 0; x < result.width; x++) {
      if (!pointInOrientedBoundingBox({ x: x + 0.5, y: y + 0.5 }, targetObb, 0.5)) {
        const off = (y * result.width + x) * 4;
        clipped[off] = clipped[off + 1] = clipped[off + 2] = clipped[off + 3] = 0;
      }
    }
  }
  return { width: result.width, height: result.height, data: clipped };
}
