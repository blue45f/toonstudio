import * as THREE from "three";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { readStudioBg3dImageCharacterMetadata, STUDIO_BG3D_IMAGE_CHARACTER_KEY, type StudioBg3dImageCharacterMetadata } from "./studio-bg3d-image-character-format";

/** 표시 이름이나 extras만 믿지 않고 생성 포맷의 실제 단일 quad까지 대조한다. */
export function readStudioBg3dImageCharacterSource(root: THREE.Object3D | undefined): {
  readonly metadata: StudioBg3dImageCharacterMetadata; readonly mesh: THREE.Mesh;
} | null {
  if (!root) return null;
  const metadata = readStudioBg3dImageCharacterMetadata(root.userData[STUDIO_BG3D_IMAGE_CHARACTER_KEY]);
  if (!metadata) return null;
  const meshes: THREE.Mesh[] = [];
  let invalid = false;
  root.traverse((object) => {
    if (object instanceof THREE.SkinnedMesh || object instanceof THREE.InstancedMesh || object instanceof THREE.Line || object instanceof THREE.Points || object instanceof THREE.Sprite) invalid = true;
    if (object instanceof THREE.Mesh) meshes.push(object);
  });
  const mesh = meshes[0];
  if (invalid || meshes.length !== 1 || !mesh || !(mesh.geometry instanceof THREE.BufferGeometry)) return null;
  const position = mesh.geometry.getAttribute("position"), indices = mesh.geometry.index;
  if (!position || position.itemSize !== 3 || position.count !== 4 || !indices || indices.count !== 6) return null;
  const h = metadata.heightMetres, w = h * metadata.crop.width / metadata.crop.height;
  const expected = [-w / 2, 0, 0, w / 2, 0, 0, w / 2, h, 0, -w / 2, h, 0];
  for (let i = 0; i < 4; i += 1) {
    const actual = [position.getX(i), position.getY(i), position.getZ(i)];
    if (actual.some((value, axis) => !Number.isFinite(value) || Math.abs(value - expected[i * 3 + axis]) > 1e-6 * Math.max(1, w, h))) return null;
  }
  if ([0, 1, 2, 0, 2, 3].some((value, index) => indices.getX(index) !== value)) return null;
  return { metadata, mesh };
}

/** 정규화 root의 위치·배율을 포함한 발 기준점. 표시 중인 부모의 billboard 행렬은 읽지 않는다. */
export function studioBg3dImageCharacterFoot(root: THREE.Object3D): THREE.Vector3 {
  const image = readStudioBg3dImageCharacterSource(root);
  if (!image) return new THREE.Vector3();
  const transform = new THREE.Matrix4();
  for (let object: THREE.Object3D | null = image.mesh; object && object !== root.parent; object = object.parent) {
    transform.premultiply(object.matrixAutoUpdate ? new THREE.Matrix4().compose(object.position, object.quaternion, object.scale) : object.matrix);
  }
  return new THREE.Vector3().applyMatrix4(transform);
}

export function applyStudioBg3dImageCharacterDefaults(instance: BgCustomModelInstance, root: THREE.Object3D | undefined): BgCustomModelInstance {
  const image = readStudioBg3dImageCharacterSource(root);
  return image && image.metadata.facing !== "fixed" ? { ...instance, billboard: image.metadata.facing } : instance;
}
