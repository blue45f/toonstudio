import { OrthographicCamera, Raycaster, Vector2, type Camera, type Intersection, type Object3D, type Scene } from "three";

import { STUDIO_BG3D_INFERENCE_RAYCAST_IGNORE_KEY } from "./studio-bg3d-inference-pointer";

const scratchRaycaster = new Raycaster();
const scratchPointer = new Vector2();

function isVisibleWithinScene(object: Object3D, scene: Object3D): boolean {
  let current: Object3D | null = object;
  while (current) {
    if (!current.visible) return false;
    if (current.userData?.[STUDIO_BG3D_INFERENCE_RAYCAST_IGNORE_KEY] === true) return false;
    if (current === scene) return true;
    current = current.parent;
  }
  return false;
}

/** 공유 씬 레이캐스트 교차점에서 가장 가까운 BG3D 엔티티 id(도형·모델·인스턴스 배치)를 찾는다. */
export function resolveStudioBg3dPickedEntityId(intersection: Intersection, scene: Scene): string | null {
  if (!isVisibleWithinScene(intersection.object, scene)) return null;
  let current: Object3D | null = intersection.object;
  while (current && current !== scene) {
    const resolveInstanceId = current.userData?.studioBg3dResolveInstanceId;
    if (typeof resolveInstanceId === "function" && typeof intersection.instanceId === "number") {
      const resolved = resolveInstanceId(intersection.instanceId);
      if (typeof resolved === "string" && resolved.length > 0) return resolved;
    }
    const entityId = current.userData?.studioBg3dEntityId;
    if (typeof entityId === "string" && entityId.length > 0) return entityId;
    current = current.parent;
  }
  return null;
}

/** 분리된 포털 카메라의 월드 행렬을 먼저 동기화한 뒤 공유 주 씬에서 첫 visible 엔티티를 고른다. */
export function pickStudioBg3dEntityInSharedScene(
  scene: Scene,
  camera: Camera,
  ndcX: number,
  ndcY: number,
): string | null {
  if (camera.parent !== null && camera.parent !== scene) {
    camera.updateWorldMatrix(true, false);
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
  }
  scratchPointer.set(ndcX, ndcY);
  scratchRaycaster.setFromCamera(scratchPointer, camera);
  scratchRaycaster.near = 0;
  scratchRaycaster.far = Infinity;
  if (camera instanceof OrthographicCamera) {
    // Three places an orthographic ray origin on the camera plane, not the near plane.
    // Quad cameras use a negative near clip, so move to the visible volume's front.
    scratchRaycaster.ray.origin.addScaledVector(scratchRaycaster.ray.direction, camera.near);
    scratchRaycaster.far = Math.max(0, camera.far - camera.near);
  }
  const hits = scratchRaycaster.intersectObjects(scene.children, true);
  for (const hit of hits) {
    const id = resolveStudioBg3dPickedEntityId(hit, scene);
    if (id !== null) return id;
  }
  return null;
}

export function isStudioBg3dOrthoQuadViewTarget(
  target: EventTarget | null,
  tracks: readonly (HTMLElement | null)[],
): boolean {
  if (typeof Node !== "function" || !(target instanceof Node)) return false;
  return tracks.some((track) => track?.contains(target) ?? false);
}
