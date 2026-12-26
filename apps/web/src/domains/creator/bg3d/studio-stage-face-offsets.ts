import { Bone, BufferAttribute, Matrix3, Matrix4, Mesh, SkinnedMesh, Vector3, type Object3D } from "three";
import { stageFaceMeasurements } from "./studio-stage-face-measurements";
import { bindStageFaceMesh, STAGE_FACE_CHANNELS } from "./studio-stage-face-binding";

type Fit = NonNullable<ReturnType<typeof stageFaceMeasurements>>["fit"];

function smooth(start: number, end: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - start) / (end - start)));
  return t * t * (3 - 2 * t);
}

/** 입술 중앙은 조금 내리고 양쪽 볼에 가까워질수록 들어 올린다. 코와 턱에는 닿지 않는다. */
function smile(at: Vector3, fit: Fit, blend: number, out: Vector3) {
  const [cx, cy, r, front, gain] = fit.lip;
  const u = (at.x - cx) / r, v = (at.y - cy) / r;
  const a = Math.abs(u);
  if (a >= 2.2 || Math.abs(v) >= 1.14 || at.z <= front - 1.55 * r) return false;
  const amount = blend * gain * r * smooth(front - 1.55 * r, front - 0.72 * r, at.z)
    * (1 - smooth(1.45, 2.2, a)) * (1 - smooth(0.68, 1.14, Math.abs(v)));
  const corner = smooth(0.04, 1.43, a) * Math.exp(-(((v - 0.1) / 0.74) ** 2));
  const middle = (1 - smooth(0, 1.25, a)) * Math.exp(-((v / 0.5) ** 2));
  out.set(Math.sign(u) * 0.065 * corner, 0.22 * corner - 0.043 * middle, 0.035 * corner + 0.026 * middle)
    .multiplyScalar(amount);
  return true;
}

/** 입술과 피부의 대비가 낮은 배역만 기존 정점 색에 얇은 입술 음영을 더한다. */
function shadeLipSeam(at: Vector3, fit: Fit, strength: number, rgba: Uint8Array, index: number) {
  const [cx, cy, r, front] = fit.lip;
  const u = (at.x - cx) / r, v = (at.y - cy) / r;
  if (Math.abs(u) >= 1.03 || Math.abs(v) >= 0.5 || at.z <= front - r) return;
  const shade = strength * (1 - smooth(0.66, 1.03, Math.abs(u))) * smooth(-1, -0.48, (at.z - front) / r)
    * Math.exp(-(((v - 0.085 * u * u) / 0.125) ** 2));
  const pixel = index * 4;
  rgba[pixel] = Math.round(rgba[pixel] * (1 - shade * 0.74));
  rgba[pixel + 1] = Math.round(rgba[pixel + 1] * (1 - shade));
  rgba[pixel + 2] = Math.round(rgba[pixel + 2] * (1 - shade * 0.94));
}

function liftBrows(at: Vector3, fit: Fit, blend: number, out: Vector3) {
  const [lx, ly, rx, ry, height, width, cap, left, right] = fit.brow;
  if (at.z < cap - 33 || at.z >= cap) return false;
  const front = smooth(cap - 33, cap - 19, at.z) * (1 - smooth(cap - 3, cap, at.z)) * blend;
  let rise = 0;
  for (let side = 0; side < 2; side += 1) {
    const peak = side ? right : left;
    if (peak === 0) continue;
    const dx = (side ? at.x - rx : lx - at.x) - 2;
    const dy = at.y - (side ? ry : ly);
    const radiusX = dx < 0 ? Math.min(width * 0.61, (rx - lx) * 0.5) : width;
    const radiusY = dy > 0 ? height * 1.55 : height;
    if (Math.abs(dx) >= radiusX || Math.abs(dy) >= radiusY) continue;
    rise += peak * front * (1 - smooth(0.15, 1, Math.abs(dx) / radiusX))
      * (1 - smooth(0.12, 1, Math.abs(dy) / radiusY));
  }
  if (!rise) return false;
  out.set(0, rise, 0);
  return true;
}

/** 원본 배역의 머리뼈와 정점 사이 변환을 사용한다. 현재 장면의 크기, 이동, 포즈는 섞지 않는다. */
function bindFrame(mesh: SkinnedMesh) {
  const { bones, boneInverses } = mesh.skeleton;
  const headIndex = bones.findIndex(bone => bone.name === "mixamorigHead");
  const inverse = boneInverses[headIndex];
  if (!inverse || !inverse.determinant()) return null;
  let armature: Object3D | null = bones[headIndex] ?? null;
  while (armature instanceof Bone) armature = armature.parent;
  if (!armature) return null;
  const h = new Vector3().setFromMatrixPosition(inverse.clone().invert());
  // GLTFLoader의 afterRoot에서는 아직 회전과 배율이 matrix에 동기화되지 않았을 수 있다.
  const base = armature.matrixAutoUpdate
    ? new Matrix4().compose(new Vector3(), armature.quaternion, armature.scale)
    : armature.matrix.clone().setPosition(0, 0, 0);
  const fromMesh = base
    .multiply(new Matrix4().makeTranslation(-h.x, -h.y, -h.z)).multiply(mesh.bindMatrix);
  const linear = new Matrix3().setFromMatrix4(fromMesh);
  if (!linear.determinant() || !fromMesh.elements.every(Number.isFinite)) return null;
  return { headIndex, fromMesh, toMesh: linear.invert().multiplyScalar(0.001) };
}

function singleBody(root: Object3D) {
  const meshes: Mesh[] = [];
  root.traverse(node => { if (node instanceof Mesh) meshes.push(node); });
  return meshes.length === 1 && meshes[0] instanceof SkinnedMesh ? meshes[0] : null;
}

/** GLB 파싱 직후 한 번만 계산한다. 복제본은 정점 버퍼를 공유하고 표정 강도만 따로 가진다. */
export function prepareStageFaceOffsets(root: Object3D, verifiedHash: string): void {
  const source = stageFaceMeasurements(verifiedHash);
  if (!source) return;
  const mesh = singleBody(root);
  if (!mesh?.skeleton || mesh.skeleton.bones.length !== 65 || mesh.morphTargetInfluences?.length
    || Object.keys(mesh.geometry.morphAttributes).length !== 0) return;
  const { position, skinWeight, skinIndex } = mesh.geometry.attributes;
  if (!position || position.itemSize !== 3 || position.count !== source.vertices
    || !skinIndex || !skinWeight || skinIndex.itemSize !== 4 || skinWeight.itemSize !== 4
    || skinIndex.count !== source.vertices || skinWeight.count !== source.vertices) return;
  const { color } = mesh.geometry.attributes;
  const rgba = source.fit.lipShade && color?.count === source.vertices && color.itemSize === 4 && color.normalized
    && !("isInterleavedBufferAttribute" in color) && color.array instanceof Uint8Array ? color.array : null;
  const frame = bindFrame(mesh);
  if (!frame) return;
  const withBrows = source.fit.brow[7] > 0 || source.fit.brow[8] > 0;
  const offsets = STAGE_FACE_CHANNELS.slice(0, withBrows ? 4 : 2).map(name => {
    const attr = new BufferAttribute(new Float32Array(source.vertices * 3), 3);
    attr.name = name;
    return attr;
  });
  const at = new Vector3(), delta = new Vector3();
  let lips = 0, brows = 0;
  const store = (index: number, pair: number) => {
    delta.applyMatrix3(frame.toMesh);
    offsets[pair].setXYZ(index, delta.x, delta.y, delta.z);
    offsets[pair + 1].setXYZ(index, -delta.x, -delta.y, -delta.z);
  };
  for (let i = 0; i < source.vertices; i += 1) {
    let weight = 0;
    for (let j = 0; j < 4; j += 1) {
      if (skinIndex.getComponent(i, j) === frame.headIndex) weight += skinWeight.getComponent(i, j);
    }
    if (weight <= 0.05) continue;
    at.fromBufferAttribute(position, i).applyMatrix4(frame.fromMesh).multiplyScalar(1000);
    const blend = smooth(0.05, 0.22, weight);
    if (smile(at, source.fit, blend, delta)) {
      store(i, 0);
      if (rgba && source.fit.lipShade) shadeLipSeam(at, source.fit, blend * source.fit.lipShade, rgba, i);
      lips += 1;
    }
    if (withBrows && liftBrows(at, source.fit, blend, delta)) { store(i, 2); brows += 1; }
  }
  if (!lips || (withBrows && !brows)) return;
  if (rgba) color.needsUpdate = true;
  mesh.geometry.morphTargetsRelative = true;
  mesh.geometry.morphAttributes.position = offsets;
  mesh.updateMorphTargets();
  if (mesh.morphTargetInfluences?.length === offsets.length) bindStageFaceMesh(root, mesh);
}
