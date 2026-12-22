/**
 * OpenSKP 프리미티브를 재질별로 합친다.
 *
 * 근거(openskp 1.3.0 README·소스): buildScene() 은 배치된 인스턴스마다 월드 좌표로 구운 프리미티브를
 * 따로 만든다("definition geometry x number of placed instances"). 컴포넌트를 수백 번 배치한 모델은
 * 프리미티브(= 드로 콜)가 수천 개가 되어 가져오기 예산(모바일 256·데스크톱 1,024 드로 콜,
 * 메시/프리미티브 안전 기준)에서 거부된다. 굽는 시점에 이미 월드 좌표이므로 같은 재질끼리 이어 붙여도
 * 모양·색·UV 는 달라지지 않고 드로 콜만 재질 수까지 줄어든다.
 *
 * 입력은 openskp 의 GlbPrimitive 와 구조가 같은 최소 계약이다. 배열 길이가 서로 어긋나거나 인덱스가
 * 정점 수를 넘으면 손상된 변환 결과이므로 skp-parse-failed 로 실패한다.
 */

import {
  tryWasmMergeSkpIndexedPrimitives,
} from "../wasm64/scene3d-accelerator/scene3d-wasm64-extended-ops";
import {
  getReadyScene3dWasmKernel,
  preloadScene3dWasmKernel,
  type Scene3dWasmKernel,
} from "../wasm64/scene3d-accelerator/scene3d-wasm64-loader";
import { StudioBg3dSkpParseError } from "./studio-bg3d-skp-contract";

export interface StudioBg3dSkpPrimitive<Positions extends Float32Array | Float64Array = Float32Array> {
  /** [x, y, z, ...] 미터·Y-up */
  readonly positions: Positions;
  readonly normals: Float32Array;
  /** [u, v, ...] */
  readonly uvs: Float32Array;
  /** 삼각형 정점 인덱스(3개씩) */
  readonly indices: Uint32Array;
  readonly materialIndex: number;
  readonly geomName: string;
  /** SketchUp 태그(레이어) 이름 — 지정되면 서로 다른 태그의 메시를 병합하지 않아 실시간 태그 토글을 보존한다. */
  readonly skpTag?: string;
}

const MAX_MERGED_VERTICES = 0xffff_ffff;

function invalidGeometry(message: string): StudioBg3dSkpParseError {
  return new StudioBg3dSkpParseError(message, { reason: "invalid-geometry" });
}

/** 프리미티브의 배열 길이와 인덱스 범위를 검증하고 정점 수를 돌려준다. */
export function validateStudioBg3dSkpPrimitive(primitive: StudioBg3dSkpPrimitive<Float32Array | Float64Array>): number {
  const { positions, normals, uvs, indices, materialIndex } = primitive;
  if (!Number.isSafeInteger(materialIndex) || materialIndex < 0) {
    throw invalidGeometry("변환 결과의 재질 번호가 올바르지 않아요.");
  }
  if (positions.length % 3 !== 0 || normals.length !== positions.length) {
    throw invalidGeometry("변환 결과의 정점·법선 배열 길이가 서로 맞지 않아요.");
  }
  const vertexCount = positions.length / 3;
  if (uvs.length !== vertexCount * 2) {
    throw invalidGeometry("변환 결과의 UV 배열 길이가 정점 수와 맞지 않아요.");
  }
  if (indices.length % 3 !== 0) {
    throw invalidGeometry("변환 결과의 인덱스 수가 3의 배수가 아니에요.");
  }
  for (let index = 0; index < indices.length; index += 1) {
    if (indices[index] >= vertexCount) {
      throw invalidGeometry("변환 결과의 인덱스가 정점 범위를 벗어났어요.");
    }
  }
  return vertexCount;
}

interface MaterialBucket {
  readonly materialIndex: number;
  readonly skpTag?: string;
  readonly members: StudioBg3dSkpPrimitive[];
  vertexCount: number;
  indexCount: number;
}

function mergedGeomName(bucket: MaterialBucket): string {
  const tagSlug = bucket.skpTag
    ? bucket.skpTag.trim().replace(/[^a-zA-Z0-9가-힣_-]+/gu, "_").slice(0, 32)
    : "";
  return tagSlug
    ? `merged_tag_${tagSlug}_mat_${bucket.materialIndex}`
    : `merged_material_${bucket.materialIndex}`;
}

function concatenateBucket(
  bucket: MaterialBucket,
  kernel: Scene3dWasmKernel | null,
): StudioBg3dSkpPrimitive {
  const geomName = mergedGeomName(bucket);
  if (kernel) {
    const wasmMerged = tryWasmMergeSkpIndexedPrimitives(bucket.members, kernel);
    if (
      wasmMerged
      && wasmMerged.vertexCount === bucket.vertexCount
      && wasmMerged.indexCount === bucket.indexCount
    ) {
      return {
        positions: wasmMerged.positions,
        normals: wasmMerged.normals,
        uvs: wasmMerged.uvs,
        indices: wasmMerged.indices,
        materialIndex: bucket.materialIndex,
        geomName,
        ...(bucket.skpTag ? { skpTag: bucket.skpTag } : {}),
      };
    }
  }

  const positions = new Float32Array(bucket.vertexCount * 3);
  const normals = new Float32Array(bucket.vertexCount * 3);
  const uvs = new Float32Array(bucket.vertexCount * 2);
  const indices = new Uint32Array(bucket.indexCount);
  let vertexOffset = 0;
  let indexOffset = 0;
  for (const member of bucket.members) {
    positions.set(member.positions, vertexOffset * 3);
    normals.set(member.normals, vertexOffset * 3);
    uvs.set(member.uvs, vertexOffset * 2);
    for (let index = 0; index < member.indices.length; index += 1) {
      indices[indexOffset + index] = member.indices[index] + vertexOffset;
    }
    vertexOffset += member.positions.length / 3;
    indexOffset += member.indices.length;
  }
  return {
    positions,
    normals,
    uvs,
    indices,
    materialIndex: bucket.materialIndex,
    geomName,
    ...(bucket.skpTag ? { skpTag: bucket.skpTag } : {}),
  };
}

export interface StudioBg3dSkpMergeOptions {
  /**
   * `true`일 때 예열된 WASM64 `tryWasmMergeSkpIndexedPrimitives` 경로를 우선 사용한다.
   * 기본값(`false`)은 V8 네이티브 1회 복사(`TypedArray.set()`)로 JS↔WASM 왕복 복사 오버헤드를 피한다.
   */
  readonly preferWasm?: boolean;
}

/**
 * 같은 `(materialIndex, skpTag)` 조합의 프리미티브를 하나로 합친다.
 * 서로 다른 SketchUp 태그는 별도 드로 콜 버킷으로 유지해 실시간 태그 가시성 토글을 보존한다.
 */
export function mergeStudioBg3dSkpPrimitivesByMaterial(
  primitives: readonly StudioBg3dSkpPrimitive[],
  options?: StudioBg3dSkpMergeOptions,
): readonly StudioBg3dSkpPrimitive[] {
  const buckets = new Map<string, MaterialBucket>();
  for (const primitive of primitives) {
    const vertexCount = validateStudioBg3dSkpPrimitive(primitive);
    if (vertexCount === 0 || primitive.indices.length === 0) continue;
    const tagKey = primitive.skpTag?.trim() || "";
    const bucketKey = `${primitive.materialIndex}::${tagKey}`;
    let bucket = buckets.get(bucketKey);
    if (!bucket) {
      bucket = {
        materialIndex: primitive.materialIndex,
        ...(tagKey ? { skpTag: tagKey } : {}),
        members: [],
        vertexCount: 0,
        indexCount: 0,
      };
      buckets.set(bucketKey, bucket);
    }
    if (bucket.vertexCount + vertexCount > MAX_MERGED_VERTICES) {
      throw invalidGeometry("합친 정점 수가 32비트 인덱스 범위를 넘어요.");
    }
    bucket.members.push(primitive);
    bucket.vertexCount += vertexCount;
    bucket.indexCount += primitive.indices.length;
  }
  const bucketList = [...buckets.values()];
  const useWasm = Boolean(options?.preferWasm) && bucketList.some((bucket) => bucket.members.length > 1);
  const kernel = useWasm ? getReadyScene3dWasmKernel() : null;
  if (useWasm && !kernel) void preloadScene3dWasmKernel();
  return bucketList.map((bucket) =>
    bucket.members.length === 1 ? bucket.members[0]! : concatenateBucket(bucket, kernel));
}

/** SketchUp 숨김 태그 목록과 대소문자 무시 일치하는 프리미티브를 실시간으로 가린다. */
export function filterStudioBg3dSkpPrimitivesByTags(
  primitives: readonly StudioBg3dSkpPrimitive[],
  hiddenTags: ReadonlySet<string> | readonly string[],
): readonly StudioBg3dSkpPrimitive[] {
  const hiddenSet = new Set(
    Array.from(hiddenTags, (tag) => tag.trim().toLowerCase()).filter(Boolean),
  );
  if (hiddenSet.size === 0) return primitives;
  return primitives.filter((primitive) => {
    const tag = primitive.skpTag?.trim().toLowerCase();
    return !tag || !hiddenSet.has(tag);
  });
}
