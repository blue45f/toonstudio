import { Euler, Matrix3, Vector3, type Matrix4, type Object3D } from "three";
import type { StudioStageModel } from "./studio-stage-dialogue-pair";
import type { StageHumanoidBoneSlot, StageJointDescriptorLike } from "./studio-stage-pose-presets";

/** 기준 관절은 체형이 적용된 모델 루트 안의 좌표다. 정규화와 배치 배율만 한 번씩 반영한다. */
export function measureStageLegLengths(
  joints: ReadonlyMap<StageHumanoidBoneSlot, StageJointDescriptorLike>,
  root: Object3D,
  actor: Pick<StudioStageModel, "scale" | "rotation" | "parentId">,
  parentWorld?: Matrix4,
) {
  if (!actor.scale || (actor.parentId && !parentWorld)) return;
  const scale = new Vector3(...actor.scale);
  const rotation = actor.rotation && new Euler(...actor.rotation, "XYZ");
  const parent = parentWorld && new Matrix3().setFromMatrix4(parentWorld);
  const local = !root.matrixAutoUpdate && new Matrix3().setFromMatrix4(root.matrix);
  const delta = new Vector3();
  const distance = (start: StageHumanoidBoneSlot, end: StageHumanoidBoneSlot) => {
    const a = joints.get(start)?.restPosition, b = joints.get(end)?.restPosition;
    if (!a || !b) return;
    delta.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    if (local) delta.applyMatrix3(local);
    else delta.multiply(root.scale).applyQuaternion(root.quaternion);
    delta.multiply(scale);
    if (parent) {
      if (rotation) delta.applyEuler(rotation);
      delta.applyMatrix3(parent);
    }
    const length = delta.length();
    return Number.isFinite(length) && length > 1e-6 ? length : undefined;
  };
  const leftThigh = distance("leftUpperLeg", "leftLowerLeg"), rightThigh = distance("rightUpperLeg", "rightLowerLeg");
  const leftCalf = distance("leftLowerLeg", "leftFoot"), rightCalf = distance("rightLowerLeg", "rightFoot");
  if (!leftThigh || !rightThigh || !leftCalf || !rightCalf) return;
  // 양다리에 한 쌍의 길이를 받는 풀이이므로 좌우의 작은 차이는 평균을 쓴다.
  return { thighLengthM: (leftThigh + rightThigh) / 2, calfLengthM: (leftCalf + rightCalf) / 2 };
}
