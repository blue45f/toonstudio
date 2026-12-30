import type { Object3D, SkinnedMesh } from "three";
import type { StudioBg3dMorphLayer } from "./studio-bg3d-scene-document";

// 원고가 메시와 타깃의 순번을 저장한다. 모든 배역과 해상도에서 순서를 유지한다.
export const STAGE_FACE_CHANNELS = ["facs:mouthSmile", "facs:mouthFrown", "facs:browInnerUp", "facs:browDown"] as const;
// 기본 인물의 표정은 머리 16개, 양쪽 눈썹과 속눈썹 각 7개, 입 8개의 변위를 함께 쓴다.
export const STAGE_HERO_FACE_TARGET_COUNT = 16 + 3 * 7 + 8;
const KEYS = STAGE_FACE_CHANNELS.map((_, index) => "mesh-0:target-" + index);
export const STAGE_FACE_BROW_KEYS: ReadonlySet<string> = new Set(KEYS.slice(2));
const faces = new WeakMap<Object3D, { mesh: SkinnedMesh; geometry: SkinnedMesh["geometry"] }>();

function faceChannel(mesh: SkinnedMesh, index: number) {
  const name = STAGE_FACE_CHANNELS[index];
  return !!name && mesh.geometry.morphAttributes.position?.[index]?.name === name && mesh.morphTargetDictionary?.[name] === index;
}

/** 얼굴 전용 변위만 있는 경우에 한해 접지와 앉은 높이를 기존 발·의자로 잴 수 있다. */
export function isStageFaceLayer(root: Object3D | undefined, morph: StudioBg3dMorphLayer | undefined): boolean {
  if (!root || !morph?.targets.length) return false;
  const binding = faces.get(root);
  if (!binding || binding.mesh.geometry !== binding.geometry || root.getObjectById(binding.mesh.id) !== binding.mesh) return false;
  return morph.targets.every(target => faceChannel(binding.mesh, KEYS.indexOf(target.targetKey)));
}

/** 해시와 정점 수를 검사하고 변위를 부착한 원본만 등록한다. 복제한 장면에는 속성을 쓰지 않는다. */
export function bindStageFaceMesh(root: Object3D, mesh: SkinnedMesh) {
  faces.set(root, { mesh, geometry: mesh.geometry });
}

/** 체형 보정은 검증된 얼굴 정점을 그대로 쓴다. 등록 전 복제해 표정 채널이 빠진 골격은 다시 만든다. */
export function inheritStageFaceMesh(source: Object3D, root: Object3D, mesh: SkinnedMesh): boolean {
  const original = faces.get(source);
  const cached = faces.get(root);
  if (!original) return !cached;
  if (source === root || original.mesh === mesh || original.geometry !== mesh.geometry
    || original.mesh.geometry !== original.geometry) return false;
  if (cached) return cached.mesh === mesh && cached.geometry === original.geometry;
  if (source.getObjectById(original.mesh.id) !== original.mesh || root.getObjectById(mesh.id) !== mesh) return false;
  const channels = original.geometry.morphAttributes.position;
  if (!channels?.length || mesh.morphTargetInfluences?.length !== channels.length
    || !channels.every((_, index) => faceChannel(original.mesh, index) && faceChannel(mesh, index))) return false;
  bindStageFaceMesh(root, mesh);
  return true;
}
