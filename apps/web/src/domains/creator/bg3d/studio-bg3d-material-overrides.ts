/** 원본은 읽기만 하고 인스턴스가 소유한 재질에 조정값을 적용한다. */
import * as THREE from "three";
import { applyStudioBg3dCc0PbrMapsToStandardMaterial } from "./studio-bg3d-cc0-pbr-texture-loader";
import { synchronizeStudioMToonMaterialOverride } from "../mesh-materials/studio-mtoon-instance-materials";
import type { StudioBg3dMaterialOverride } from "./studio-bg3d-scene-document-types";

export function applyStudioBg3dMaterialOverride(
  source: THREE.Material,
  editable: THREE.Material,
  override: StudioBg3dMaterialOverride | undefined,
): void {
  editable.copy(source);
  if (override) {
    if ("color" in source && source.color instanceof THREE.Color && "color" in editable
      && editable.color instanceof THREE.Color && override.colorMode !== "original") {
      const original = source.color.clone(), selected = new THREE.Color(override.color);
      const target = override.colorMode === "multiply" ? original.clone().multiply(selected) : selected;
      editable.color.copy(original).lerp(target, override.colorStrength);
    }
    editable.opacity = Math.max(0, Math.min(1, source.opacity * override.opacityMultiplier));
    editable.transparent = source.transparent || editable.opacity < 1;
    if ("roughness" in editable && typeof editable.roughness === "number" && override.roughness !== null) editable.roughness = override.roughness;
    if ("metalness" in editable && typeof editable.metalness === "number" && override.metalness !== null) editable.metalness = override.metalness;
    if ("emissive" in editable && editable.emissive instanceof THREE.Color && "emissiveIntensity" in editable
      && typeof editable.emissiveIntensity === "number" && override.emissiveIntensity !== null) {
      editable.emissive.set(override.emissiveColor);
      editable.emissiveIntensity = override.emissiveIntensity;
    }
    if ("wireframe" in editable && typeof editable.wireframe === "boolean") editable.wireframe = override.wireframe;
    if (override.doubleSided) editable.side = THREE.DoubleSide;
    applyStudioBg3dCc0PbrMapsToStandardMaterial(editable, override);
  }
  synchronizeStudioMToonMaterialOverride(editable);
  editable.needsUpdate = true;
}
