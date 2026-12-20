import * as THREE from "three";
import type { StudioBg3dMaterialDefinition } from "../contracts/studio-bg3d-material-editing";
import type { StudioBg3dMaterialSlot } from "./studio-bg3d-material-slots";

export const STUDIO_BG3D_MATERIAL_UV_CHANNELS = ["map", "alphaMap", "normalMap", "bumpMap", "roughnessMap", "metalnessMap", "aoMap", "emissiveMap",
  "displacementMap", "clearcoatMap", "clearcoatNormalMap", "clearcoatRoughnessMap", "transmissionMap", "thicknessMap",
  "specularMap", "specularColorMap", "specularIntensityMap", "sheenColorMap", "sheenRoughnessMap", "iridescenceMap", "iridescenceThicknessMap"];

// 파싱 중 추가한 명암은 해당 메시의 표면에만 남긴다. 재질을 다른 물체에 칠해도 원본의 정점색 요구 사항은 같다.
const shadedSurfaces = new WeakMap<THREE.Material, "authored" | "generated">();

export function rememberStudioBg3dShadedSurface(material: THREE.Material, colors: "authored" | "generated"): void {
  shadedSurfaces.set(material, colors);
}

function requiresVertexColors(source: THREE.Material) {
  return source.vertexColors && shadedSurfaces.get(source) !== "generated";
}

export function studioBg3dSurfaceVertexColors(slot: StudioBg3dMaterialSlot, source: THREE.Material): boolean {
  return shadedSurfaces.has(slot.material) || requiresVertexColors(source);
}

export function assertStudioBg3dMaterialSurfaceCompatibility(slot: StudioBg3dMaterialSlot, source: THREE.Material,
  definition: StudioBg3dMaterialDefinition): void {
  if (definition.image && !slot.mesh.geometry.hasAttribute("uv")) throw new Error("대상 표면에 이미지용 UV 좌표가 없어 변경하지 않았어요.");
  for (const key of STUDIO_BG3D_MATERIAL_UV_CHANNELS) {
    if (key === "map" && definition.image) continue;
    const texture: unknown = Reflect.get(source, key);
    if (!(texture instanceof THREE.Texture)) continue;
    if (texture.mapping !== THREE.UVMapping || !Number.isSafeInteger(texture.channel) || texture.channel < 0 || texture.channel > 3
      || !slot.mesh.geometry.hasAttribute(texture.channel === 0 ? "uv" : `uv${texture.channel}`)) {
      throw new Error("대상 표면에서 재질의 텍스처 좌표를 보존할 수 없어 변경하지 않았어요.");
    }
  }
  if (requiresVertexColors(source)
    && (!slot.mesh.geometry.hasAttribute("color") || shadedSurfaces.get(slot.material) === "generated")) {
    throw new Error("대상 표면에 재질이 사용하는 정점 색상이 없어 변경하지 않았어요.");
  }
}
