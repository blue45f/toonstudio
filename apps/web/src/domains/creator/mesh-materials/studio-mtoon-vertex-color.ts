export const STUDIO_MTOON_VERTEX_COLOR_KEY = ",vcolor-rgb-v1";

// Three의 vColor는 RGB 또는 RGBA다. 곱하는 두 색 모두 RGB 세 채널만 사용한다.
export function studioMToonVertexColorFragment(shader: string) {
  return shader
    .replace(/\bdiffuseColor\.rgb\s*\*=\s*vColor\s*;/gu, "diffuseColor.rgb *= vColor.rgb;")
    .replace(/\bmaterial\.shadeColor\.rgb\s*\*=\s*vColor\s*;/gu, "material.shadeColor.rgb *= vColor.rgb;");
}
