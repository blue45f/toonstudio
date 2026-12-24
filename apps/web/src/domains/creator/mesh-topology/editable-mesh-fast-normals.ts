/**
 * 편집 메시·Lift3D 공용 고속 면적 가중 정점 법선 재계산 및 양자화 정점 용접 어댑터.
 *
 * - `getReadyScene3dWasmKernel()`이 준비되어 있으면 Rust WASM64/WASM32 커널을 즉시 호출한다.
 * - 미예열 상태에서는 `void preloadScene3dWasmKernel()`로 비동기 예열만 요청하고,
 *   Rust 커널과 동일한 결정적 TypeScript 구현으로 즉시 계산해 반환한다.
 */

import {
  getReadyScene3dWasmKernel,
  preloadScene3dWasmKernel,
  type Scene3dWasmKernel,
  type Scene3dWeldVerticesResult,
} from "../wasm64/scene3d-accelerator/scene3d-wasm64-loader";
import {
  createScene3dPersistentArena,
  type Scene3dArenaSlot,
  type Scene3dPersistentArena,
} from "../wasm64/scene3d-accelerator/scene3d-wasm64-persistent-arena";

export type EditableMeshFastNormalsBackend = "wasm64" | "wasm32" | "ts-fallback";

export interface EditableMeshAreaNormalsResult {
  readonly normals: Float32Array;
  readonly backend: EditableMeshFastNormalsBackend;
}

export interface EditableMeshWeldVerticesResult extends Scene3dWeldVerticesResult {
  readonly backend: EditableMeshFastNormalsBackend;
}

const MAX_SAFE_QUANTIZED_COORD = 9_007_199_254_740_991;

function validatePositionsAndIndices(
  positions: Float32Array,
  indices: Uint32Array,
  requireTriangleIndices: boolean,
): number {
  if (positions.length % 3 !== 0) {
    throw new RangeError(`정점 위치 배열 길이(${positions.length})는 3의 배수여야 합니다.`);
  }
  if (requireTriangleIndices && indices.length % 3 !== 0) {
    throw new RangeError(`삼각형 인덱스 배열 길이(${indices.length})는 3의 배수여야 합니다.`);
  }
  const vertexCount = positions.length / 3;
  for (let i = 0; i < indices.length; i += 1) {
    if (indices[i]! >= vertexCount) {
      throw new RangeError(`정점 인덱스(${indices[i]})가 정점 수(${vertexCount}) 범위를 벗어났습니다.`);
    }
  }
  return vertexCount;
}

function quantizeCoordF32(value: number, invEps: number): number {
  const scaled = value * invEps;
  if (!Number.isFinite(scaled)) return 0;
  const rounded = Math.floor(scaled + 0.5);
  if (rounded > MAX_SAFE_QUANTIZED_COORD) return MAX_SAFE_QUANTIZED_COORD;
  if (rounded < -MAX_SAFE_QUANTIZED_COORD) return -MAX_SAFE_QUANTIZED_COORD;
  return rounded === 0 ? 0 : rounded;
}

function hashQuantizedCell(qx: number, qy: number, qz: number): number {
  let h = Math.imul(qx | 0, 0x9e3779b1);
  h ^= Math.imul(qy | 0, 0x85ebca77);
  h ^= Math.imul(qz | 0, 0xc2b2ae3d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  return (h ^ (h >>> 12)) >>> 0;
}

function nextPowerOfTwo(value: number): number {
  let cap = 8;
  while (cap < value) cap <<= 1;
  return cap;
}

/**
 * 결정적 TypeScript 면적 가중 정점 법선 계산(Rust `recompute_area_weighted_normals_f32` 동등 계약).
 * 퇴화·고립 정점(`lenSq <= 1e-12`)은 단위 벡터 `[0, 1, 0]`으로 정규화한다.
 */
export function recomputeAreaWeightedNormalsTs(
  positions: Float32Array,
  indices: Uint32Array,
): Float32Array {
  const vertexCount = validatePositionsAndIndices(positions, indices, true);
  const normals = new Float32Array(positions.length);
  if (vertexCount === 0) return normals;

  for (let i = 0; i < indices.length; i += 3) {
    const ab = indices[i]! * 3;
    const bb = indices[i + 1]! * 3;
    const cb = indices[i + 2]! * 3;

    const ux = Math.fround(positions[bb]! - positions[ab]!);
    const uy = Math.fround(positions[bb + 1]! - positions[ab + 1]!);
    const uz = Math.fround(positions[bb + 2]! - positions[ab + 2]!);
    const vx = Math.fround(positions[cb]! - positions[ab]!);
    const vy = Math.fround(positions[cb + 1]! - positions[ab + 1]!);
    const vz = Math.fround(positions[cb + 2]! - positions[ab + 2]!);

    const nx = Math.fround(Math.fround(uy * vz) - Math.fround(uz * vy));
    const ny = Math.fround(Math.fround(uz * vx) - Math.fround(ux * vz));
    const nz = Math.fround(Math.fround(ux * vy) - Math.fround(uy * vx));

    normals[ab] = normals[ab]! + nx;
    normals[ab + 1] = normals[ab + 1]! + ny;
    normals[ab + 2] = normals[ab + 2]! + nz;
    normals[bb] = normals[bb]! + nx;
    normals[bb + 1] = normals[bb + 1]! + ny;
    normals[bb + 2] = normals[bb + 2]! + nz;
    normals[cb] = normals[cb]! + nx;
    normals[cb + 1] = normals[cb + 1]! + ny;
    normals[cb + 2] = normals[cb + 2]! + nz;
  }

  for (let i = 0; i < normals.length; i += 3) {
    const nx = normals[i]!;
    const ny = normals[i + 1]!;
    const nz = normals[i + 2]!;
    const lenSq = Math.fround(
      Math.fround(Math.fround(nx * nx) + Math.fround(ny * ny)) + Math.fround(nz * nz),
    );
    if (lenSq > 1e-12 && Number.isFinite(lenSq)) {
      const inv = Math.fround(1 / Math.fround(Math.sqrt(lenSq)));
      normals[i] = Math.fround(nx * inv);
      normals[i + 1] = Math.fround(ny * inv);
      normals[i + 2] = Math.fround(nz * inv);
    } else {
      normals[i] = 0;
      normals[i + 1] = 1;
      normals[i + 2] = 0;
    }
  }
  return normals;
}

/**
 * 실행 백엔드 출처와 함께 면적 가중 정점 법선을 계산한다.
 * WASM64/WASM32 커널이 준비되면 즉시 가속하고, 미예열 시 비동기 예열 후 TS 폴백을 수행한다.
 */
export function recomputeAreaWeightedNormalsWithBackend(
  positions: Float32Array,
  indices: Uint32Array,
): EditableMeshAreaNormalsResult {
  const vertexCount = validatePositionsAndIndices(positions, indices, true);
  const kernel = getReadyScene3dWasmKernel();
  if (vertexCount === 0) {
    return {
      normals: new Float32Array(0),
      backend: kernel ? kernel.backend : "ts-fallback",
    };
  }
  if (kernel) {
    try {
      return {
        normals: kernel.recomputeAreaWeightedNormals(positions, indices),
        backend: kernel.backend,
      };
    } catch {
      // WASM 인스턴스가 해제되었거나 메모리 할당에 실패한 경우 결정적 TS로 폴백한다.
    }
  } else {
    void preloadScene3dWasmKernel();
  }
  return {
    normals: recomputeAreaWeightedNormalsTs(positions, indices),
    backend: "ts-fallback",
  };
}

/** 면적 가중 정점 법선을 고속 계산한다(WASM64 우선, 미예열 시 결정적 TS 폴백). */
export function recomputeAreaWeightedNormalsFast(
  positions: Float32Array,
  indices: Uint32Array,
): Float32Array {
  return recomputeAreaWeightedNormalsWithBackend(positions, indices).normals;
}

interface NormalsIntoArenaEntry {
  readonly arena: Scene3dPersistentArena;
  readonly positions: Scene3dArenaSlot<Float32Array>;
  readonly indices: Scene3dArenaSlot<Uint32Array>;
  readonly outNormals: Scene3dArenaSlot<Float32Array>;
}

const normalsIntoArenaCache = new WeakMap<Scene3dWasmKernel, NormalsIntoArenaEntry>();

function acquireNormalsIntoArena(
  kernel: Scene3dWasmKernel,
  posLen: number,
  idxLen: number,
): NormalsIntoArenaEntry | null {
  const existing = normalsIntoArenaCache.get(kernel);
  if (existing && !existing.arena.getStats().disposed) {
    // 모든 슬롯 확장을 getView() 이전에 완료해 memory.grow detach를 방지한다.
    if (posLen > existing.positions.length) existing.positions.resize(posLen);
    if (idxLen > existing.indices.length) existing.indices.resize(idxLen);
    if (posLen > existing.outNormals.length) existing.outNormals.resize(posLen);
    return existing;
  }
  const arena = createScene3dPersistentArena(kernel);
  if (!arena) return null;
  const entry: NormalsIntoArenaEntry = {
    arena,
    positions: arena.allocF32("normals_in_pos", Math.max(3, posLen), 16),
    indices: arena.allocU32("normals_in_idx", Math.max(3, idxLen), 16),
    outNormals: arena.allocF32("normals_out", Math.max(3, posLen), 16),
  };
  normalsIntoArenaCache.set(kernel, entry);
  kernel.getRawAccess().onDispose(() => {
    normalsIntoArenaCache.delete(kernel);
    entry.arena.dispose();
  });
  return entry;
}

/**
 * 준비된 WASM SIMD128 커널(`wasm_scene3d_recompute_area_weighted_normals_f32`)로
 * 호출자 소유의 `outNormals` 버퍼에 면적 가중 정점 법선을 무할당 제자리 기록한다.
 * 커널 미초기화·해제·입력 규격 불일치 시 예외 없이 `false`를 반환한다.
 */
export function recomputeAreaWeightedNormalsInto(
  positions: Float32Array,
  indices: Uint32Array | Uint16Array,
  outNormals: Float32Array,
  kernelOverride?: Scene3dWasmKernel | null,
): boolean {
  const kernel = kernelOverride !== undefined ? kernelOverride : getReadyScene3dWasmKernel();
  if (!kernel) return false;
  const posLen = positions.length;
  const idxLen = indices.length;
  if (posLen % 3 !== 0 || idxLen % 3 !== 0 || outNormals.length < posLen) {
    return false;
  }
  if (posLen === 0) return idxLen === 0;
  if (kernel.getRawAccess().isDisposed()) return false;

  try {
    const entry = acquireNormalsIntoArena(kernel, posLen, idxLen);
    if (!entry) return false;
    entry.positions.getView().set(positions);
    if (idxLen > 0) entry.indices.getView().set(indices);
    entry.arena.runRecomputeNormalsInPlace(
      entry.positions,
      entry.indices,
      entry.outNormals,
      posLen / 3,
      idxLen,
    );
    const outView = entry.outNormals.getView();
    if (outView.length === posLen) {
      outNormals.set(outView);
    } else {
      for (let i = 0; i < posLen; i += 1) outNormals[i] = outView[i]!;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * 결정적 TypeScript 양자화 격자 정점 용접(Rust `weld_quantized_vertices_f32` 동등 계약).
 * 같은 격자 셀에 먼저 등장한 정점 좌표를 보존하고 인덱스·리맵 배열을 반환한다.
 */
export function weldQuantizedVerticesTs(
  positions: Float32Array,
  indices: Uint32Array,
  epsilon: number,
): EditableMeshWeldVerticesResult {
  if (!Number.isFinite(epsilon) || epsilon <= 0) {
    throw new RangeError(`용접 허용 오차 epsilon(${epsilon})은 0보다 큰 유한수여야 합니다.`);
  }
  const vertexCount = validatePositionsAndIndices(positions, indices, false);
  if (vertexCount === 0) {
    return {
      positions: new Float32Array(0),
      indices: new Uint32Array(0),
      remap: new Uint32Array(0),
      uniqueVertexCount: 0,
      backend: "ts-fallback",
    };
  }

  // Rust FFI의 f32 epsilon 전달과 동일한 역수를 사용해 격자 경계 판정을 일치시킨다.
  const invEps = 1.0 / Math.fround(epsilon);
  const bucketCount = nextPowerOfTwo(vertexCount * 2);
  const bucketMask = bucketCount - 1;
  const heads = new Int32Array(bucketCount).fill(-1);
  const nextLinks = new Int32Array(vertexCount);
  const cellX = new Float64Array(vertexCount);
  const cellY = new Float64Array(vertexCount);
  const cellZ = new Float64Array(vertexCount);
  const outPositionsScratch = new Float32Array(positions.length);
  const remap = new Uint32Array(vertexCount);
  let uniqueVertexCount = 0;

  for (let v = 0; v < vertexCount; v += 1) {
    const base = v * 3;
    const x = positions[base]!;
    const y = positions[base + 1]!;
    const z = positions[base + 2]!;
    const qx = quantizeCoordF32(x, invEps);
    const qy = quantizeCoordF32(y, invEps);
    const qz = quantizeCoordF32(z, invEps);
    const bucket = hashQuantizedCell(qx, qy, qz) & bucketMask;

    let found = -1;
    for (let cursor = heads[bucket]!; cursor !== -1; cursor = nextLinks[cursor]!) {
      if (cellX[cursor] === qx && cellY[cursor] === qy && cellZ[cursor] === qz) {
        found = cursor;
        break;
      }
    }

    if (found !== -1) {
      remap[v] = found;
    } else {
      const assigned = uniqueVertexCount;
      const dst = assigned * 3;
      outPositionsScratch[dst] = x;
      outPositionsScratch[dst + 1] = y;
      outPositionsScratch[dst + 2] = z;
      cellX[assigned] = qx;
      cellY[assigned] = qy;
      cellZ[assigned] = qz;
      nextLinks[assigned] = heads[bucket]!;
      heads[bucket] = assigned;
      remap[v] = assigned;
      uniqueVertexCount += 1;
    }
  }

  const outIndices = new Uint32Array(indices.length);
  for (let i = 0; i < indices.length; i += 1) {
    outIndices[i] = remap[indices[i]!]!;
  }

  return {
    positions: outPositionsScratch.slice(0, uniqueVertexCount * 3),
    indices: outIndices,
    remap,
    uniqueVertexCount,
    backend: "ts-fallback",
  };
}

/** 양자화 격자 정점 용접을 고속 실행한다(WASM64 우선, 미예열 시 결정적 TS 폴백). */
export function weldQuantizedVerticesFast(
  positions: Float32Array,
  indices: Uint32Array,
  epsilon: number,
): EditableMeshWeldVerticesResult {
  if (!Number.isFinite(epsilon) || epsilon <= 0) {
    throw new RangeError(`용접 허용 오차 epsilon(${epsilon})은 0보다 큰 유한수여야 합니다.`);
  }
  const vertexCount = validatePositionsAndIndices(positions, indices, false);
  const kernel = getReadyScene3dWasmKernel();
  if (vertexCount === 0) {
    return {
      positions: new Float32Array(0),
      indices: new Uint32Array(0),
      remap: new Uint32Array(0),
      uniqueVertexCount: 0,
      backend: kernel ? kernel.backend : "ts-fallback",
    };
  }
  if (kernel) {
    try {
      const welded = kernel.weldQuantizedVertices(positions, indices, epsilon);
      return { ...welded, backend: kernel.backend };
    } catch {
      // WASM 인스턴스가 해제되었거나 메모리 할당에 실패한 경우 결정적 TS로 폴백한다.
    }
  } else {
    void preloadScene3dWasmKernel();
  }
  return weldQuantizedVerticesTs(positions, indices, epsilon);
}
