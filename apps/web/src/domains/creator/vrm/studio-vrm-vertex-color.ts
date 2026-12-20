import type { MToonMaterial } from "@pixiv/three-vrm";

import { hasStudioMToonRuntimeRegistration } from "../mesh-materials/studio-mtoon-runtime-identity";
import { STUDIO_MTOON_VERTEX_COLOR_KEY, studioMToonVertexColorFragment } from "../mesh-materials/studio-mtoon-vertex-color";

const PATCHED_MTOON_MATERIALS = new WeakSet<MToonMaterial>();

/** 등록된 장면 재질은 생성자가 처리한다. 외부 SDK가 직접 만든 재질에만 보정을 덧붙인다. */
export function patchStudioVrmMToonVertexColorShader<T extends MToonMaterial>(material: T): T {
  if (hasStudioMToonRuntimeRegistration(material)) return material;
  if (typeof material.fragmentShader === "string") {
    material.fragmentShader = studioMToonVertexColorFragment(material.fragmentShader);
  }
  if (!PATCHED_MTOON_MATERIALS.has(material)) {
    PATCHED_MTOON_MATERIALS.add(material);
    const originalCacheKey = typeof material.customProgramCacheKey === "function"
      ? material.customProgramCacheKey.bind(material)
      : null;
    material.customProgramCacheKey = () => {
      const base = originalCacheKey ? originalCacheKey() : "";
      return base.includes(STUDIO_MTOON_VERTEX_COLOR_KEY)
        ? base
        : `${base}${STUDIO_MTOON_VERTEX_COLOR_KEY}`;
    };
  }
  return material;
}
