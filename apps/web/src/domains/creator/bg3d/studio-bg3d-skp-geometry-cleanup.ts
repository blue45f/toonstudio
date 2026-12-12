import {
  removeStudioBg3dSkpDuplicateTriangles,
  STUDIO_BG3D_SKP_DUPLICATE_TRIANGLE_LIMIT,
} from "./studio-bg3d-skp-duplicate-triangles";
import type { StudioBg3dSkpPrimitive } from "./studio-bg3d-skp-mesh-merge";
import { isStudioBg3dSkpDataRecord } from "./studio-bg3d-skp-node-source";

function canRemoveCopies(materials: unknown, materialIndex: number, source: unknown): boolean {
  if (!isStudioBg3dSkpDataRecord(source) || (source.unpaintedBack !== undefined && source.unpaintedBack !== false)) return false;
  // 뒷면의 삼각형 순번은 별도 메타데이터다. 순번을 바꾸면 앞뒤 재질이 섞일 수 있다.
  const backs = source.backTriangles;
  if (backs !== undefined && (!(backs instanceof Uint32Array) || backs.length > 0)) return false;
  const material: unknown = Array.isArray(materials) ? materials[materialIndex] : undefined;
  if (!isStudioBg3dSkpDataRecord(material) || material.extensions !== undefined
    || (material.alphaMode !== undefined && material.alphaMode !== "OPAQUE")) return false;
  const pbr = material.pbrMetallicRoughness;
  if (!isStudioBg3dSkpDataRecord(pbr) || pbr.baseColorTexture !== undefined) return false;
  const rgba = pbr.baseColorFactor;
  return Array.isArray(rgba) && rgba.length === 4 && rgba[3] === 1;
}

/** 원본 정의별 인덱스 수를 먼저 합산한다. 인스턴스 개수나 병합 순서에 따라 일부만 처리하지 않는다. */
export function createStudioBg3dSkpGeometryCleanup(materials: unknown, indexCount: number) {
  let removed = 0;
  const overBudget = indexCount > 3 * STUDIO_BG3D_SKP_DUPLICATE_TRIANGLE_LIMIT;
  let skipped = overBudget;
  return {
    get removed() { return removed; },
    get skipped() { return skipped; },
    clean(primitive: StudioBg3dSkpPrimitive, source: unknown): StudioBg3dSkpPrimitive {
      if (overBudget || primitive.indices.length < 6 || !canRemoveCopies(materials, primitive.materialIndex, source)) return primitive;
      const result = removeStudioBg3dSkpDuplicateTriangles(primitive);
      skipped ||= result.skipped;
      removed += result.removedTriangles;
      return result.primitive;
    },
  };
}
