import { Bone, Matrix4, Quaternion, Vector3, type Object3D } from "three";

import type { StudioBg3dThreeJointDescriptor } from "./studio-background-3d-rig";
import { prepareIllustratedHand } from "./studio-stage-illustrated-hands";
import { resolveStageHumanoidJointMap, type StageJointDescriptorLike } from "./studio-stage-pose-presets";
import { STUDIO_STAGE_HAND_POSE_PRESETS } from "./studio-stage-proportion-ik-rig";

type Frame = { bone: Bone; point: Vector3; key: string };
type Turn = { jointKey: string; rotation: readonly [number, number, number, number] };
const natural = STUDIO_STAGE_HAND_POSE_PRESETS.find(item => item.id === "relaxed-natural")?.spec;

// 본의 로컬 회전 뒤에 오프셋을 곱하므로, 이미 돌아간 부모와 기준 회전까지 거꾸로 거쳐 목표 축을 구한다.
// 행렬의 좌우 반전도 그대로 보존한다. 원본 본이나 공유 캐시에 회전을 적용하지 않는다.
function aim(from: Frame, to: Frame, parent: Matrix4, target: Vector3, turns: Turn[]) {
  const { bone } = from;
  const basis = parent.clone().multiply(new Matrix4().makeRotationFromQuaternion(bone.quaternion));
  if (!(Math.abs(basis.determinant()) > 1e-15)) return null;
  const source = to.bone.position.clone().multiply(bone.scale).normalize();
  const desired = target.transformDirection(basis.clone().invert());
  if (!(source.lengthSq() > 0.99 && desired.lengthSq() > 0.99)) return null;
  const turn = new Quaternion().setFromUnitVectors(source, desired);
  turns.push({ jointKey: from.key, rotation: turn.toArray() });
  return basis.multiply(new Matrix4().makeRotationFromQuaternion(turn)).scale(bone.scale);
}

/** 외부 모델의 양팔이 모두 수평으로 뻗은 경우에만 어깨와 팔꿈치를 내린다. */
export function planImportedArmRest(root: Object3D, joints: readonly StudioBg3dThreeJointDescriptor[]): readonly Turn[] {
  const slots = resolveStageHumanoidJointMap(joints);
  const bones = new Map<string, Bone | null>();
  root.traverse(node => {
    if (node instanceof Bone) bones.set(node.name, bones.has(node.name) ? null : node);
  });
  function frame(joint?: StageJointDescriptorLike): Frame | null {
    if (!joint?.restPosition || !joint.restWorldRotation) return null;
    const bone = bones.get(joint.name);
    if (!bone) return null;
    const point = new Vector3(...joint.restPosition).applyMatrix4(root.matrixWorld);
    // 다른 스킨의 동명 관절, 손상이 있거나 이미 움직인 관절을 기준 자세로 간주하지 않는다.
    if (!(point.distanceToSquared(new Vector3().setFromMatrixPosition(bone.matrixWorld)) < 1e-8)) return null;
    return { bone, point, key: joint.key };
  }
  const left = frame(slots.get("leftUpperArm")), right = frame(slots.get("rightUpperArm"));
  if (!left || !right) return [];
  const span = left.point.clone().sub(right.point);
  if (!(Math.abs(span.x) > 1e-6 && Math.hypot(span.y, span.z) <= Math.abs(span.x) * 0.27)) return [];
  const turns: Turn[] = [];
  for (const side of ["left", "right"] as const) {
    const upper = side === "left" ? left : right;
    const elbow = frame(slots.get(`${side}LowerArm`));
    const wrist = frame(slots.get(`${side}Hand`));
    if (!upper.bone.parent || !elbow || !wrist || elbow.bone.parent !== upper.bone || wrist.bone.parent !== elbow.bone) return [];
    const sign = Math.sign(span.x) * (side === "left" ? 1 : -1);
    // 두 구간 모두 바깥으로 뻗고 수평에서 약 15도 이내여야 한다.
    for (const delta of [elbow.point.clone().sub(upper.point), wrist.point.clone().sub(elbow.point)]) {
      if (!(delta.x * sign > 1e-6 && Math.hypot(delta.y, delta.z) <= delta.x * sign * 0.27)) return [];
    }
    // 위팔은 소매가 몸에 붙지 않게 벌리고, 손목은 팔꿈치보다 약간 앞에 둔다.
    const shoulder = aim(upper, elbow, upper.bone.parent.matrixWorld, new Vector3(0.39 * sign, -1, -0.04), turns);
    if (!shoulder || !aim(elbow, wrist, shoulder, new Vector3(0.025 * sign, -1, 0.24), turns)) return [];
  }
  // 손가락 축까지 확인되는 인물만 손바닥 기준으로 이완하고 나머지는 원본 손 모양을 따른다.
  const hand = natural && prepareIllustratedHand(joints, "both");
  return hand && natural ? [...turns, ...hand(natural)] : turns;
}
