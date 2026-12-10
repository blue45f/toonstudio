/** 원본 메시 경로와 재질 슬롯의 영속 연결. 이름과 Three UUID는 식별자로 사용하지 않는다. */
export interface StudioBg3dMaterialSlotBinding {
  readonly surfaceId: string;
  readonly materialId: string;
}

export const STUDIO_BG3D_MATERIAL_SLOT_LIMIT = 2_048;
const SURFACE_ID = /^mesh:(?:root|\d+(?:\.\d+)*):slot:\d+$/u;
const MATERIAL_ID = /^(?:(?:source:[a-f0-9]{64}|instance:[a-f0-9]{64}:[A-Za-z0-9][A-Za-z0-9._~-]{0,79}):(?:gltf|material):\d+|local:[1-9]\d*)$/u;

export function isStudioBg3dMaterialId(value: unknown): value is string {
  return typeof value === "string" && value.length <= 192 && MATERIAL_ID.test(value);
}

export function isStudioBg3dMaterialSurfaceId(value: unknown): value is string {
  return typeof value === "string" && value.length <= 256 && SURFACE_ID.test(value);
}

export function normalizeStudioBg3dMaterialSlots(value: unknown): readonly StudioBg3dMaterialSlotBinding[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length === 0 || value.length > STUDIO_BG3D_MATERIAL_SLOT_LIMIT) {
    throw new TypeError("재질 표면 연결 목록이 올바르지 않아요.");
  }
  const seen = new Set<string>();
  return value.map((entry: unknown) => {
    if (!entry || typeof entry !== "object" || !("surfaceId" in entry) || !("materialId" in entry)
      || Object.keys(entry).length !== 2 || !isStudioBg3dMaterialSurfaceId(entry.surfaceId) || !isStudioBg3dMaterialId(entry.materialId)
      || seen.has(entry.surfaceId)) throw new TypeError("중복되거나 잘못된 재질 표면 연결이에요.");
    seen.add(entry.surfaceId);
    return { surfaceId: entry.surfaceId, materialId: entry.materialId };
  });
}
