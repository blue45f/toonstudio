/**
 * SoA 씬 그래프 전용 정확한 OBB(Oriented Bounding Box) 포인트·SAT 마키 히트 테스트 및
 * 깊이 무제한·단일 유효 스케일 중첩 그룹 강체 변환 커널.
 */

import {
  MAX_NODE_DIMENSION,
  MAX_WORLD_COORD,
  NODE_FLAG_ACTIVE,
  NODE_FLAG_LOCKED,
  NODE_FLAG_VISIBLE,
  NO_PARENT_INDEX,
  SCENE_NODE_KIND_TO_CODE,
  clampFinite,
  normalizeAngleRad,
  type SoaSceneGraph,
} from "./soa-scene-graph-and-hit-test";

export interface ObbHitTestOptions {
  readonly includeLocked?: boolean;
  readonly includeGroups?: boolean;
  readonly hitSlopPx?: number;
}

export interface ObbPointHitResult {
  readonly nodeIndex: number;
  readonly localX: number;
  readonly localY: number;
  readonly zOrder: number;
}

export interface MarqueeRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface ObbMarqueeOptions {
  readonly mode?: "intersects" | "contained";
  readonly includeLocked?: boolean;
  readonly includeGroups?: boolean;
}

export interface GroupRigidTransformInput {
  readonly translateX?: number;
  readonly translateY?: number;
  readonly rotateDeltaRad?: number;
  readonly scaleFactor?: number;
  readonly pivotX?: number;
  readonly pivotY?: number;
}

export interface GroupRigidTransformResult {
  readonly ok: boolean;
  readonly affectedIndices: readonly number[];
  readonly effectiveScale: number;
  readonly pivotX: number;
  readonly pivotY: number;
  readonly reason?: string;
}

/** 정확한 OBB 포인트 히트 테스트(최상위 zOrder 우선, 로컬 역회전 cos(-θ)/sin(-θ)). */
export function hitTestPointObb(
  graph: SoaSceneGraph,
  worldX: number,
  worldY: number,
  options?: ObbHitTestOptions,
): ObbPointHitResult | null {
  if (!Number.isFinite(worldX) || !Number.isFinite(worldY)) return null;
  const includeLocked = options?.includeLocked ?? false;
  const includeGroups = options?.includeGroups ?? false;
  const hitSlop = clampFinite(options?.hitSlopPx ?? 0, 0, 64, 0);
  const groupKind = SCENE_NODE_KIND_TO_CODE.group;

  let bestIndex = -1;
  let bestZ = -Infinity;
  let bestLocalX = 0;
  let bestLocalY = 0;

  const span = graph.allocatedSpan;
  for (let i = 0; i < span; i += 1) {
    const f = graph.flags[i] ?? 0;
    if ((f & NODE_FLAG_ACTIVE) === 0 || (f & NODE_FLAG_VISIBLE) === 0) continue;
    if (!includeLocked && (f & NODE_FLAG_LOCKED) !== 0) continue;
    if (!includeGroups && graph.kind[i] === groupKind) continue;

    const w = graph.width[i] ?? 0;
    const h = graph.height[i] ?? 0;
    if (w <= 0 || h <= 0) continue;

    const hw = w * 0.5;
    const hh = h * 0.5;
    const cx = (graph.x[i] ?? 0) + hw;
    const cy = (graph.y[i] ?? 0) + hh;
    const dx = worldX - cx;
    const dy = worldY - cy;

    const maxR = hw + hitSlop;
    const maxRh = hh + hitSlop;
    if (dx * dx + dy * dy > maxR * maxR + maxRh * maxRh + 1e-4) continue;

    const theta = graph.rotationRad[i] ?? 0;
    const cosNeg = Math.cos(-theta);
    const sinNeg = Math.sin(-theta);
    const localX = dx * cosNeg - dy * sinNeg;
    const localY = dx * sinNeg + dy * cosNeg;

    if (Math.abs(localX) <= hw + hitSlop && Math.abs(localY) <= hh + hitSlop) {
      const z = graph.zOrder[i] ?? 0;
      if (bestIndex < 0 || z > bestZ || (z === bestZ && i > bestIndex)) {
        bestIndex = i;
        bestZ = z;
        bestLocalX = localX;
        bestLocalY = localY;
      }
    }
  }

  if (bestIndex < 0) return null;
  return { nodeIndex: bestIndex, localX: bestLocalX, localY: bestLocalY, zOrder: bestZ };
}

/** 분리축 정리(SAT) 기반 정확한 OBB 다중 선택 마키 히트 테스트. */
export function hitTestMarqueeObb(
  graph: SoaSceneGraph,
  marquee: MarqueeRect,
  options?: ObbMarqueeOptions,
): number[] {
  if (
    !Number.isFinite(marquee.x)
    || !Number.isFinite(marquee.y)
    || !Number.isFinite(marquee.width)
    || !Number.isFinite(marquee.height)
  ) {
    return [];
  }

  const rx0 = marquee.width >= 0 ? marquee.x : marquee.x + marquee.width;
  const ry0 = marquee.height >= 0 ? marquee.y : marquee.y + marquee.height;
  const rw = Math.abs(marquee.width);
  const rh = Math.abs(marquee.height);
  if (rw === 0 && rh === 0) return [];

  const mHw = rw * 0.5;
  const mHh = rh * 0.5;
  const mCx = rx0 + mHw;
  const mCy = ry0 + mHh;
  const rx1 = rx0 + rw;
  const ry1 = ry0 + rh;

  const mode = options?.mode ?? "intersects";
  const includeLocked = options?.includeLocked ?? false;
  const includeGroups = options?.includeGroups ?? false;
  const groupKind = SCENE_NODE_KIND_TO_CODE.group;

  const hits: number[] = [];
  const span = graph.allocatedSpan;

  for (let i = 0; i < span; i += 1) {
    const f = graph.flags[i] ?? 0;
    if ((f & NODE_FLAG_ACTIVE) === 0 || (f & NODE_FLAG_VISIBLE) === 0) continue;
    if (!includeLocked && (f & NODE_FLAG_LOCKED) !== 0) continue;
    if (!includeGroups && graph.kind[i] === groupKind) continue;

    const w = graph.width[i] ?? 0;
    const h = graph.height[i] ?? 0;
    if (w <= 0 || h <= 0) continue;

    const hw = w * 0.5;
    const hh = h * 0.5;
    const cx = (graph.x[i] ?? 0) + hw;
    const cy = (graph.y[i] ?? 0) + hh;
    const theta = graph.rotationRad[i] ?? 0;
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);
    const absCos = Math.abs(cos);
    const absSin = Math.abs(sin);

    const obbExtX = hw * absCos + hh * absSin;
    const obbExtY = hw * absSin + hh * absCos;

    if (mode === "contained") {
      if (cx - obbExtX >= rx0 - 1e-4 && cx + obbExtX <= rx1 + 1e-4 && cy - obbExtY >= ry0 - 1e-4 && cy + obbExtY <= ry1 + 1e-4) {
        hits.push(i);
      }
      continue;
    }

    const dx = cx - mCx;
    const dy = cy - mCy;
    if (Math.abs(dx) > mHw + obbExtX || Math.abs(dy) > mHh + obbExtY) continue;

    const projLocalX = Math.abs(dx * cos + dy * sin);
    if (projLocalX > hw + mHw * absCos + mHh * absSin) continue;

    const projLocalY = Math.abs(-dx * sin + dy * cos);
    if (projLocalY > hh + mHw * absSin + mHh * absCos) continue;

    hits.push(i);
  }

  hits.sort((a, b) => {
    const dz = (graph.zOrder[b] ?? 0) - (graph.zOrder[a] ?? 0);
    return dz !== 0 ? dz : b - a;
  });
  return hits;
}

/**
 * 중첩 그룹의 피벗 기준 강체 변환(회전·확대/축소·이동)을 깊이 제한 없이(span 한도) 자손 전체에 적용한다.
 * 모든 자손 크기를 [1, 1e5] 안에 유지하는 단일 유효 스케일(effectiveScale)을 위치·크기에 공통 적용해 강체성을 보존한다.
 */
export function applyGroupRigidTransform(
  graph: SoaSceneGraph,
  groupIndex: number,
  input: GroupRigidTransformInput,
): GroupRigidTransformResult {
  if (!graph.isActive(groupIndex)) {
    return { ok: false, affectedIndices: [], effectiveScale: 1, pivotX: 0, pivotY: 0, reason: "inactive-group" };
  }
  const tx = input.translateX ?? 0;
  const ty = input.translateY ?? 0;
  const dRot = input.rotateDeltaRad ?? 0;
  const requestedScale = input.scaleFactor ?? 1;

  if (!Number.isFinite(tx) || !Number.isFinite(ty) || !Number.isFinite(dRot) || !Number.isFinite(requestedScale) || requestedScale <= 0 || requestedScale > 100) {
    return { ok: false, affectedIndices: [], effectiveScale: 1, pivotX: 0, pivotY: 0, reason: "non-finite-or-invalid-scale" };
  }

  const defaultPivotX = (graph.x[groupIndex] ?? 0) + (graph.width[groupIndex] ?? 0) * 0.5;
  const defaultPivotY = (graph.y[groupIndex] ?? 0) + (graph.height[groupIndex] ?? 0) * 0.5;
  const pivotX = input.pivotX !== undefined ? input.pivotX : defaultPivotX;
  const pivotY = input.pivotY !== undefined ? input.pivotY : defaultPivotY;
  if (!Number.isFinite(pivotX) || !Number.isFinite(pivotY)) {
    return { ok: false, affectedIndices: [], effectiveScale: 1, pivotX: 0, pivotY: 0, reason: "non-finite-pivot" };
  }

  const affected: number[] = [groupIndex];
  const span = graph.allocatedSpan;
  for (let i = 0; i < span; i += 1) {
    if (i === groupIndex || !graph.isActive(i)) continue;
    let cur = graph.parentIndex[i] ?? NO_PARENT_INDEX;
    for (let depth = 0; depth < span && cur !== NO_PARENT_INDEX; depth += 1) {
      if (cur === groupIndex) {
        affected.push(i);
        break;
      }
      if (!graph.isActive(cur)) break;
      cur = graph.parentIndex[cur] ?? NO_PARENT_INDEX;
    }
  }

  let minScale = 0;
  let maxScale = Infinity;
  for (const idx of affected) {
    const w = Math.max(1e-6, graph.width[idx] ?? 1);
    const h = Math.max(1e-6, graph.height[idx] ?? 1);
    minScale = Math.max(minScale, 1 / w, 1 / h);
    maxScale = Math.min(maxScale, MAX_NODE_DIMENSION / w, MAX_NODE_DIMENSION / h);
  }
  const effectiveScale = minScale <= maxScale ? clampFinite(requestedScale, minScale, maxScale, 1) : 1;

  const cos = Math.cos(dRot);
  const sin = Math.sin(dRot);

  for (const idx of affected) {
    const oldW = graph.width[idx] ?? 1;
    const oldH = graph.height[idx] ?? 1;
    const oldCx = (graph.x[idx] ?? 0) + oldW * 0.5;
    const oldCy = (graph.y[idx] ?? 0) + oldH * 0.5;

    const relX = (oldCx - pivotX) * effectiveScale;
    const relY = (oldCy - pivotY) * effectiveScale;
    const newCx = pivotX + relX * cos - relY * sin + tx;
    const newCy = pivotY + relX * sin + relY * cos + ty;
    const newW = oldW * effectiveScale;
    const newH = oldH * effectiveScale;

    graph.x[idx] = clampFinite(newCx - newW * 0.5, -MAX_WORLD_COORD, MAX_WORLD_COORD, 0);
    graph.y[idx] = clampFinite(newCy - newH * 0.5, -MAX_WORLD_COORD, MAX_WORLD_COORD, 0);
    graph.width[idx] = newW;
    graph.height[idx] = newH;
    graph.rotationRad[idx] = normalizeAngleRad((graph.rotationRad[idx] ?? 0) + dRot);
    graph.revision[idx] = ((graph.revision[idx] ?? 0) + 1) >>> 0;
    graph.setNodeOwnerPeerId(idx, graph.localPeerId);
  }

  return { ok: true, affectedIndices: affected, effectiveScale, pivotX, pivotY };
}
