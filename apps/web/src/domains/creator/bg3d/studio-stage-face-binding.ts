import type { Object3D, SkinnedMesh } from "three";
import type { StudioBg3dMorphLayer } from "./studio-bg3d-scene-document";

// 원고가 메시와 타깃의 순번을 저장한다. 모든 배역과 해상도에서 순서를 유지한다.
export const STAGE_FACE_CHANNELS = ["facs:mouthSmile", "facs:mouthFrown", "facs:browInnerUp", "facs:browDown"] as const;
const KEYS = STAGE_FACE_CHANNELS.map((_, index) => "mesh-0:target-" + index);
export const STAGE_FACE_BROW_KEYS: ReadonlySet<string> = new Set(KEYS.slice(2));
const faces = new WeakMap<Object3D, SkinnedMesh>();

/** 얼굴 전용 변위만 있는 경우에 한해 접지와 앉은 높이를 기존 발·의자로 잴 수 있다. */
export function isStageFaceLayer(root: Object3D | undefined, morph: StudioBg3dMorphLayer | undefined): boolean {
  if (!root || !morph?.targets.length) return false;
  const mesh = faces.get(root);
  const attributes = mesh?.geometry.morphAttributes.position;
  if (!mesh || !attributes || root.getObjectById(mesh.id) !== mesh) return false;
  return morph.targets.every(target => {
    const index = KEYS.indexOf(target.targetKey);
    const name = STAGE_FACE_CHANNELS[index];
    return !!name && attributes[index]?.name === name && mesh.morphTargetDictionary?.[name] === index;
  });
}

/** 해시와 정점 수를 검사하고 변위를 부착한 원본만 등록한다. 복제한 장면에는 속성을 쓰지 않는다. */
export function bindStageFaceMesh(root: Object3D, mesh: SkinnedMesh) {
  faces.set(root, mesh);
}
