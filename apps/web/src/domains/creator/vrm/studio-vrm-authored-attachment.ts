import type { Material, Object3D } from "three";

const ATTACHMENT_NAME = /^(wardrobe:(outer|top|bottom|shoes)\b|prop:)/u;

/** Never measure the wardrobe itself as the imported character's body. */
export function isStudioAuthoredAttachment(object: Object3D): boolean {
  let node: Object3D | null = object;
  for (let depth = 0; node && depth < 32; depth += 1) {
    if (ATTACHMENT_NAME.test(node.name)) return true;
    node = node.parent;
  }
  return false;
}

export const STUDIO_VRM_CUSTOM_PART_MATERIAL_KEY = "studioVrmCustomPartMaterial";
export const STUDIO_VRM_CUSTOM_PART_OUTLINE_KEY = "studioVrmCustomPartOutline";

type PartRepaint = "hair" | "garment" | "outline";
const pendingRepaints = new WeakMap<Material, PartRepaint>();

/** 같은 재질을 다시 칠했을 때만 다음 톤 동기화에서 원색을 갱신한다. 복제한 배역에는 넘기지 않는다. */
export function markStudioVrmPartRepaint(material: Material, part: PartRepaint): void {
  pendingRepaints.set(material, part);
}

export function takeStudioVrmPartRepaint(material: Material): PartRepaint | undefined {
  const part = pendingRepaints.get(material);
  if (part) pendingRepaints.delete(material);
  return part;
}

/** 의상·소품에는 자체 배색이 있고, 직접 만든 헤어에는 뿌리부터 끝까지 정점마다 색이 들어 있다. */
export function isStudioVrmAttachmentMaterial(material: Material): boolean {
  const marker: unknown = material.userData?.[STUDIO_VRM_CUSTOM_PART_MATERIAL_KEY];
  if (!marker || typeof marker !== "object" || !("role" in marker)) return false;
  const { role } = marker;
  return role === "garment" || role === "prop" || role === "garment-outline" || role === "prop-outline"
    || role === "hair-outline" || (role === "hair" && material.vertexColors);
}

/** 셰이퍼가 추가한 파츠와 원본 VRM·환경을 구분한다. */
export function isStudioVrmCustomPart(object: Object3D): boolean {
  let current: Object3D | null = object;
  while (current) {
    const data = current.userData;
    if (
      data.toonSpectrumAvatarForge === true
      || data[STUDIO_VRM_CUSTOM_PART_OUTLINE_KEY] === true
      || typeof data.characterAuthoringDerivative === "string"
      || data.characterCanonicalPart === true
      || current.name.startsWith("wardrobe:")
      || current.name.startsWith("prop:")
    ) {
      return true;
    }
    current = current.parent;
  }
  return false;
}
