/**
 * 0ms 바이너리 델타 실행 취소/다시 실행 링(`BinaryDeltaHistoryRing`),
 * FNV-1a 체크섬 직렬화/역직렬화(v2: 12-float + 노드별 리비전 + peerId),
 * 결정론 LWW-CRDT 오프라인→온라인 수렴 병합 엔진.
 *
 * - undo/redo/merge 전 경로가 `SoaSceneGraph.restoreSlotMeta`를 통해 슬롯 장부·메타데이터를 원자 갱신한다.
 * - 원격 패킷의 kind·flags·parent 순환·좌표·치수 불변식을 엄격 검증(fail-closed)하며 로컬 SELECTED를 보존한다.
 */

import {
  MAX_NODE_DIMENSION,
  MAX_SCENE_NODE_KIND_CODE,
  MAX_SOA_SCENE_NODES,
  MAX_WORLD_COORD,
  NODE_FLAG_SELECTED,
  NO_PARENT_INDEX,
  VALID_NODE_FLAGS_MASK,
  clampFinite,
  normalizeAngleRad,
  type SceneNodeMetadata,
  type SoaSceneGraph,
} from "./soa-scene-graph-and-hit-test";

/** 12-float 페이로드: x, y, width, height, rotationRad, opacity, zOrder, colorL, colorC, colorH, cornerRadius, strokeWidth. */
export const DELTA_FLOAT_PAYLOAD_SIZE = 12;
export const DELTA_META_PAYLOAD_SIZE = 3;

/** 바이너리 델타 직렬화 매직 헤더("TSDG")와 v2 프로토콜 버전(12-float + 노드 리비전 + peerId). */
export const BINARY_DELTA_MAGIC = 0x5453_4447;
export const BINARY_DELTA_VERSION = 2;
const MAX_PEER_ID_BYTES = 64;

export interface NodeStateCapture {
  readonly indices: Uint32Array;
  readonly floats: Float32Array;
  readonly meta: Uint32Array;
  readonly revisions: Uint32Array;
  readonly metadata: readonly (SceneNodeMetadata | null)[];
}

export interface BinaryDeltaStep {
  readonly stepSeq: number;
  readonly peerId: string;
  readonly label: string;
  readonly timestampMs: number;
  readonly indices: Uint32Array;
  readonly beforeFloats: Float32Array;
  readonly afterFloats: Float32Array;
  readonly beforeMeta: Uint32Array;
  readonly afterMeta: Uint32Array;
  readonly beforeRevisions: Uint32Array;
  readonly afterRevisions: Uint32Array;
  readonly beforeMetadata: readonly (SceneNodeMetadata | null)[];
  readonly afterMetadata: readonly (SceneNodeMetadata | null)[];
}

export type BinaryDeltaDecodeErrorCode =
  | "invalid-length"
  | "invalid-magic"
  | "unsupported-version"
  | "checksum-mismatch"
  | "invalid-peer-id"
  | "invalid-node-index"
  | "invalid-kind"
  | "invalid-flags"
  | "invalid-parent"
  | "invalid-geometry";

export interface BinaryDeltaDecodeResult {
  readonly ok: boolean;
  readonly step?: BinaryDeltaStep;
  readonly errorCode?: BinaryDeltaDecodeErrorCode;
}

export interface ConflictFreeMergeOptions {
  readonly localPeerId?: string;
}

export interface ConflictFreeMergeResult {
  readonly appliedIndices: readonly number[];
  readonly conflictedIndices: readonly number[];
  readonly rejectedIndices: readonly number[];
}

/** 32비트 FNV-1a 체크섬(결정론 바이너리 무결성 검증용). */
export function computeFnv1a32(bytes: Uint8Array, length = bytes.length): number {
  let hash = 0x811c_9dc5;
  const limit = Math.min(bytes.length, Math.max(0, length));
  for (let i = 0; i < limit; i += 1) {
    hash ^= bytes[i] ?? 0;
    hash = Math.imul(hash, 0x0100_0193) >>> 0;
  }
  return hash >>> 0;
}

function readNodeTwelveFloats(graph: SoaSceneGraph, idx: number, out: Float32Array, offset: number): void {
  out[offset] = graph.x[idx] ?? 0;
  out[offset + 1] = graph.y[idx] ?? 0;
  out[offset + 2] = graph.width[idx] ?? 0;
  out[offset + 3] = graph.height[idx] ?? 0;
  out[offset + 4] = graph.rotationRad[idx] ?? 0;
  out[offset + 5] = graph.opacity[idx] ?? 0;
  out[offset + 6] = graph.zOrder[idx] ?? 0;
  out[offset + 7] = graph.colorL[idx] ?? 0;
  out[offset + 8] = graph.colorC[idx] ?? 0;
  out[offset + 9] = graph.colorH[idx] ?? 0;
  out[offset + 10] = graph.cornerRadius[idx] ?? 0;
  out[offset + 11] = graph.strokeWidth[idx] ?? 0;
}

function writeNodeTwelveFloats(graph: SoaSceneGraph, idx: number, src: Float32Array, offset: number): void {
  graph.x[idx] = clampFinite(src[offset] ?? 0, -MAX_WORLD_COORD, MAX_WORLD_COORD, 0);
  graph.y[idx] = clampFinite(src[offset + 1] ?? 0, -MAX_WORLD_COORD, MAX_WORLD_COORD, 0);
  graph.width[idx] = clampFinite(src[offset + 2] ?? 1, 1, MAX_NODE_DIMENSION, 1);
  graph.height[idx] = clampFinite(src[offset + 3] ?? 1, 1, MAX_NODE_DIMENSION, 1);
  graph.rotationRad[idx] = normalizeAngleRad(src[offset + 4] ?? 0);
  graph.opacity[idx] = clampFinite(src[offset + 5] ?? 1, 0, 1, 1);
  graph.zOrder[idx] = clampFinite(src[offset + 6] ?? 0, -1_000_000, 1_000_000, 0);
  graph.colorL[idx] = clampFinite(src[offset + 7] ?? 0.9, 0, 1, 0.9);
  graph.colorC[idx] = clampFinite(src[offset + 8] ?? 0, 0, 0.4, 0);
  graph.colorH[idx] = ((clampFinite(src[offset + 9] ?? 0, -3600, 3600, 0) % 360) + 360) % 360;
  graph.cornerRadius[idx] = clampFinite(src[offset + 10] ?? 8, 0, 2048, 8);
  graph.strokeWidth[idx] = clampFinite(src[offset + 11] ?? 2, 0, 128, 2);
}

function metadataEquals(a: SceneNodeMetadata | null, b: SceneNodeMetadata | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.id === b.id
    && a.label === b.label
    && a.textContent === b.textContent
    && a.balloonShape === b.balloonShape
    && a.fontSizePx === b.fontSizePx
  );
}

function cloneMeta(meta: SceneNodeMetadata | undefined): SceneNodeMetadata | null {
  return meta ? { ...meta } : null;
}

/** 변경 전 지정 노드들의 12-float + 3-u32 + 리비전 + 메타데이터 스냅샷을 캡처한다. */
export function captureSoaNodeStates(graph: SoaSceneGraph, nodeIndices: readonly number[]): NodeStateCapture {
  const uniqueValid: number[] = [];
  const seen = new Set<number>();
  for (const idx of nodeIndices) {
    if (!Number.isInteger(idx) || idx < 0 || idx >= graph.capacity || seen.has(idx)) continue;
    seen.add(idx);
    uniqueValid.push(idx);
  }
  const indices = new Uint32Array(uniqueValid);
  const floats = new Float32Array(indices.length * DELTA_FLOAT_PAYLOAD_SIZE);
  const meta = new Uint32Array(indices.length * DELTA_META_PAYLOAD_SIZE);
  const revisions = new Uint32Array(indices.length);
  const metadata: (SceneNodeMetadata | null)[] = new Array(indices.length);

  for (let i = 0; i < indices.length; i += 1) {
    const idx = indices[i] ?? 0;
    readNodeTwelveFloats(graph, idx, floats, i * DELTA_FLOAT_PAYLOAD_SIZE);
    meta[i * 3] = graph.flags[idx] ?? 0;
    meta[i * 3 + 1] = graph.kind[idx] ?? 0;
    meta[i * 3 + 2] = graph.parentIndex[idx] ?? NO_PARENT_INDEX;
    revisions[i] = graph.revision[idx] ?? 0;
    metadata[i] = cloneMeta(graph.getMetadata(idx));
  }
  return { indices, floats, meta, revisions, metadata };
}

/** 0ms 바이너리 델타 실행 취소/다시 실행 링 버퍼. */
export class BinaryDeltaHistoryRing {
  readonly maxSteps: number;
  private steps: BinaryDeltaStep[] = [];
  private cursor = 0;
  private nextSeq = 1;

  constructor(maxSteps = 128) {
    this.maxSteps = Math.floor(clampFinite(maxSteps, 1, 1_024, 128));
  }

  get undoDepth(): number {
    return this.cursor;
  }

  get redoDepth(): number {
    return this.steps.length - this.cursor;
  }

  get totalRecordedBytes(): number {
    let bytes = 0;
    for (const step of this.steps) {
      bytes += step.indices.byteLength
        + step.beforeFloats.byteLength
        + step.afterFloats.byteLength
        + step.beforeMeta.byteLength
        + step.afterMeta.byteLength
        + step.beforeRevisions.byteLength
        + step.afterRevisions.byteLength;
    }
    return bytes;
  }

  /** 변경 전 캡처와 현재 그래프를 비교해 실제 바뀐 노드만 델타로 기록한다. */
  commitDelta(
    graph: SoaSceneGraph,
    before: NodeStateCapture,
    label: string,
    timestampMs = 0,
  ): BinaryDeltaStep | null {
    const changedSlots: number[] = [];
    const currentScratch = new Float32Array(DELTA_FLOAT_PAYLOAD_SIZE);

    for (let i = 0; i < before.indices.length; i += 1) {
      const idx = before.indices[i] ?? 0;
      if (idx >= graph.capacity) continue;
      readNodeTwelveFloats(graph, idx, currentScratch, 0);
      const baseF = i * DELTA_FLOAT_PAYLOAD_SIZE;
      let mutated = false;
      for (let f = 0; f < DELTA_FLOAT_PAYLOAD_SIZE; f += 1) {
        if (Math.abs((currentScratch[f] ?? 0) - (before.floats[baseF + f] ?? 0)) > 1e-6) {
          mutated = true;
          break;
        }
      }
      if (
        !mutated
        && (
          (graph.flags[idx] ?? 0) !== (before.meta[i * 3] ?? 0)
          || (graph.kind[idx] ?? 0) !== (before.meta[i * 3 + 1] ?? 0)
          || (graph.parentIndex[idx] ?? NO_PARENT_INDEX) !== (before.meta[i * 3 + 2] ?? NO_PARENT_INDEX)
          || !metadataEquals(before.metadata[i] ?? null, graph.getMetadata(idx) ?? null)
        )
      ) {
        mutated = true;
      }
      if (mutated) changedSlots.push(i);
    }

    if (changedSlots.length === 0) return null;

    const count = changedSlots.length;
    const indices = new Uint32Array(count);
    const beforeFloats = new Float32Array(count * DELTA_FLOAT_PAYLOAD_SIZE);
    const afterFloats = new Float32Array(count * DELTA_FLOAT_PAYLOAD_SIZE);
    const beforeMeta = new Uint32Array(count * DELTA_META_PAYLOAD_SIZE);
    const afterMeta = new Uint32Array(count * DELTA_META_PAYLOAD_SIZE);
    const beforeRevisions = new Uint32Array(count);
    const afterRevisions = new Uint32Array(count);
    const beforeMetadata: (SceneNodeMetadata | null)[] = new Array(count);
    const afterMetadata: (SceneNodeMetadata | null)[] = new Array(count);

    for (let k = 0; k < count; k += 1) {
      const srcPos = changedSlots[k] ?? 0;
      const nodeIdx = before.indices[srcPos] ?? 0;
      indices[k] = nodeIdx;
      const dstF = k * DELTA_FLOAT_PAYLOAD_SIZE;
      const srcF = srcPos * DELTA_FLOAT_PAYLOAD_SIZE;
      for (let f = 0; f < DELTA_FLOAT_PAYLOAD_SIZE; f += 1) {
        beforeFloats[dstF + f] = before.floats[srcF + f] ?? 0;
      }
      readNodeTwelveFloats(graph, nodeIdx, afterFloats, dstF);

      beforeMeta[k * 3] = before.meta[srcPos * 3] ?? 0;
      beforeMeta[k * 3 + 1] = before.meta[srcPos * 3 + 1] ?? 0;
      beforeMeta[k * 3 + 2] = before.meta[srcPos * 3 + 2] ?? NO_PARENT_INDEX;

      afterMeta[k * 3] = graph.flags[nodeIdx] ?? 0;
      afterMeta[k * 3 + 1] = graph.kind[nodeIdx] ?? 0;
      afterMeta[k * 3 + 2] = graph.parentIndex[nodeIdx] ?? NO_PARENT_INDEX;

      beforeRevisions[k] = before.revisions[srcPos] ?? 0;
      const nextRev = Math.max((graph.revision[nodeIdx] ?? 0) + 1, (beforeRevisions[k] ?? 0) + 1) >>> 0;
      graph.revision[nodeIdx] = nextRev;
      graph.setNodeOwnerPeerId(nodeIdx, graph.localPeerId);
      afterRevisions[k] = nextRev;

      beforeMetadata[k] = before.metadata[srcPos] ?? null;
      afterMetadata[k] = cloneMeta(graph.getMetadata(nodeIdx));
    }

    if (this.cursor < this.steps.length) {
      this.steps = this.steps.slice(0, this.cursor);
    }

    const step: BinaryDeltaStep = {
      stepSeq: this.nextSeq,
      peerId: graph.localPeerId,
      label,
      timestampMs: Number.isFinite(timestampMs) ? timestampMs : 0,
      indices,
      beforeFloats,
      afterFloats,
      beforeMeta,
      afterMeta,
      beforeRevisions,
      afterRevisions,
      beforeMetadata,
      afterMetadata,
    };
    this.nextSeq += 1;
    this.steps.push(step);
    if (this.steps.length > this.maxSteps) {
      this.steps.shift();
    }
    this.cursor = this.steps.length;
    return step;
  }

  /** 마지막 델타 단계를 `restoreSlotMeta`로 원자 복원하며 되돌린다. */
  undo(graph: SoaSceneGraph): BinaryDeltaStep | null {
    if (this.cursor <= 0) return null;
    this.cursor -= 1;
    const step = this.steps[this.cursor];
    if (!step) return null;
    for (let i = 0; i < step.indices.length; i += 1) {
      const idx = step.indices[i] ?? 0;
      if (idx >= graph.capacity) continue;
      writeNodeTwelveFloats(graph, idx, step.beforeFloats, i * DELTA_FLOAT_PAYLOAD_SIZE);
      graph.restoreSlotMeta(
        idx,
        step.beforeMeta[i * 3] ?? 0,
        step.beforeMeta[i * 3 + 1] ?? 0,
        step.beforeMeta[i * 3 + 2] ?? NO_PARENT_INDEX,
        step.beforeMetadata[i] ?? null,
        graph.localPeerId,
      );
      graph.revision[idx] = ((graph.revision[idx] ?? 0) + 1) >>> 0;
    }
    return step;
  }

  /** 되돌린 델타 단계를 `restoreSlotMeta`로 원자 복원하며 다시 적용한다. */
  redo(graph: SoaSceneGraph): BinaryDeltaStep | null {
    if (this.cursor >= this.steps.length) return null;
    const step = this.steps[this.cursor];
    if (!step) return null;
    this.cursor += 1;
    for (let i = 0; i < step.indices.length; i += 1) {
      const idx = step.indices[i] ?? 0;
      if (idx >= graph.capacity) continue;
      writeNodeTwelveFloats(graph, idx, step.afterFloats, i * DELTA_FLOAT_PAYLOAD_SIZE);
      graph.restoreSlotMeta(
        idx,
        step.afterMeta[i * 3] ?? 0,
        step.afterMeta[i * 3 + 1] ?? 0,
        step.afterMeta[i * 3 + 2] ?? NO_PARENT_INDEX,
        step.afterMetadata[i] ?? null,
        graph.localPeerId,
      );
      graph.revision[idx] = ((graph.revision[idx] ?? 0) + 1) >>> 0;
    }
    return step;
  }

  peekLatest(): BinaryDeltaStep | null {
    return this.cursor > 0 ? (this.steps[this.cursor - 1] ?? null) : null;
  }
}

function encodeAsciiPeerId(peerId: string): Uint8Array {
  const safe = (peerId.trim().length > 0 ? peerId.trim() : "local-peer").slice(0, MAX_PEER_ID_BYTES);
  const out = new Uint8Array(safe.length);
  for (let i = 0; i < safe.length; i += 1) {
    const code = safe.charCodeAt(i);
    out[i] = code >= 0x20 && code <= 0x7e ? code : 0x5f;
  }
  return out;
}

function decodeAsciiPeerId(bytes: Uint8Array, offset: number, length: number): string {
  let out = "";
  for (let i = 0; i < length; i += 1) {
    out += String.fromCharCode(bytes[offset + i] ?? 0x5f);
  }
  return out;
}

/** v2 컴팩트 바이너리 델타 직렬화(노드별 리비전 + peerId + 12-float + FNV-1a 체크섬). */
export function serializeBinaryDeltaStep(step: BinaryDeltaStep): Uint8Array {
  const count = step.indices.length;
  const peerBytes = encodeAsciiPeerId(step.peerId);
  const paddedPeerBytes = Math.ceil(peerBytes.length / 4) * 4;
  // 헤더 20B(magic, version, stepSeq, count, peerIdLen) + paddedPeer + 레코드당(idx 4B + rev 4B + 12*4B + 3*4B = 68B) + 체크섬 4B
  const recordBytes = 4 + 4 + DELTA_FLOAT_PAYLOAD_SIZE * 4 + DELTA_META_PAYLOAD_SIZE * 4;
  const totalBytes = 20 + paddedPeerBytes + count * recordBytes + 4;
  const bytes = new Uint8Array(totalBytes);
  const view = new DataView(bytes.buffer);

  view.setUint32(0, BINARY_DELTA_MAGIC, true);
  view.setUint32(4, BINARY_DELTA_VERSION, true);
  view.setUint32(8, step.stepSeq >>> 0, true);
  view.setUint32(12, count >>> 0, true);
  view.setUint32(16, peerBytes.length >>> 0, true);
  bytes.set(peerBytes, 20);

  let offset = 20 + paddedPeerBytes;
  for (let i = 0; i < count; i += 1) {
    view.setUint32(offset, step.indices[i] ?? 0, true);
    view.setUint32(offset + 4, (step.afterRevisions[i] ?? step.stepSeq) >>> 0, true);
    offset += 8;
    const baseF = i * DELTA_FLOAT_PAYLOAD_SIZE;
    for (let f = 0; f < DELTA_FLOAT_PAYLOAD_SIZE; f += 1) {
      view.setFloat32(offset, step.afterFloats[baseF + f] ?? 0, true);
      offset += 4;
    }
    view.setUint32(offset, (step.afterMeta[i * 3] ?? 0) >>> 0, true);
    view.setUint32(offset + 4, (step.afterMeta[i * 3 + 1] ?? 0) >>> 0, true);
    view.setUint32(offset + 8, (step.afterMeta[i * 3 + 2] ?? NO_PARENT_INDEX) >>> 0, true);
    offset += 12;
  }

  view.setUint32(totalBytes - 4, computeFnv1a32(bytes, totalBytes - 4), true);
  return bytes;
}

/** 직렬화된 v2 바이너리 델타 패킷을 체크섬·불변식 검증(fail-closed) 후 복원한다. */
export function deserializeBinaryDeltaStep(bytes: Uint8Array, maxNodes = MAX_SOA_SCENE_NODES): BinaryDeltaDecodeResult {
  if (bytes.byteLength < 24) return { ok: false, errorCode: "invalid-length" };
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== BINARY_DELTA_MAGIC) return { ok: false, errorCode: "invalid-magic" };
  if (view.getUint32(4, true) !== BINARY_DELTA_VERSION) return { ok: false, errorCode: "unsupported-version" };

  const stepSeq = view.getUint32(8, true);
  const count = view.getUint32(12, true);
  const peerIdLen = view.getUint32(16, true);
  if (peerIdLen === 0 || peerIdLen > MAX_PEER_ID_BYTES) return { ok: false, errorCode: "invalid-peer-id" };

  const paddedPeerBytes = Math.ceil(peerIdLen / 4) * 4;
  const recordBytes = 4 + 4 + DELTA_FLOAT_PAYLOAD_SIZE * 4 + DELTA_META_PAYLOAD_SIZE * 4;
  if (bytes.byteLength !== 20 + paddedPeerBytes + count * recordBytes + 4) {
    return { ok: false, errorCode: "invalid-length" };
  }

  const storedChecksum = view.getUint32(bytes.byteLength - 4, true);
  if (storedChecksum !== computeFnv1a32(bytes, bytes.byteLength - 4)) {
    return { ok: false, errorCode: "checksum-mismatch" };
  }

  const peerId = decodeAsciiPeerId(bytes, 20, peerIdLen);
  const indices = new Uint32Array(count);
  const afterRevisions = new Uint32Array(count);
  const afterFloats = new Float32Array(count * DELTA_FLOAT_PAYLOAD_SIZE);
  const afterMeta = new Uint32Array(count * DELTA_META_PAYLOAD_SIZE);
  let offset = 20 + paddedPeerBytes;

  for (let i = 0; i < count; i += 1) {
    const idx = view.getUint32(offset, true);
    const nodeRev = view.getUint32(offset + 4, true);
    if (idx >= maxNodes) return { ok: false, errorCode: "invalid-node-index" };
    indices[i] = idx;
    afterRevisions[i] = nodeRev;
    offset += 8;

    const baseF = i * DELTA_FLOAT_PAYLOAD_SIZE;
    const rawX = view.getFloat32(offset, true);
    const rawY = view.getFloat32(offset + 4, true);
    const rawW = view.getFloat32(offset + 8, true);
    const rawH = view.getFloat32(offset + 12, true);
    if (!Number.isFinite(rawX) || !Number.isFinite(rawY) || !Number.isFinite(rawW) || !Number.isFinite(rawH) || rawW <= 0 || rawH <= 0) {
      return { ok: false, errorCode: "invalid-geometry" };
    }
    afterFloats[baseF] = clampFinite(rawX, -MAX_WORLD_COORD, MAX_WORLD_COORD, 0);
    afterFloats[baseF + 1] = clampFinite(rawY, -MAX_WORLD_COORD, MAX_WORLD_COORD, 0);
    afterFloats[baseF + 2] = clampFinite(rawW, 1, MAX_NODE_DIMENSION, 1);
    afterFloats[baseF + 3] = clampFinite(rawH, 1, MAX_NODE_DIMENSION, 1);
    afterFloats[baseF + 4] = normalizeAngleRad(view.getFloat32(offset + 16, true));
    afterFloats[baseF + 5] = clampFinite(view.getFloat32(offset + 20, true), 0, 1, 1);
    afterFloats[baseF + 6] = clampFinite(view.getFloat32(offset + 24, true), -1_000_000, 1_000_000, 0);
    afterFloats[baseF + 7] = clampFinite(view.getFloat32(offset + 28, true), 0, 1, 0.9);
    afterFloats[baseF + 8] = clampFinite(view.getFloat32(offset + 32, true), 0, 0.4, 0);
    afterFloats[baseF + 9] = ((clampFinite(view.getFloat32(offset + 36, true), -3600, 3600, 0) % 360) + 360) % 360;
    afterFloats[baseF + 10] = clampFinite(view.getFloat32(offset + 40, true), 0, 2048, 8);
    afterFloats[baseF + 11] = clampFinite(view.getFloat32(offset + 44, true), 0, 128, 2);
    offset += DELTA_FLOAT_PAYLOAD_SIZE * 4;

    const flags = view.getUint32(offset, true);
    const kind = view.getUint32(offset + 4, true);
    const parent = view.getUint32(offset + 8, true);
    offset += 12;

    if ((flags & ~VALID_NODE_FLAGS_MASK) !== 0) return { ok: false, errorCode: "invalid-flags" };
    if (kind > MAX_SCENE_NODE_KIND_CODE) return { ok: false, errorCode: "invalid-kind" };
    if (parent !== NO_PARENT_INDEX && (parent >= maxNodes || parent === idx)) {
      return { ok: false, errorCode: "invalid-parent" };
    }

    afterMeta[i * 3] = flags;
    afterMeta[i * 3 + 1] = kind;
    afterMeta[i * 3 + 2] = parent;
  }

  return {
    ok: true,
    step: {
      stepSeq,
      peerId,
      label: "remote-delta",
      timestampMs: 0,
      indices,
      beforeFloats: new Float32Array(count * DELTA_FLOAT_PAYLOAD_SIZE),
      afterFloats,
      beforeMeta: new Uint32Array(count * DELTA_META_PAYLOAD_SIZE),
      afterMeta,
      beforeRevisions: new Uint32Array(count),
      afterRevisions,
      beforeMetadata: new Array<SceneNodeMetadata | null>(count).fill(null),
      afterMetadata: new Array<SceneNodeMetadata | null>(count).fill(null),
    },
  };
}

function wouldCreateParentCycle(graph: SoaSceneGraph, nodeIdx: number, candidateParent: number): boolean {
  if (candidateParent === NO_PARENT_INDEX) return false;
  if (candidateParent === nodeIdx) return true;
  let cur = candidateParent;
  const maxHops = graph.capacity;
  for (let hop = 0; hop < maxHops && cur !== NO_PARENT_INDEX; hop += 1) {
    if (cur === nodeIdx) return true;
    if (cur >= graph.capacity) return true;
    cur = graph.parentIndex[cur] ?? NO_PARENT_INDEX;
  }
  return false;
}

/**
 * 결정론 LWW-CRDT 원격 델타 병합(노드별 리비전 + 사전순 peerId 타이브레이크).
 * - 어떤 도착 순서로 적용해도 두 피어가 동일한 상태로 수렴한다.
 * - 로컬 `NODE_FLAG_SELECTED` 비트를 보존하며, 인덱스는 applied/conflicted/rejected 중 단 하나에만 속한다.
 */
export function mergeRemoteBinaryDeltaConflictFree(
  graph: SoaSceneGraph,
  remoteStep: BinaryDeltaStep,
  _localDirtyNodeIndices: ReadonlySet<number> = new Set(),
  options?: ConflictFreeMergeOptions,
): ConflictFreeMergeResult {
  const appliedIndices: number[] = [];
  const conflictedIndices: number[] = [];
  const rejectedIndices: number[] = [];
  const remotePeerId = remoteStep.peerId.trim().length > 0 ? remoteStep.peerId.trim() : "remote-peer";

  for (let i = 0; i < remoteStep.indices.length; i += 1) {
    const idx = remoteStep.indices[i] ?? 0;
    if (idx >= graph.capacity) {
      rejectedIndices.push(idx);
      continue;
    }

    const baseF = i * DELTA_FLOAT_PAYLOAD_SIZE;
    const x = remoteStep.afterFloats[baseF] ?? Number.NaN;
    const y = remoteStep.afterFloats[baseF + 1] ?? Number.NaN;
    const w = remoteStep.afterFloats[baseF + 2] ?? Number.NaN;
    const h = remoteStep.afterFloats[baseF + 3] ?? Number.NaN;
    const remoteFlags = remoteStep.afterMeta[i * 3] ?? 0;
    const remoteKind = remoteStep.afterMeta[i * 3 + 1] ?? 0;
    const remoteParent = remoteStep.afterMeta[i * 3 + 2] ?? NO_PARENT_INDEX;

    if (
      !Number.isFinite(x)
      || !Number.isFinite(y)
      || !Number.isFinite(w)
      || !Number.isFinite(h)
      || w <= 0
      || h <= 0
      || (remoteFlags & ~VALID_NODE_FLAGS_MASK) !== 0
      || remoteKind > MAX_SCENE_NODE_KIND_CODE
      || (remoteParent !== NO_PARENT_INDEX && (remoteParent >= graph.capacity || wouldCreateParentCycle(graph, idx, remoteParent)))
    ) {
      rejectedIndices.push(idx);
      continue;
    }

    const remoteNodeRev = (remoteStep.afterRevisions[i] ?? remoteStep.stepSeq) >>> 0;
    const localNodeRev = (graph.revision[idx] ?? 0) >>> 0;
    const localOwnerPeerId = options?.localPeerId ?? graph.getNodeOwnerPeerId(idx);

    const remoteWins =
      remoteNodeRev > localNodeRev
      || (remoteNodeRev === localNodeRev && remotePeerId > localOwnerPeerId);

    if (remoteWins) {
      const localSelectedBit = (graph.flags[idx] ?? 0) & NODE_FLAG_SELECTED;
      const mergedFlags = (remoteFlags & ~NODE_FLAG_SELECTED) | localSelectedBit;
      writeNodeTwelveFloats(graph, idx, remoteStep.afterFloats, baseF);
      graph.restoreSlotMeta(idx, mergedFlags, remoteKind, remoteParent, undefined, remotePeerId);
      graph.revision[idx] = remoteNodeRev;
      appliedIndices.push(idx);
    } else {
      conflictedIndices.push(idx);
    }
  }

  return { appliedIndices, conflictedIndices, rejectedIndices };
}
