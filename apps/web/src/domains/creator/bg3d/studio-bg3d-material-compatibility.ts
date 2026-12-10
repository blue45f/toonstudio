import * as THREE from "three";
import type { StudioBg3dMaterialDefinition } from "../contracts/studio-bg3d-material-editing";
import type { StudioBg3dMaterialSlot } from "./studio-bg3d-material-slots";

export const STUDIO_BG3D_MATERIAL_UV_CHANNELS = ["map", "alphaMap", "normalMap", "bumpMap", "roughnessMap", "metalnessMap", "aoMap", "emissiveMap",
  "displacementMap", "clearcoatMap", "clearcoatNormalMap", "clearcoatRoughnessMap", "transmissionMap", "thicknessMap",
  "specularMap", "specularColorMap", "specularIntensityMap", "sheenColorMap", "sheenRoughnessMap", "iridescenceMap", "iridescenceThicknessMap"];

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
  if ("vertexColors" in source && source.vertexColors === true && !slot.mesh.geometry.hasAttribute("color")) {
    throw new Error("대상 표면에 재질이 사용하는 정점 색상이 없어 변경하지 않았어요.");
  }
}
