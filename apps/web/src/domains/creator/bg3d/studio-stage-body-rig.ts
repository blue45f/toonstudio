import { Bone, SkinnedMesh, type Object3D } from "three";

import {
  DEFAULT_STAGE_BODY_PROPORTIONS, normalizeStageBodyProportions, type StageBodyProportions,
} from "../contracts/studio-stage-body-proportions";
import { invalidateStudioBg3dSkinnedBounds } from "./studio-bg3d-model-selection";
import { cloneStudioBg3dPoseRig } from "./studio-bg3d-pose-grounding";
import type { StudioStageModel } from "./studio-stage-dialogue-pair";
import { inheritStageFaceMesh } from "./studio-stage-face-binding";
import { stageWebtoonActorForHash } from "./studio-stage-model-identity";

// 조절 도구와 실제 적용이 같은 조건에서 열리도록 한다. 수평 회전은 골격의 위쪽 방향을 바꾸지 않는다.
export function stageBodyTransformIssue(actor: Pick<StudioStageModel, "parentId" | "linkedSourceId" | "rotation" | "scale">) {
  if (actor.parentId != null) return "parent";
  if (actor.linkedSourceId) return "linked";
  const { rotation, scale } = actor;
  if (rotation && (rotation[0] !== 0 || rotation[2] !== 0 || !Number.isFinite(rotation[1]))) return "tilted";
  if (scale && !scale.every(value => Number.isFinite(value) && value > 0 && Math.abs(value - scale[1]) < 1e-8)) return "scale";
  return null;
}

type BodyRig = { root: Object3D; mesh: SkinnedMesh };
const variants = new WeakMap<Object3D, Map<string, BodyRig>>();
const applied = new WeakMap<Object3D, string>();
const maxVariants = 4;

// Skeleton.clone은 원본의 역바인드 배열을 전달한다. 빈 배열이면 생성자가 그 자리에 새 행렬을 쓰므로 먼저 검사한다.
function copyBody(root: Object3D): BodyRig | null {
  const skins: SkinnedMesh[] = [], owned = new Set<Bone>();
  root.traverse(node => {
    if (node instanceof SkinnedMesh) skins.push(node);
    if (node instanceof Bone) owned.add(node);
  });
  const skeleton = skins[0]?.skeleton;
  if (skins.length !== 1 || !skeleton || skeleton.bones.length !== 65
    || skeleton.boneInverses.length !== skeleton.bones.length) return null;
  for (const [index, bone] of skeleton.bones.entries()) {
    const determinant = skeleton.boneInverses[index]?.determinant();
    // 다른 루트의 관절과 한 관절을 두 번 참조하는 스킨은 둘 다 거절한다.
    if (!owned.delete(bone) || !determinant || !Number.isFinite(determinant)) return null;
  }
  const rig = cloneStudioBg3dPoseRig(root, skins);
  const mesh = rig?.copies[0];
  if (!rig || !mesh?.skeleton || mesh.skeleton === skeleton) return null;
  // 이후의 편집 복제본에서 역바인드 배열을 다시 만들어도 원본의 배열은 보존한다.
  mesh.skeleton.boneInverses = skeleton.boneInverses.slice();
  return { root: rig.copy, mesh };
}

function shapeSkeleton(bones: readonly Bone[], shape: StageBodyProportions) {
  const named = new Map(bones.map(bone => [bone.name.replace(/^mixamorig:?/u, ""), bone]));
  if (bones.length !== named.size || bones.some(bone =>
    !bone.isBone || !Number.isFinite(bone.position.lengthSq()) || !(Math.abs(bone.quaternion.lengthSq() - 1) < 0.0001)
    || !bone.scale.toArray().every(value => Number.isFinite(value) && value > 0))) return false;

  const child = (name: string, parent: string) => {
    const joint = named.get(name);
    if (!joint || !joint.parent || joint.parent !== named.get(parent) || joint.position.lengthSq() < 1e-12) {
      throw new Error("배역의 관절 연결을 확인할 수 없습니다.");
    }
    return joint;
  };
  const neck = child("Neck", "Spine2");
  const head = child("Head", "Neck");
  child(named.has("TS_HeadCrown") ? "TS_HeadCrown" : "TS_PortraitCrown", "Head");
  head.scale.multiplyScalar(shape.headScale);
  for (const segment of [child("Spine", "Hips"), child("Spine1", "Spine"), child("Spine2", "Spine1"), neck]) {
    segment.position.multiplyScalar(shape.torsoRatio);
  }

  // 팔꿈치·손목과 무릎·발목의 위치만 바꾼다. 손가락이나 신발까지 길어지지 않게 한다.
  const limb = (side: "Left" | "Right") => {
    child(side + "UpLeg", "Hips");
    child(side + "Leg", side + "UpLeg").position.multiplyScalar(shape.legRatio);
    child(side + "Foot", side + "Leg").position.multiplyScalar(shape.legRatio);
    child(side + "ToeBase", side + "Foot");
    const shoulder = child(side + "Shoulder", "Spine2");
    const arm = child(side + "Arm", side + "Shoulder");
    child(side + "ForeArm", side + "Arm").position.multiplyScalar(shape.armRatio);
    child(side + "Hand", side + "ForeArm").position.multiplyScalar(shape.armRatio);
    const clavicle = arm.position.clone().multiply(shoulder.scale).applyQuaternion(shoulder.quaternion);
    return { shoulder, arm, clavicle };
  };
  const left = limb("Left"), right = limb("Right");

  // 배역마다 어깨 너비의 로컬 축이 X 또는 Z에 가깝다. 가슴 기준의 양쪽 위팔 뿌리로 가로축을 잰다.
  const up = neck.position.clone().normalize();
  const across = left.shoulder.position.clone().add(left.clavicle)
    .sub(right.shoulder.position).sub(right.clavicle).projectOnPlane(up);
  if (!(across.lengthSq() > 1e-12)) return false;
  across.normalize();
  for (const { shoulder, arm, clavicle } of [left, right]) {
    const base = shoulder.position;
    base.addScaledVector(up, base.dot(up) * (shape.torsoRatio - 1));
    base.addScaledVector(across, base.dot(across) * (shape.shoulderRatio - 1));
    const delta = across.clone().multiplyScalar(clavicle.dot(across) * (shape.shoulderRatio - 1));
    arm.position.add(delta.applyQuaternion(shoulder.quaternion.clone().invert()).divide(shoulder.scale));
  }
  for (const bone of bones) bone.updateMatrix();
  return true;
}

/** 편집·측정 복제본의 읽기 전용 기준 골격이다. 원본과 공유하는 재질·지오메트리·역바인드 행렬은 그대로 둔다. */
export function stageBodyRig(
  root: Object3D, hash: string | null | undefined, shape?: StageBodyProportions,
): Object3D | null {
  if (shape === undefined || shape === DEFAULT_STAGE_BODY_PROPORTIONS) return root;
  const spec = normalizeStageBodyProportions(shape);
  if (!spec) return null;
  const values = [spec.headScale, spec.legRatio, spec.torsoRatio, spec.shoulderRatio, spec.armRatio];
  if (values.every(value => value === 1)) return root;
  if (!hash || !stageWebtoonActorForHash(hash)) return null;

  const key = [hash, ...values].join("/");
  // 이미 보정한 기준 골격에 배율을 누적하지 않는다. 다른 비율은 원본에서 다시 계산해야 한다.
  const prior = applied.get(root);
  if (prior !== undefined) return prior === key ? root : null;
  const cache = variants.get(root) ?? new Map<string, BodyRig>();
  const cached = cache.get(key);
  if (cached) {
    cache.delete(key);
    if (inheritStageFaceMesh(root, cached.root, cached.mesh)) {
      cache.set(key, cached);
      return cached.root;
    }
  }
  try {
    const rig = copyBody(root);
    if (!rig || !shapeSkeleton(rig.mesh.skeleton.bones, spec) || !inheritStageFaceMesh(root, rig.root, rig.mesh)) return null;
    rig.root.updateMatrixWorld(true);
    invalidateStudioBg3dSkinnedBounds(rig.root);
    applied.set(rig.root, key);
    // 기준 골격은 GPU에 올리지 않는다. 뼈 텍스처는 화면·내보내기의 편집 복제본이 각각 해제한다.
    if (cache.size >= maxVariants) cache.delete(cache.keys().next().value ?? "");
    cache.set(key, rig);
    variants.set(root, cache);
    return rig.root;
  } catch {
    // 불완전한 스킨은 일부 관절만 바꾼 채 사용하지 않는다.
    return null;
  }
}
