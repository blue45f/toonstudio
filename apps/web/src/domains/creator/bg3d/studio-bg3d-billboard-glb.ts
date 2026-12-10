import * as THREE from "three";
import { studioBg3dBillboardWorldMatrix } from "./studio-bg3d-billboard";
import { StudioBg3dSceneGlbGraphError } from "./studio-bg3d-scene-glb-errors";
import { readStudioBg3dImageCharacterSource, studioBg3dImageCharacterFoot } from "./studio-bg3d-image-character-source";
import { STUDIO_BG3D_IMAGE_CHARACTER_KEY } from "./studio-bg3d-image-character-format";
import type { StudioBg3dCameraSettings, StudioBg3dSceneNode } from "./studio-bg3d-scene-document-types";

/** GLB에는 카메라 추적 동작 대신 저장 순간의 표시 방향을 굽는다. 자식 오브젝트의 정본 계층은 유지한다. */
export function bakeStudioBg3dBillboardGlb(group: THREE.Group, clone: THREE.Object3D, source: THREE.Object3D | null, node: StudioBg3dSceneNode, view: StudioBg3dCameraSettings): void {
  if (!node.billboard) return;
  const camera = view.projection === "orthographic" ? new THREE.OrthographicCamera() : new THREE.PerspectiveCamera();
  camera.position.fromArray(view.position); camera.up.fromArray(view.up ?? [0, 1, 0]); camera.lookAt(...view.target); camera.updateMatrixWorld(true);
  group.updateWorldMatrix(true, false);
  const world = studioBg3dBillboardWorldMatrix(group.matrixWorld, source ? studioBg3dImageCharacterFoot(source) : new THREE.Vector3(), camera, node.billboard);
  const local = group.matrixWorld.clone().invert().multiply(world);
  const presentation = new THREE.Group(); presentation.name = "camera-facing-snapshot";
  local.decompose(presentation.position, presentation.quaternion, presentation.scale); presentation.updateMatrix();
  if (local.elements.some((value, index) => Math.abs(value - presentation.matrix.elements[index]) > 1e-6 * Math.max(1, Math.abs(value))))
    throw new StudioBg3dSceneGlbGraphError("unsupported-feature", [node.id], "billboard-nonuniform-parent-shear");
  group.remove(clone); presentation.add(clone); group.add(presentation); group.updateWorldMatrix(false, true);
}

/** 단일 이미지 판 GLB는 재가져오기 때도 평면·미터 치수 계약을 확인할 수 있게 표준 extras로 남긴다. */
export function preserveStudioBg3dImageGlbMetadata(scene: THREE.Scene, sources: readonly THREE.Object3D[]): void {
  if (sources.length !== 1) return;
  const image = readStudioBg3dImageCharacterSource(sources[0]);
  if (!image) return;
  let meshes = 0; scene.traverse((object) => { if (object instanceof THREE.Mesh) meshes += 1; });
  if (meshes === 1) scene.userData[STUDIO_BG3D_IMAGE_CHARACTER_KEY] = { ...image.metadata, facing: "fixed" };
}
