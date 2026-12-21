import {
  getReadyScene3dWasmKernel,
  preloadScene3dWasmKernel,
} from "../wasm64/scene3d-accelerator/scene3d-wasm64-loader";
import { STUDIO_BG3D_SKP_ORIENTATION_CHECK_MAX_TRIANGLES } from "./studio-bg3d-skp-contract";
import { validateStudioBg3dSkpPrimitive, type StudioBg3dSkpPrimitive } from "./studio-bg3d-skp-mesh-merge";

export const STUDIO_BG3D_SKP_DUPLICATE_TRIANGLE_LIMIT = STUDIO_BG3D_SKP_ORIENTATION_CHECK_MAX_TRIANGLES;
const MAX_CANDIDATES = 32;

interface CleanupResult {
  readonly primitive: StudioBg3dSkpPrimitive;
  readonly removedTriangles: number;
  readonly skipped: boolean;
}

/** 좌표의 부호 있는 0은 같은 위치다. 버퍼 전체를 문자열로 복제하지 않는다. */
function positionHash(bits: Uint32Array, vertex: number): number {
  let hash = 2166136261;
  for (let i = vertex * 3; i < vertex * 3 + 3; i += 1) {
    const value = bits[i] === 0x8000_0000 ? 0 : bits[i];
    hash = Math.imul(hash ^ value, 16777619);
  }
  return hash ^ (hash >>> 16);
}

function hasArea(positions: Float32Array, a: number, b: number, c: number): boolean {
  const ax = positions[a * 3], ay = positions[a * 3 + 1], az = positions[a * 3 + 2];
  const ux = positions[b * 3] - ax, uy = positions[b * 3 + 1] - ay, uz = positions[b * 3 + 2] - az;
  const vx = positions[c * 3] - ax, vy = positions[c * 3 + 1] - ay, vz = positions[c * 3 + 2] - az;
  const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
  // mesh-analysis에서 퇴화로 진단하는 삼각형은 그 개수까지 보존한다.
  return x * x + y * y + z * z >= 1e-24;
}

function sameCorner({ positions, normals, uvs }: StudioBg3dSkpPrimitive, a: number, b: number): boolean {
  for (let axis = 0; axis < 3; axis += 1) {
    const i = a * 3 + axis, j = b * 3 + axis;
    if (positions[i] !== positions[j] || normals[i] !== normals[j]
      || !Number.isFinite(positions[i]) || !Number.isFinite(normals[i])) return false;
  }
  return uvs[a * 2] === uvs[b * 2] && uvs[a * 2 + 1] === uvs[b * 2 + 1]
    && Number.isFinite(uvs[a * 2]) && Number.isFinite(uvs[a * 2 + 1]);
}

function sameOrientedTriangle(primitive: StudioBg3dSkpPrimitive, left: number, right: number): boolean {
  const { indices } = primitive;
  // 시작 꼭짓점만 바뀐 경우를 허용하고 반대 방향의 뒷면은 따로 남긴다.
  for (let shift = 0; shift < 3; shift += 1) {
    if (sameCorner(primitive, indices[left], indices[right + shift])
      && sameCorner(primitive, indices[left + 1], indices[right + (shift + 1) % 3])
      && sameCorner(primitive, indices[left + 2], indices[right + (shift + 2) % 3])) return true;
  }
  return false;
}

/**
 * 한 불투명 프리미티브 안의 완전히 같은 삼각형만 첫 등장 순서로 남긴다.
 * 공유 정의·태그·재질의 경계는 호출부가 병합 전에 보장한다.
 * 최대 15만 면에서 탐색용 정수 배열 약 1.8MB, 결과 인덱스 최대 1.8MB를 쓴다.
 */
export function removeStudioBg3dSkpDuplicateTriangles(primitive: StudioBg3dSkpPrimitive): CleanupResult {
  validateStudioBg3dSkpPrimitive(primitive);
  const { positions, normals, uvs, indices } = primitive;
  const count = indices.length / 3;
  if (count > STUDIO_BG3D_SKP_DUPLICATE_TRIANGLE_LIMIT) return { primitive, removedTriangles: 0, skipped: true };
  if (count < 2) return { primitive, removedTriangles: 0, skipped: false };

  const kernel = getReadyScene3dWasmKernel();
  if (kernel) {
    try {
      const wasmResult = kernel.skpDedupOrientedTriangles(
        positions,
        normals,
        uvs,
        indices,
        STUDIO_BG3D_SKP_DUPLICATE_TRIANGLE_LIMIT,
      );
      if (wasmResult.skipped) return { primitive, removedTriangles: 0, skipped: true };
      if (wasmResult.removedTriangles === 0) return { primitive, removedTriangles: 0, skipped: false };
      return {
        primitive: { ...primitive, indices: wasmResult.indices },
        removedTriangles: wasmResult.removedTriangles,
        skipped: false,
      };
    } catch {
      // WASM 인스턴스가 해제되었거나 선형 메모리 할당에 실패한 경우 결정적 JS 경로로 폴백한다.
    }
  } else {
    void preloadScene3dWasmKernel();
  }

  const bits = new Uint32Array(positions.buffer, positions.byteOffset, positions.length);
  // 연결 목록은 1부터 시작하며 0은 끝, -1은 결과에서 제외할 중복 면이다.
  const heads = new Int32Array(count * 2 + 1);
  const links = new Int32Array(count);
  let removedTriangles = 0;
  for (let triangle = 0; triangle < count; triangle += 1) {
    const offset = triangle * 3;
    const a = indices[offset], b = indices[offset + 1], c = indices[offset + 2];
    if (!hasArea(positions, a, b, c)) continue;
    const hash = (positionHash(bits, a) + positionHash(bits, b) + positionHash(bits, c)) >>> 0;
    const bucket = hash % heads.length;
    let candidates = 0;
    for (let entry = heads[bucket]; entry !== 0; entry = links[entry - 1]) {
      // 비정상적으로 긴 충돌 목록은 부분 변경도 버리고 원본으로 돌아간다.
      if (++candidates > MAX_CANDIDATES) return { primitive, removedTriangles: 0, skipped: true };
      if (sameOrientedTriangle(primitive, offset, (entry - 1) * 3)) {
        links[triangle] = -1;
        removedTriangles += 1;
        break;
      }
    }
    if (links[triangle] !== -1) {
      links[triangle] = heads[bucket];
      heads[bucket] = triangle + 1;
    }
  }
  if (removedTriangles === 0) return { primitive, removedTriangles, skipped: false };

  const kept = new Uint32Array(indices.length - removedTriangles * 3);
  let next = 0;
  for (let i = 0; i < count; i += 1) {
    if (links[i] === -1) continue;
    kept[next++] = indices[i * 3];
    kept[next++] = indices[i * 3 + 1];
    kept[next++] = indices[i * 3 + 2];
  }
  return { primitive: { ...primitive, indices: kept }, removedTriangles, skipped: false };
}
