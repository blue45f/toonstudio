import type { MToonMaterial } from "@pixiv/three-vrm";

const MTOON_VCOLOR_PATCH_CACHE_KEY_SUFFIX = ",vcolor-rgb-v1";
const PATCHED_MTOON_MATERIALS = new WeakSet<MToonMaterial>();

/**
 * Three.js r170+에서 `USE_COLOR` 활성화 시 `vColor`가 `vec4`로 선언되지만,
 * `@pixiv/three-vrm-materials-mtoon@3.5.5` 프래그먼트 셰이더가 `vec3 *= vColor;`를 써서
 * WebGLProgram 컴파일 오류가 나는 문제를 패치한다(`.rgb` swizzle은 `vec3`/`vec4` 모두 유효).
 */
export function patchStudioVrmMToonVertexColorShader<T extends MToonMaterial>(material: T): T {
  if (typeof material.fragmentShader === "string") {
    material.fragmentShader = material.fragmentShader
      .replace(/\bdiffuseColor\.rgb\s*\*=\s*vColor\s*;/gu, "diffuseColor.rgb *= vColor.rgb;")
      .replace(/\bmaterial\.shadeColor\.rgb\s*\*=\s*vColor\s*;/gu, "material.shadeColor.rgb *= vColor.rgb;");
  }
  if (!PATCHED_MTOON_MATERIALS.has(material)) {
    PATCHED_MTOON_MATERIALS.add(material);
    const originalCacheKey = typeof material.customProgramCacheKey === "function"
      ? material.customProgramCacheKey.bind(material)
      : null;
    material.customProgramCacheKey = () => {
      const base = originalCacheKey ? originalCacheKey() : "";
      return base.includes(MTOON_VCOLOR_PATCH_CACHE_KEY_SUFFIX)
        ? base
        : `${base}${MTOON_VCOLOR_PATCH_CACHE_KEY_SUFFIX}`;
    };
  }
  return material;
}
