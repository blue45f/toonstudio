/**
 * Studio Lift 3D — 편집 메시를 GPU/GLB 가 바로 먹는 인터리브 없는 버퍼로 편다.
 *
 * 화면 미리보기와 GLB 내보내기가 **같은 버퍼**를 쓰게 하려고 따로 뺐다. 두 경로가 각자
 * 삼각형화·법선 계산을 하면 미리보기에서 멀쩡하던 형상이 파일에서만 뒤집히는 부류의 차이가
 * 조용히 생긴다.
 */

import { recomputeAreaWeightedNormalsFast } from "../mesh-topology/editable-mesh-fast-normals";
import { studioEditableMeshToTriangleSoup } from "../studio-editable-half-edge-mesh";

import type { StudioLift3dGeometry } from "./studio-lift3d-mesh";

export interface StudioLift3dRenderBuffers {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  /** glTF TEXCOORD_0 규약과 동일(좌상단 원점). */
  readonly uvs: Float32Array;
  readonly indices: Uint32Array;
  readonly vertexCount: number;
  readonly triangleCount: number;
}

/** 면적 가중 평균 법선. 앞뒤 껍질이 공유하는 봉합선 정점에서 실루엣이 부드럽게 넘어간다. */
export function computeStudioLift3dNormals(
  positions: Float32Array,
  indices: Uint32Array,
): Float32Array {
  return recomputeAreaWeightedNormalsFast(positions, indices);
}

/**
 * 옆벽은 앞면 테두리의 색을 이어 쓰고 뒤판은 대표색 한 점을 쓴다.
 * 법선을 계산한 뒤에만 UV 경계의 뒤쪽 정점을 나눠 매끄러운 명암과 편집 위상을 유지한다.
 */
function withPropRimUvs(input: StudioLift3dRenderBuffers, rim: readonly number[]): StudioLift3dRenderBuffers {
  const vertexCount = input.vertexCount + rim.length;
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  positions.set(input.positions);
  normals.set(input.normals);
  uvs.set(input.uvs);
  const copy = new Uint32Array(input.vertexCount);
  rim.forEach((rear, offset) => {
    const index = input.vertexCount + offset;
    copy[rear] = index;
    positions.set(input.positions.subarray(rear * 3, rear * 3 + 3), index * 3);
    normals.set(input.normals.subarray(rear * 3, rear * 3 + 3), index * 3);
    // 셸 방출 순서는 같은 XY에 앞(짝수)·뒤(홀수)가 한 쌍이다.
    uvs.set(input.uvs.subarray((rear - 1) * 2, rear * 2), index * 2);
  });
  const { indices } = input;
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] ?? 0;
    const b = indices[i + 1] ?? 0;
    const c = indices[i + 2] ?? 0;
    if ((a & 1) === (b & 1) && (a & 1) === (c & 1)) continue;
    indices[i] = copy[a] || a;
    indices[i + 1] = copy[b] || b;
    indices[i + 2] = copy[c] || c;
  }
  return { positions, normals, uvs, indices, vertexCount, triangleCount: input.triangleCount };
}

export function buildStudioLift3dRenderBuffers(
  geometry: StudioLift3dGeometry,
): StudioLift3dRenderBuffers {
  const soup = studioEditableMeshToTriangleSoup(geometry.mesh);
  const vertexCount = geometry.mesh.vertices.length;
  const uvs = new Float32Array(vertexCount * 2);
  for (let i = 0; i < vertexCount; i += 1) {
    const uv = geometry.uvs[i];
    if (uv === undefined) continue;
    uvs[i * 2] = uv.u;
    uvs[i * 2 + 1] = uv.v;
  }
  const buffers = {
    positions: soup.positions,
    normals: computeStudioLift3dNormals(soup.positions, soup.indices),
    uvs,
    indices: soup.indices,
    vertexCount,
    triangleCount: soup.indices.length / 3,
  };
  return geometry.propRim?.length ? withPropRimUvs(buffers, geometry.propRim) : buffers;
}
