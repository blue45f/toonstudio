import { SkinnedMesh, Vector3, type Object3D } from "three";

import { readStagePortraitRig } from "./studio-bg3d-portrait-framing";

function normalized(axis: Vector3) {
  return axis.toArray().every(Number.isFinite) && axis.lengthSq() > 1e-12 ? axis.normalize() : null;
}

/** 배우의 왼쪽이 양수다. 눈·관자놀이를 잇는 축을 정면에 수직으로 투영해 반사 배율과 고개 기울기도 따른다. */
function aroundHead(front: Vector3, left: Vector3, degrees: number) {
  if (!degrees) return front;
  const side = normalized(left.addScaledVector(front, -left.dot(front)));
  if (!side || !Number.isFinite(degrees)) return null;
  const angle = degrees * Math.PI / 180;
  return front.multiplyScalar(Math.cos(angle)).addScaledVector(side, Math.sin(angle));
}

/** 표정 확인용 카메라만 옮긴다. 머리나 시선의 회전값은 쓰지 않는다. */
export function readStageFaceViewDirection(body: Object3D, degrees = 0) {
  const rig = readStagePortraitRig(body);
  if (rig) {
    const head = rig.getRawBoneNode("head"), neck = rig.getRawBoneNode("neck");
    const left = rig.getRawBoneNode("leftEye"), right = rig.getRawBoneNode("rightEye");
    if (!head || !neck || !left || !right || left === right || !body.getObjectById(neck.id)
      || !neck.getObjectById(head.id) || !head.getObjectById(left.id) || !head.getObjectById(right.id)) return null;
    // 원고 인물의 눈동자는 개별 회전을 갖는다. 양쪽 눈의 실제 위치로 수평축을 잡고 목을 기준으로 위를 구한다.
    const point = (node: Object3D) => new Vector3().setFromMatrixPosition(node.matrixWorld);
    const across = point(left).sub(point(right));
    const pivot = point(head);
    const towardEyes = point(left).lerp(point(right), 0.5).sub(pivot);
    const forward = normalized(across.clone().cross(pivot.sub(point(neck))));
    if (!forward) return null;
    const depth = forward.dot(towardEyes);
    return Number.isFinite(depth) && Math.abs(depth) > 1e-6
      ? aroundHead(forward.multiplyScalar(Math.sign(depth)), across, degrees) : null;
  }
  // 검증된 웹툰 인물은 바인드 자세에서 +Z를 본다. 본의 로컬 축은 인물마다 달라 역바인드 행렬을 함께 적용한다.
  if (!(body instanceof SkinnedMesh)) return null;
  const { bones, boneInverses } = body.skeleton;
  const index = bones.findIndex(bone => /^(?:mixamorig:?)?Head$/u.test(bone.name));
  const head = bones[index], bind = boneInverses[index];
  if (!head || !bind || !head.parent || !/^(?:mixamorig:?)?Neck$/u.test(head.parent.name)) return null;
  // 같은 부모 아래에서도 골격 전체가 메시보다 90도 돌아가 있을 수 있다.
  // 공통 부모까지의 변환만 남겨야 인물 배치와 머리 회전이 각각 한 번씩 반영된다.
  const armature = bones.find(bone => /^(?:mixamorig:?)?Hips$/u.test(bone.name))?.parent;
  if (!armature || !body.parent || armature.parent !== body.parent || !armature.getObjectById(head.id)) return null;
  const world = head.matrixWorld.clone().multiply(bind).multiply(armature.matrix.clone().invert());
  const determinant = world.determinant();
  if (!Number.isFinite(determinant) || !determinant) return null;
  const front = normalized(new Vector3().setFromMatrixColumn(world, 2));
  return front && aroundHead(front, new Vector3().setFromMatrixColumn(world, 0), degrees);
}
