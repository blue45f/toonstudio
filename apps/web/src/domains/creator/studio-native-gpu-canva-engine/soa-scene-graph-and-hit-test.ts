/**
 * WASM64·WebGPU 공유 메모리 호환 플랫 SoA(Structure of Arrays) 씬 그래프,
 * 정확한 OBB(Oriented Bounding Box) 포인트·마키 히트 테스트 및 그룹 강체 변환 엔진.
 *
 * - 모든 수치 컬럼은 단일 연속 ArrayBuffer(capacity * 64B) 위의 뷰로 배치된다.
 * - 프레임당 JS 객체 할당 없이 8,192개 노드 OBB 히트 테스트와 GPU 패킹을 수행한다.
 */

export const MAX_SOA_SCENE_NODES = 8_192;
export const SOA_NODE_BYTE_STRIDE = 64;
export const SOA_NODE_FLOAT_LANES = 12;
export const SOA_NODE_UINT_LANES = 4;
export const NO_PARENT_INDEX = 0xffff_ffff;

/** 노드 상태 비트 플래그. */
export const NODE_FLAG_ACTIVE = 1 << 0;
export const NODE_FLAG_VISIBLE = 1 << 1;
export const NODE_FLAG_LOCKED = 1 << 2;
export const NODE_FLAG_SELECTED = 1 << 3;
export const NODE_FLAG_HALFTONE = 1 << 4;
export const NODE_FLAG_PROTECT_ASPECT = 1 << 5;
export const NODE_FLAG_SHADOW = 1 << 6;

export type SceneNodeKindName =
  | "panel"
  | "artwork-frame"
  | "speech-balloon"
  | "sfx-decal"
  | "sticker"
  | "group"
  | "text-caption";

export const SCENE_NODE_KIND_TO_CODE: Readonly<Record<SceneNodeKindName, number>> = Object.freeze({
  panel: 0,
  "artwork-frame": 1,
  "speech-balloon": 2,
  "sfx-decal": 3,
  sticker: 4,
  group: 5,
  "text-caption": 6,
});

export const SCENE_NODE_CODE_TO_KIND: readonly SceneNodeKindName[] = Object.freeze([
  "panel",
  "artwork-frame",
  "speech-balloon",
  "sfx-decal",
  "sticker",
  "group",
  "text-caption",
]);

export type BalloonShapeKind = "ellipse" | "rounded-rect" | "burst";

export interface SceneNodeMetadata {
  readonly id: string;
  readonly label: string;
  readonly textContent?: string;
  readonly balloonShape?: BalloonShapeKind;
  readonly fontSizePx?: number;
}

export interface SceneNodeInsertInput {
  readonly id?: string;
  readonly label?: string;
  readonly kind: SceneNodeKindName;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly rotationRad?: number;
  readonly opacity?: number;
  readonly zOrder?: number;
  readonly colorL?: number;
  readonly colorC?: number;
  readonly colorH?: number;
  readonly cornerRadius?: number;
  readonly strokeWidth?: number;
  readonly parentIndex?: number;
  readonly visible?: boolean;
  readonly locked?: boolean;
  readonly selected?: boolean;
  readonly halftone?: boolean;
  readonly protectAspect?: boolean;
  readonly shadow?: boolean;
  readonly textContent?: string;
  readonly balloonShape?: BalloonShapeKind;
  readonly fontSizePx?: number;
}

export interface SoaMemoryLayoutContract {
  readonly capacity: number;
  readonly strideBytes: number;
  readonly totalBytes: number;
  readonly floatLanesPerNode: number;
  readonly uintLanesPerNode: number;
  readonly wasm64Aligned: true;
  readonly wgpuStorageAligned: true;
  readonly columnByteOffsets: Readonly<Record<string, number>>;
}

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
  readonly pivotX: number;
  readonly pivotY: number;
  readonly reason?: string;
}

/** 유한 숫자를 범위로 안전하게 고정한다(NaN/Infinity 차단). */
export function clampFinite(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

/** 라디안 각도를 [-π, π] 범위로 정규화한다. */
export function normalizeAngleRad(rad: number): number {
  if (!Number.isFinite(rad)) return 0;
  const twoPi = Math.PI * 2;
  let wrapped = ((rad + Math.PI) % twoPi + twoPi) % twoPi - Math.PI;
  if (wrapped <= -Math.PI) wrapped += twoPi;
  return wrapped;
}

/**
 * WASM64 및 WebGPU 스토리지 버퍼와 1:1 공유 가능한 플랫 SoA 씬 그래프.
 * 노드 1개당 정확히 64바이트(12x f32 + 4x u32)를 단일 연속 ArrayBuffer에 배치한다.
 */
export class SoaSceneGraph {
  readonly capacity: number;
  readonly backingBuffer: ArrayBuffer;
  readonly layout: SoaMemoryLayoutContract;

  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly width: Float32Array;
  readonly height: Float32Array;
  readonly rotationRad: Float32Array;
  readonly opacity: Float32Array;
  readonly zOrder: Float32Array;
  readonly colorL: Float32Array;
  readonly colorC: Float32Array;
  readonly colorH: Float32Array;
  readonly cornerRadius: Float32Array;
  readonly strokeWidth: Float32Array;

  readonly flags: Uint32Array;
  readonly kind: Uint32Array;
  readonly parentIndex: Uint32Array;
  readonly revision: Uint32Array;

  private activeCountValue = 0;
  private highWaterMark = 0;
  private readonly metadataMap = new Map<number, SceneNodeMetadata>();

  constructor(capacity = MAX_SOA_SCENE_NODES) {
    const safeCapacity = Math.floor(clampFinite(capacity, 1, MAX_SOA_SCENE_NODES, MAX_SOA_SCENE_NODES));
    this.capacity = safeCapacity;
    const totalBytes = safeCapacity * SOA_NODE_BYTE_STRIDE;
    this.backingBuffer = new ArrayBuffer(totalBytes);

    const colBytes = safeCapacity * 4;
    const offsets: Record<string, number> = {};
    let cursor = 0;
    const allocF32 = (name: string): Float32Array => {
      offsets[name] = cursor;
      const view = new Float32Array(this.backingBuffer, cursor, safeCapacity);
      cursor += colBytes;
      return view;
    };
    const allocU32 = (name: string): Uint32Array => {
      offsets[name] = cursor;
      const view = new Uint32Array(this.backingBuffer, cursor, safeCapacity);
      cursor += colBytes;
      return view;
    };

    this.x = allocF32("x");
    this.y = allocF32("y");
    this.width = allocF32("width");
    this.height = allocF32("height");
    this.rotationRad = allocF32("rotationRad");
    this.opacity = allocF32("opacity");
    this.zOrder = allocF32("zOrder");
    this.colorL = allocF32("colorL");
    this.colorC = allocF32("colorC");
    this.colorH = allocF32("colorH");
    this.cornerRadius = allocF32("cornerRadius");
    this.strokeWidth = allocF32("strokeWidth");

    this.flags = allocU32("flags");
    this.kind = allocU32("kind");
    this.parentIndex = allocU32("parentIndex");
    this.revision = allocU32("revision");
    this.parentIndex.fill(NO_PARENT_INDEX);

    this.layout = Object.freeze({
      capacity: safeCapacity,
      strideBytes: SOA_NODE_BYTE_STRIDE,
      totalBytes,
      floatLanesPerNode: SOA_NODE_FLOAT_LANES,
      uintLanesPerNode: SOA_NODE_UINT_LANES,
      wasm64Aligned: true,
      wgpuStorageAligned: true,
      columnByteOffsets: Object.freeze(offsets),
    });
  }

  get activeCount(): number {
    return this.activeCountValue;
  }

  get allocatedSpan(): number {
    return this.highWaterMark;
  }

  isActive(nodeIndex: number): boolean {
    if (!Number.isInteger(nodeIndex) || nodeIndex < 0 || nodeIndex >= this.highWaterMark) return false;
    return ((this.flags[nodeIndex] ?? 0) & NODE_FLAG_ACTIVE) !== 0;
  }

  getMetadata(nodeIndex: number): SceneNodeMetadata | undefined {
    return this.metadataMap.get(nodeIndex);
  }

  setMetadata(nodeIndex: number, meta: SceneNodeMetadata): void {
    if (!this.isActive(nodeIndex)) return;
    this.metadataMap.set(nodeIndex, meta);
  }

  /** 빈 슬롯에 노드를 삽입한다. 용량 초과 또는 비정상 수치면 -1을 반환한다(fail-closed). */
  insertNode(input: SceneNodeInsertInput): number {
    if (
      !Number.isFinite(input.x)
      || !Number.isFinite(input.y)
      || !Number.isFinite(input.width)
      || !Number.isFinite(input.height)
      || input.width <= 0
      || input.height <= 0
    ) {
      return -1;
    }

    let slot = -1;
    if (this.highWaterMark < this.capacity && this.activeCountValue === this.highWaterMark) {
      slot = this.highWaterMark;
    } else {
      for (let i = 0; i < this.capacity; i += 1) {
        if (((this.flags[i] ?? 0) & NODE_FLAG_ACTIVE) === 0) {
          slot = i;
          break;
        }
      }
    }
    if (slot < 0) return -1;

    const kindCode = SCENE_NODE_KIND_TO_CODE[input.kind] ?? 0;
    const parentCandidate = input.parentIndex;
    const safeParent =
      typeof parentCandidate === "number"
      && Number.isInteger(parentCandidate)
      && parentCandidate >= 0
      && parentCandidate < this.capacity
      && parentCandidate !== slot
      && this.isActive(parentCandidate)
        ? parentCandidate
        : NO_PARENT_INDEX;

    let bitFlags = NODE_FLAG_ACTIVE;
    if (input.visible !== false) bitFlags |= NODE_FLAG_VISIBLE;
    if (input.locked === true) bitFlags |= NODE_FLAG_LOCKED;
    if (input.selected === true) bitFlags |= NODE_FLAG_SELECTED;
    if (input.halftone === true) bitFlags |= NODE_FLAG_HALFTONE;
    if (input.protectAspect === true || input.kind === "artwork-frame") bitFlags |= NODE_FLAG_PROTECT_ASPECT;
    if (input.shadow === true) bitFlags |= NODE_FLAG_SHADOW;

    this.x[slot] = input.x;
    this.y[slot] = input.y;
    this.width[slot] = clampFinite(input.width, 1, 100_000, 1);
    this.height[slot] = clampFinite(input.height, 1, 100_000, 1);
    this.rotationRad[slot] = normalizeAngleRad(input.rotationRad ?? 0);
    this.opacity[slot] = clampFinite(input.opacity ?? 1, 0, 1, 1);
    this.zOrder[slot] = clampFinite(input.zOrder ?? slot, -1_000_000, 1_000_000, slot);
    this.colorL[slot] = clampFinite(input.colorL ?? 0.94, 0, 1, 0.94);
    this.colorC[slot] = clampFinite(input.colorC ?? 0.02, 0, 0.4, 0.02);
    this.colorH[slot] = ((clampFinite(input.colorH ?? 80, -3600, 3600, 80) % 360) + 360) % 360;
    this.cornerRadius[slot] = clampFinite(input.cornerRadius ?? 8, 0, 2048, 8);
    this.strokeWidth[slot] = clampFinite(input.strokeWidth ?? 2, 0, 128, 2);

    this.flags[slot] = bitFlags >>> 0;
    this.kind[slot] = kindCode >>> 0;
    this.parentIndex[slot] = safeParent >>> 0;
    this.revision[slot] = 1;

    this.activeCountValue += 1;
    if (slot + 1 > this.highWaterMark) this.highWaterMark = slot + 1;

    if (input.id || input.label || input.textContent || input.balloonShape || input.fontSizePx !== undefined) {
      this.metadataMap.set(slot, {
        id: input.id ?? `node-${slot}`,
        label: input.label ?? `${input.kind}-${slot}`,
        textContent: input.textContent,
        balloonShape: input.balloonShape,
        fontSizePx: input.fontSizePx !== undefined ? clampFinite(input.fontSizePx, 8, 240, 16) : undefined,
      });
    }
    return slot;
  }

  /** 노드를 비활성화하고 자식 노드의 부모 참조를 안전하게 해제한다. */
  removeNode(nodeIndex: number): boolean {
    if (!this.isActive(nodeIndex)) return false;
    this.flags[nodeIndex] = 0;
    this.parentIndex[nodeIndex] = NO_PARENT_INDEX;
    this.metadataMap.delete(nodeIndex);
    this.activeCountValue = Math.max(0, this.activeCountValue - 1);
    for (let i = 0; i < this.highWaterMark; i += 1) {
      if (this.parentIndex[i] === nodeIndex) {
        this.parentIndex[i] = NO_PARENT_INDEX;
      }
    }
    return true;
  }

  /** 모든 노드를 비우고 연속 버퍼를 초기화한다. */
  clear(): void {
    this.flags.fill(0);
    this.parentIndex.fill(NO_PARENT_INDEX);
    this.revision.fill(0);
    this.metadataMap.clear();
    this.activeCountValue = 0;
    this.highWaterMark = 0;
  }

  /** 현재 활성 노드 인덱스 목록을 반환한다. */
  listActiveIndices(): number[] {
    const out: number[] = [];
    for (let i = 0; i < this.highWaterMark; i += 1) {
      if (((this.flags[i] ?? 0) & NODE_FLAG_ACTIVE) !== 0) out.push(i);
    }
    return out;
  }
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

/** 중첩 그룹의 피벗 기준 강체 변환(회전·확대/축소·이동)을 자손 노드 전체에 적용한다. */
export function applyGroupRigidTransform(
  graph: SoaSceneGraph,
  groupIndex: number,
  input: GroupRigidTransformInput,
): GroupRigidTransformResult {
  if (!graph.isActive(groupIndex)) {
    return { ok: false, affectedIndices: [], pivotX: 0, pivotY: 0, reason: "inactive-group" };
  }
  const tx = input.translateX ?? 0;
  const ty = input.translateY ?? 0;
  const dRot = input.rotateDeltaRad ?? 0;
  const scale = input.scaleFactor ?? 1;

  if (!Number.isFinite(tx) || !Number.isFinite(ty) || !Number.isFinite(dRot) || !Number.isFinite(scale) || scale <= 0 || scale > 100) {
    return { ok: false, affectedIndices: [], pivotX: 0, pivotY: 0, reason: "non-finite-or-invalid-scale" };
  }

  const defaultPivotX = (graph.x[groupIndex] ?? 0) + (graph.width[groupIndex] ?? 0) * 0.5;
  const defaultPivotY = (graph.y[groupIndex] ?? 0) + (graph.height[groupIndex] ?? 0) * 0.5;
  const pivotX = input.pivotX !== undefined ? input.pivotX : defaultPivotX;
  const pivotY = input.pivotY !== undefined ? input.pivotY : defaultPivotY;
  if (!Number.isFinite(pivotX) || !Number.isFinite(pivotY)) {
    return { ok: false, affectedIndices: [], pivotX: 0, pivotY: 0, reason: "non-finite-pivot" };
  }

  const affected: number[] = [groupIndex];
  const span = graph.allocatedSpan;
  for (let i = 0; i < span; i += 1) {
    if (i === groupIndex || !graph.isActive(i)) continue;
    let cur = graph.parentIndex[i] ?? NO_PARENT_INDEX;
    for (let depth = 0; depth < 16 && cur !== NO_PARENT_INDEX; depth += 1) {
      if (cur === groupIndex) {
        affected.push(i);
        break;
      }
      if (!graph.isActive(cur)) break;
      cur = graph.parentIndex[cur] ?? NO_PARENT_INDEX;
    }
  }

  const cos = Math.cos(dRot);
  const sin = Math.sin(dRot);

  for (const idx of affected) {
    const oldW = graph.width[idx] ?? 1;
    const oldH = graph.height[idx] ?? 1;
    const oldCx = (graph.x[idx] ?? 0) + oldW * 0.5;
    const oldCy = (graph.y[idx] ?? 0) + oldH * 0.5;

    const relX = (oldCx - pivotX) * scale;
    const relY = (oldCy - pivotY) * scale;
    const newCx = pivotX + relX * cos - relY * sin + tx;
    const newCy = pivotY + relX * sin + relY * cos + ty;
    const newW = clampFinite(oldW * scale, 1, 100_000, oldW);
    const newH = clampFinite(oldH * scale, 1, 100_000, oldH);

    graph.x[idx] = newCx - newW * 0.5;
    graph.y[idx] = newCy - newH * 0.5;
    graph.width[idx] = newW;
    graph.height[idx] = newH;
    graph.rotationRad[idx] = normalizeAngleRad((graph.rotationRad[idx] ?? 0) + dRot);
    graph.revision[idx] = ((graph.revision[idx] ?? 0) + 1) >>> 0;
  }

  return { ok: true, affectedIndices: affected, pivotX, pivotY };
}

export {
  BINARY_DELTA_MAGIC,
  BINARY_DELTA_VERSION,
  BinaryDeltaHistoryRing,
  DELTA_FLOAT_PAYLOAD_SIZE,
  DELTA_META_PAYLOAD_SIZE,
  captureSoaNodeStates,
  computeFnv1a32,
  deserializeBinaryDeltaStep,
  mergeRemoteBinaryDeltaConflictFree,
  serializeBinaryDeltaStep,
  type BinaryDeltaDecodeResult,
  type BinaryDeltaStep,
  type ConflictFreeMergeResult,
  type NodeStateCapture,
} from "./soa-binary-delta-history";
