/**
 * 0ms 바이너리 델타 실행 취소/다시 실행 링(`BinaryDeltaHistoryRing`),
 * FNV-1a 체크섬 직렬화/역직렬화, 오프라인→온라인 충돌 없는 병합 엔진.
 *
 * 전체 JSON 직렬화 없이 실제 변경된 노드 인덱스와 10-float + 3-u32 페이로드만 저장한다.
 */

import {
  MAX_SOA_SCENE_NODES,
  NO_PARENT_INDEX,
  clampFinite,
  type SoaSceneGraph,
} from "./soa-scene-graph-and-hit-test";

export const DELTA_FLOAT_PAYLOAD_SIZE = 10;
export const DELTA_META_PAYLOAD_SIZE = 3;

/** 바이너리 델타 직렬화 매직 헤더("TSDG")와 프로토콜 버전. */
export const BINARY_DELTA_MAGIC = 0x5453_4447;
export const BINARY_DELTA_VERSION = 1;

export interface NodeStateCapture {
  readonly indices: Uint32Array;
  readonly floats: Float32Array;
  readonly meta: Uint32Array;
}

export interface BinaryDeltaStep {
  readonly stepSeq: number;
  readonly label: string;
  readonly timestampMs: number;
  readonly indices: Uint32Array;
  readonly beforeFloats: Float32Array;
  readonly afterFloats: Float32Array;
  readonly beforeMeta: Uint32Array;
  readonly afterMeta: Uint32Array;
}

export interface BinaryDeltaDecodeResult {
  readonly ok: boolean;
  readonly step?: BinaryDeltaStep;
  readonly errorCode?: "invalid-length" | "invalid-magic" | "unsupported-version" | "checksum-mismatch" | "invalid-node-index";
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

function readNodeTenFloats(graph: SoaSceneGraph, idx: number, out: Float32Array, offset: number): void {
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
}

function writeNodeTenFloats(graph: SoaSceneGraph, idx: number, src: Float32Array, offset: number): void {
  graph.x[idx] = src[offset] ?? 0;
  graph.y[idx] = src[offset + 1] ?? 0;
  graph.width[idx] = src[offset + 2] ?? 1;
  graph.height[idx] = src[offset + 3] ?? 1;
  graph.rotationRad[idx] = src[offset + 4] ?? 0;
  graph.opacity[idx] = src[offset + 5] ?? 1;
  graph.zOrder[idx] = src[offset + 6] ?? 0;
  graph.colorL[idx] = src[offset + 7] ?? 0.9;
  graph.colorC[idx] = src[offset + 8] ?? 0;
  graph.colorH[idx] = src[offset + 9] ?? 0;
}

/** 변경 전 지정 노드들의 10-float + 3-u32 페이로드를 바이너리 버퍼로 캡처한다. */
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
  for (let i = 0; i < indices.length; i += 1) {
    const idx = indices[i] ?? 0;
    readNodeTenFloats(graph, idx, floats, i * DELTA_FLOAT_PAYLOAD_SIZE);
    meta[i * 3] = graph.flags[idx] ?? 0;
    meta[i * 3 + 1] = graph.kind[idx] ?? 0;
    meta[i * 3 + 2] = graph.parentIndex[idx] ?? NO_PARENT_INDEX;
  }
  return { indices, floats, meta };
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
        + step.afterMeta.byteLength;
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
      readNodeTenFloats(graph, idx, currentScratch, 0);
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

    for (let k = 0; k < count; k += 1) {
      const srcPos = changedSlots[k] ?? 0;
      const nodeIdx = before.indices[srcPos] ?? 0;
      indices[k] = nodeIdx;
      const dstF = k * DELTA_FLOAT_PAYLOAD_SIZE;
      const srcF = srcPos * DELTA_FLOAT_PAYLOAD_SIZE;
      for (let f = 0; f < DELTA_FLOAT_PAYLOAD_SIZE; f += 1) {
        beforeFloats[dstF + f] = before.floats[srcF + f] ?? 0;
      }
      readNodeTenFloats(graph, nodeIdx, afterFloats, dstF);

      beforeMeta[k * 3] = before.meta[srcPos * 3] ?? 0;
      beforeMeta[k * 3 + 1] = before.meta[srcPos * 3 + 1] ?? 0;
      beforeMeta[k * 3 + 2] = before.meta[srcPos * 3 + 2] ?? NO_PARENT_INDEX;

      afterMeta[k * 3] = graph.flags[nodeIdx] ?? 0;
      afterMeta[k * 3 + 1] = graph.kind[nodeIdx] ?? 0;
      afterMeta[k * 3 + 2] = graph.parentIndex[nodeIdx] ?? NO_PARENT_INDEX;
      graph.revision[nodeIdx] = ((graph.revision[nodeIdx] ?? 0) + 1) >>> 0;
    }

    if (this.cursor < this.steps.length) {
      this.steps = this.steps.slice(0, this.cursor);
    }

    const step: BinaryDeltaStep = {
      stepSeq: this.nextSeq,
      label,
      timestampMs: Number.isFinite(timestampMs) ? timestampMs : 0,
      indices,
      beforeFloats,
      afterFloats,
      beforeMeta,
      afterMeta,
    };
    this.nextSeq += 1;
    this.steps.push(step);
    if (this.steps.length > this.maxSteps) {
      this.steps.shift();
    }
    this.cursor = this.steps.length;
    return step;
  }

  /** 마지막 델타 단계를 O(변경 노드 수)로 되돌린다. */
  undo(graph: SoaSceneGraph): BinaryDeltaStep | null {
    if (this.cursor <= 0) return null;
    this.cursor -= 1;
    const step = this.steps[this.cursor];
    if (!step) return null;
    for (let i = 0; i < step.indices.length; i += 1) {
      const idx = step.indices[i] ?? 0;
      if (idx >= graph.capacity) continue;
      writeNodeTenFloats(graph, idx, step.beforeFloats, i * DELTA_FLOAT_PAYLOAD_SIZE);
      graph.flags[idx] = step.beforeMeta[i * 3] ?? 0;
      graph.kind[idx] = step.beforeMeta[i * 3 + 1] ?? 0;
      graph.parentIndex[idx] = step.beforeMeta[i * 3 + 2] ?? NO_PARENT_INDEX;
      graph.revision[idx] = ((graph.revision[idx] ?? 0) + 1) >>> 0;
    }
    return step;
  }

  /** 되돌린 델타 단계를 O(변경 노드 수)로 다시 적용한다. */
  redo(graph: SoaSceneGraph): BinaryDeltaStep | null {
    if (this.cursor >= this.steps.length) return null;
    const step = this.steps[this.cursor];
    if (!step) return null;
    this.cursor += 1;
    for (let i = 0; i < step.indices.length; i += 1) {
      const idx = step.indices[i] ?? 0;
      if (idx >= graph.capacity) continue;
      writeNodeTenFloats(graph, idx, step.afterFloats, i * DELTA_FLOAT_PAYLOAD_SIZE);
      graph.flags[idx] = step.afterMeta[i * 3] ?? 0;
      graph.kind[idx] = step.afterMeta[i * 3 + 1] ?? 0;
      graph.parentIndex[idx] = step.afterMeta[i * 3 + 2] ?? NO_PARENT_INDEX;
      graph.revision[idx] = ((graph.revision[idx] ?? 0) + 1) >>> 0;
    }
    return step;
  }

  peekLatest(): BinaryDeltaStep | null {
    return this.cursor > 0 ? (this.steps[this.cursor - 1] ?? null) : null;
  }
}

/** 오프라인→온라인 동기화용 컴팩트 바이너리 패킷으로 델타 단계를 직렬화한다(체크섬 포함). */
export function serializeBinaryDeltaStep(step: BinaryDeltaStep): Uint8Array {
  const count = step.indices.length;
  const recordBytes = 4 + DELTA_FLOAT_PAYLOAD_SIZE * 4 + DELTA_META_PAYLOAD_SIZE * 4;
  const totalBytes = 16 + count * recordBytes + 4;
  const bytes = new Uint8Array(totalBytes);
  const view = new DataView(bytes.buffer);

  view.setUint32(0, BINARY_DELTA_MAGIC, true);
  view.setUint32(4, BINARY_DELTA_VERSION, true);
  view.setUint32(8, step.stepSeq >>> 0, true);
  view.setUint32(12, count >>> 0, true);

  let offset = 16;
  for (let i = 0; i < count; i += 1) {
    view.setUint32(offset, step.indices[i] ?? 0, true);
    offset += 4;
    const baseF = i * DELTA_FLOAT_PAYLOAD_SIZE;
    for (let f = 0; f < DELTA_FLOAT_PAYLOAD_SIZE; f += 1) {
      view.setFloat32(offset, step.afterFloats[baseF + f] ?? 0, true);
      offset += 4;
    }
    view.setUint32(offset, step.afterMeta[i * 3] ?? 0, true);
    view.setUint32(offset + 4, step.afterMeta[i * 3 + 1] ?? 0, true);
    view.setUint32(offset + 8, step.afterMeta[i * 3 + 2] ?? NO_PARENT_INDEX, true);
    offset += 12;
  }

  view.setUint32(totalBytes - 4, computeFnv1a32(bytes, totalBytes - 4), true);
  return bytes;
}

/** 직렬화된 바이너리 델타 패킷을 무결성 검증(fail-closed) 후 복원한다. */
export function deserializeBinaryDeltaStep(bytes: Uint8Array, maxNodes = MAX_SOA_SCENE_NODES): BinaryDeltaDecodeResult {
  if (bytes.byteLength < 20) return { ok: false, errorCode: "invalid-length" };
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== BINARY_DELTA_MAGIC) return { ok: false, errorCode: "invalid-magic" };
  if (view.getUint32(4, true) !== BINARY_DELTA_VERSION) return { ok: false, errorCode: "unsupported-version" };

  const stepSeq = view.getUint32(8, true);
  const count = view.getUint32(12, true);
  const recordBytes = 4 + DELTA_FLOAT_PAYLOAD_SIZE * 4 + DELTA_META_PAYLOAD_SIZE * 4;
  if (bytes.byteLength !== 16 + count * recordBytes + 4) return { ok: false, errorCode: "invalid-length" };

  const storedChecksum = view.getUint32(bytes.byteLength - 4, true);
  if (storedChecksum !== computeFnv1a32(bytes, bytes.byteLength - 4)) {
    return { ok: false, errorCode: "checksum-mismatch" };
  }

  const indices = new Uint32Array(count);
  const afterFloats = new Float32Array(count * DELTA_FLOAT_PAYLOAD_SIZE);
  const afterMeta = new Uint32Array(count * DELTA_META_PAYLOAD_SIZE);
  let offset = 16;

  for (let i = 0; i < count; i += 1) {
    const idx = view.getUint32(offset, true);
    if (idx >= maxNodes) return { ok: false, errorCode: "invalid-node-index" };
    indices[i] = idx;
    offset += 4;
    const baseF = i * DELTA_FLOAT_PAYLOAD_SIZE;
    for (let f = 0; f < DELTA_FLOAT_PAYLOAD_SIZE; f += 1) {
      const val = view.getFloat32(offset, true);
      afterFloats[baseF + f] = Number.isFinite(val) ? val : 0;
      offset += 4;
    }
    afterMeta[i * 3] = view.getUint32(offset, true);
    afterMeta[i * 3 + 1] = view.getUint32(offset + 4, true);
    afterMeta[i * 3 + 2] = view.getUint32(offset + 8, true);
    offset += 12;
  }

  return {
    ok: true,
    step: {
      stepSeq,
      label: "remote-delta",
      timestampMs: 0,
      indices,
      beforeFloats: new Float32Array(count * DELTA_FLOAT_PAYLOAD_SIZE),
      afterFloats,
      beforeMeta: new Uint32Array(count * DELTA_META_PAYLOAD_SIZE),
      afterMeta,
    },
  };
}

/** 오프라인→온라인 원격 델타를 결정론적 충돌 규칙으로 병합한다. */
export function mergeRemoteBinaryDeltaConflictFree(
  graph: SoaSceneGraph,
  remoteStep: BinaryDeltaStep,
  localDirtyNodeIndices: ReadonlySet<number>,
): ConflictFreeMergeResult {
  const appliedIndices: number[] = [];
  const conflictedIndices: number[] = [];
  const rejectedIndices: number[] = [];

  for (let i = 0; i < remoteStep.indices.length; i += 1) {
    const idx = remoteStep.indices[i] ?? 0;
    if (idx >= graph.capacity) {
      rejectedIndices.push(idx);
      continue;
    }
    const baseF = i * DELTA_FLOAT_PAYLOAD_SIZE;
    const w = remoteStep.afterFloats[baseF + 2] ?? 0;
    const h = remoteStep.afterFloats[baseF + 3] ?? 0;
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
      rejectedIndices.push(idx);
      continue;
    }

    const isLocalDirty = localDirtyNodeIndices.has(idx);
    const localRev = graph.revision[idx] ?? 0;
    if (isLocalDirty && remoteStep.stepSeq <= localRev) {
      conflictedIndices.push(idx);
      continue;
    }
    if (isLocalDirty) conflictedIndices.push(idx);

    writeNodeTenFloats(graph, idx, remoteStep.afterFloats, baseF);
    graph.flags[idx] = remoteStep.afterMeta[i * 3] ?? graph.flags[idx] ?? 0;
    graph.kind[idx] = remoteStep.afterMeta[i * 3 + 1] ?? graph.kind[idx] ?? 0;
    graph.parentIndex[idx] = remoteStep.afterMeta[i * 3 + 2] ?? NO_PARENT_INDEX;
    graph.revision[idx] = Math.max(localRev + 1, remoteStep.stepSeq) >>> 0;
    appliedIndices.push(idx);
  }

  return { appliedIndices, conflictedIndices, rejectedIndices };
}
