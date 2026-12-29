/** 공통 기하 패스로 보존할 수 없는 사용자 셰이더·확률적 피복만 보조 출력에서 차단한다. */
import * as THREE from "three";
import type { StudioBg3dCaptureRequest } from "./studio-bg3d-capture-adapter";
import { hideStudioBg3dCaptureExcludedObjects } from "./studio-bg3d-capture-exclusion";
import { StudioBg3dMaterialCaptureError } from "./studio-bg3d-material-errors";
import { isStudioBg3dAlphaGeometryMaterial, studioBg3dGeometryAlphaCutoff } from "./studio-bg3d-alpha-geometry";

const edited = new WeakSet<THREE.Material>();
export function markStudioBg3dEditedSurfaceMaterial(material: THREE.Material): void { edited.add(material); }
export function isStudioBg3dEditedSurfaceMaterial(material: THREE.Material): boolean { return edited.has(material); }
export function assertStudioBg3dMaterialCapture(scene: THREE.Scene, request: StudioBg3dCaptureRequest): void {
  if (!request.includeDepth && !request.includeNormals && !request.includeSixPass) return;
  const restore = hideStudioBg3dCaptureExcludedObjects(scene);
  try { scene.traverseVisible((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const materials: readonly THREE.Material[] = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      if (!isStudioBg3dEditedSurfaceMaterial(material) || !material.visible) continue;
      if (!isStudioBg3dAlphaGeometryMaterial(material) || material.alphaHash
        || (material.transparent && material.blending !== THREE.NormalBlending)
        || (material instanceof THREE.MeshPhysicalMaterial && material.transmission > 0)) {
        throw new StudioBg3dMaterialCaptureError();
      }
      try { studioBg3dGeometryAlphaCutoff(material); } catch { throw new StudioBg3dMaterialCaptureError(); }
    }
  }); } finally { restore(); }
}
