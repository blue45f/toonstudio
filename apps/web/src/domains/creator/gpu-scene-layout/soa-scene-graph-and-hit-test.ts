/**
 * WASM64·WebGPU 공유 메모리 호환 컬럼형(Columnar) SoA 씬 그래프.
 *
 * - 모든 수치 컬럼은 단일 연속 ArrayBuffer(capacity * 64B) 위의 16개 열(12x f32 + 4x u32)로 배치된다.
 * - GPU 인스턴싱 파이프라인 제출 시 `packSceneToGpuInstanceBuffer`가 가시 노드만 인터리브(64B/인스턴스) 패킹한다.
 * - OBB 히트 테스트·그룹 강체 변환·바이너리 델타 히스토리를 통합 re-export 한다.
 */

export const MAX_SOA_SCENE_NODES = 8_192;
export const SOA_NODE_BYTE_STRIDE = 64;
export const SOA_NODE_FLOAT_LANES = 12;
export const SOA_NODE_UINT_LANES = 4;
export const NO_PARENT_INDEX = 0xffff_ffff;
export const MAX_WORLD_COORD = 10_000_000;
export const MAX_NODE_DIMENSION = 100_000;
export const MAX_SCENE_NODE_KIND_CODE = 6;

/** 노드 상태 비트 플래그(하위 7비트 0x7F만 허용). */
export const NODE_FLAG_ACTIVE = 1 << 0;
export const NODE_FLAG_VISIBLE = 1 << 1;
export const NODE_FLAG_LOCKED = 1 << 2;
export const NODE_FLAG_SELECTED = 1 << 3;
export const NODE_FLAG_HALFTONE = 1 << 4;
export const NODE_FLAG_PROTECT_ASPECT = 1 << 5;
export const NODE_FLAG_SHADOW = 1 << 6;
export const VALID_NODE_FLAGS_MASK = 0x7f;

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

export const BALLOON_SHAPE_TO_CODE: Readonly<Record<BalloonShapeKind, number>> = Object.freeze({
  ellipse: 0,
  "rounded-rect": 1,
  burst: 2,
});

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

/** SoA 씬 그래프의 실제 컬럼형 메모리 배치 계약(GPU 제출 시 64B 인터리브 패킹 경계 명시). */
export interface SoaMemoryLayoutContract {
  readonly storageLayout: "columnar-soa";
  readonly backingKind: "array-buffer";
  readonly capacity: number;
  readonly bytesPerNodeLogical: number;
  readonly columnByteStride: number;
  readonly totalBytes: number;
  readonly columnarFloat32Lanes: number;
  readonly columnarUint32Lanes: number;
  readonly wasm64ColumnAligned: true;
  readonly requiresInterleavePackForGpu: true;
  readonly columnByteOffsets: Readonly<Record<string, number>>;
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
 * 컬럼형(Columnar) 플랫 SoA 씬 그래프.
 * 노드 1개당 논리 64바이트(12x f32 열 + 4x u32 열)를 단일 연속 ArrayBuffer에 배치한다.
 */
export class SoaSceneGraph {
  readonly capacity: number;
  readonly localPeerId: string;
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
  private readonly nodeOwnerPeerMap = new Map<number, string>();

  constructor(capacity = MAX_SOA_SCENE_NODES, localPeerId = "local-peer") {
    const safeCapacity = Math.floor(clampFinite(capacity, 1, MAX_SOA_SCENE_NODES, MAX_SOA_SCENE_NODES));
    this.capacity = safeCapacity;
    this.localPeerId = localPeerId.trim().length > 0 ? localPeerId.trim().slice(0, 64) : "local-peer";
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
      storageLayout: "columnar-soa",
      backingKind: "array-buffer",
      capacity: safeCapacity,
      bytesPerNodeLogical: SOA_NODE_BYTE_STRIDE,
      columnByteStride: colBytes,
      totalBytes,
      columnarFloat32Lanes: SOA_NODE_FLOAT_LANES,
      columnarUint32Lanes: SOA_NODE_UINT_LANES,
      wasm64ColumnAligned: true,
      requiresInterleavePackForGpu: true,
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
    this.metadataMap.set(nodeIndex, { ...meta });
  }

  getNodeOwnerPeerId(nodeIndex: number): string {
    return this.nodeOwnerPeerMap.get(nodeIndex) ?? this.localPeerId;
  }

  setNodeOwnerPeerId(nodeIndex: number, peerId: string): void {
    if (!Number.isInteger(nodeIndex) || nodeIndex < 0 || nodeIndex >= this.capacity) return;
    this.nodeOwnerPeerMap.set(nodeIndex, peerId.trim().length > 0 ? peerId.trim().slice(0, 64) : this.localPeerId);
  }

  /** Undo·Redo·원격 병합 시 ACTIVE 전이, activeCount, highWaterMark 및 메타데이터를 원자 동기화한다. */
  restoreSlotMeta(
    nodeIndex: number,
    flags: number,
    kind: number,
    parentIndex: number,
    metadataSnapshot?: SceneNodeMetadata | null,
    ownerPeerId?: string,
  ): boolean {
    if (!Number.isInteger(nodeIndex) || nodeIndex < 0 || nodeIndex >= this.capacity) return false;
    const safeFlags = (flags & VALID_NODE_FLAGS_MASK) >>> 0;
    const safeKind = Math.floor(clampFinite(kind, 0, MAX_SCENE_NODE_KIND_CODE, 0)) >>> 0;
    const safeParent =
      parentIndex !== NO_PARENT_INDEX && Number.isInteger(parentIndex) && parentIndex >= 0 && parentIndex < this.capacity && parentIndex !== nodeIndex
        ? parentIndex >>> 0
        : NO_PARENT_INDEX;

    const wasActive = ((this.flags[nodeIndex] ?? 0) & NODE_FLAG_ACTIVE) !== 0;
    const willBeActive = (safeFlags & NODE_FLAG_ACTIVE) !== 0;

    this.flags[nodeIndex] = safeFlags;
    this.kind[nodeIndex] = safeKind;
    this.parentIndex[nodeIndex] = safeParent;

    if (!wasActive && willBeActive) {
      this.activeCountValue += 1;
      if (nodeIndex + 1 > this.highWaterMark) this.highWaterMark = nodeIndex + 1;
    } else if (wasActive && !willBeActive) {
      this.activeCountValue = Math.max(0, this.activeCountValue - 1);
      this.metadataMap.delete(nodeIndex);
    }

    if (willBeActive && metadataSnapshot !== undefined) {
      if (metadataSnapshot === null) {
        this.metadataMap.delete(nodeIndex);
      } else {
        this.metadataMap.set(nodeIndex, { ...metadataSnapshot });
      }
    }
    if (ownerPeerId !== undefined) {
      this.setNodeOwnerPeerId(nodeIndex, ownerPeerId);
    }
    return true;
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

    this.x[slot] = clampFinite(input.x, -MAX_WORLD_COORD, MAX_WORLD_COORD, 0);
    this.y[slot] = clampFinite(input.y, -MAX_WORLD_COORD, MAX_WORLD_COORD, 0);
    this.width[slot] = clampFinite(input.width, 1, MAX_NODE_DIMENSION, 1);
    this.height[slot] = clampFinite(input.height, 1, MAX_NODE_DIMENSION, 1);
    this.rotationRad[slot] = normalizeAngleRad(input.rotationRad ?? 0);
    this.opacity[slot] = clampFinite(input.opacity ?? 1, 0, 1, 1);
    this.zOrder[slot] = clampFinite(input.zOrder ?? slot, -1_000_000, 1_000_000, slot);
    this.colorL[slot] = clampFinite(input.colorL ?? 0.94, 0, 1, 0.94);
    this.colorC[slot] = clampFinite(input.colorC ?? 0.02, 0, 0.4, 0.02);
    this.colorH[slot] = ((clampFinite(input.colorH ?? 80, -3600, 3600, 80) % 360) + 360) % 360;
    this.cornerRadius[slot] = clampFinite(input.cornerRadius ?? 8, 0, 2048, 8);
    this.strokeWidth[slot] = clampFinite(input.strokeWidth ?? 2, 0, 128, 2);

    this.revision[slot] = ((this.revision[slot] ?? 0) + 1) >>> 0;

    const meta: SceneNodeMetadata | null =
      input.id || input.label || input.textContent || input.balloonShape || input.fontSizePx !== undefined
        ? {
            id: input.id ?? `node-${slot}`,
            label: input.label ?? `${input.kind}-${slot}`,
            textContent: input.textContent,
            balloonShape: input.balloonShape,
            fontSizePx: input.fontSizePx !== undefined ? clampFinite(input.fontSizePx, 8, 240, 16) : undefined,
          }
        : null;

    this.restoreSlotMeta(slot, bitFlags, kindCode, safeParent, meta, this.localPeerId);
    return slot;
  }

  /** 노드를 비활성화하고 자식 노드의 부모 참조를 안전하게 해제한다. */
  removeNode(nodeIndex: number): boolean {
    if (!this.isActive(nodeIndex)) return false;
    this.revision[nodeIndex] = ((this.revision[nodeIndex] ?? 0) + 1) >>> 0;
    this.restoreSlotMeta(nodeIndex, 0, this.kind[nodeIndex] ?? 0, NO_PARENT_INDEX, null, this.localPeerId);
    for (let i = 0; i < this.highWaterMark; i += 1) {
      if (this.parentIndex[i] === nodeIndex) {
        this.parentIndex[i] = NO_PARENT_INDEX;
      }
    }
    return true;
  }

  /** 모든 활성 노드를 비운다(단조 리비전은 보존해 구버전 원격 패킷 재부활을 막는다). */
  clear(): void {
    for (let i = 0; i < this.highWaterMark; i += 1) {
      if (((this.flags[i] ?? 0) & NODE_FLAG_ACTIVE) !== 0) {
        this.revision[i] = ((this.revision[i] ?? 0) + 1) >>> 0;
      }
    }
    this.flags.fill(0);
    this.parentIndex.fill(NO_PARENT_INDEX);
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

export {
  applyGroupRigidTransform,
  hitTestMarqueeObb,
  hitTestPointObb,
  type GroupRigidTransformInput,
  type GroupRigidTransformResult,
  type MarqueeRect,
  type ObbHitTestOptions,
  type ObbMarqueeOptions,
  type ObbPointHitResult,
} from "./soa-obb-hit-test-and-transform";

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
  type BinaryDeltaDecodeErrorCode,
  type BinaryDeltaDecodeResult,
  type BinaryDeltaStep,
  type ConflictFreeMergeOptions,
  type ConflictFreeMergeResult,
  type NodeStateCapture,
} from "./soa-binary-delta-history";
