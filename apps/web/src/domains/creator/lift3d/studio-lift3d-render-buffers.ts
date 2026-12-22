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
  return {
    positions: soup.positions,
    normals: computeStudioLift3dNormals(soup.positions, soup.indices),
    uvs,
    indices: soup.indices,
    vertexCount,
    triangleCount: soup.indices.length / 3,
  };
}
