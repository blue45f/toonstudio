import { Bone, Group, Skeleton, SkinnedMesh, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { createStudioBg3dThreePoseController } from "./studio-background-3d-rig";

function headRig() {
  const root = new Group(), head = new Bone(), skin = new SkinnedMesh();
  head.name = "Head";
  head.rotation.y = -20 * Math.PI / 180;
  root.add(head, skin);
  skin.bind(new Skeleton([head]));
  const controller = createStudioBg3dThreePoseController(root);
  const yaw = () => {
    const direction = new Vector3(0, 0, 1).applyQuaternion(head.quaternion);
    return Math.atan2(direction.x, direction.z) * 180 / Math.PI;
  };
  return { controller, yaw };
}

const jointKey = "skin-0:joint-0";
const rotationOffset = [0, Math.SQRT1_2, 0, Math.SQRT1_2] as const;

describe("관절 포즈와 시선 목표의 강도", () => {
  it.each([0, 0.25, 0.5, 1])("기준 자세 위에 지정한 강도만큼 회전을 더한다 (%s)", weight => {
    const { controller, yaw } = headRig();
    controller.applyFromRestPose({ enabled: true, weight, joints: [{ jointKey, rotationOffset }] });
    expect(yaw()).toBeCloseTo(-20 + 90 * weight, 5);
    controller.removeAppliedPoseOffsets();
    expect(yaw()).toBeCloseTo(-20, 5);
  });

  it("부분 포즈에서 목표를 절반만 바라보고 확정한 결과를 같은 방향으로 재현한다", () => {
    const { controller, yaw } = headRig();
    controller.applyFromRestPose({ enabled: true, weight: 0.5, joints: [{ jointKey, rotationOffset }] });
    controller.applyConstraints({
      enabled: true, twoBoneIks: [], aims: [{ jointKey, axis: "+z", target: [2, 0, 0], weight: 0.5 }],
    });
    expect(yaw()).toBeCloseTo(57.5, 5);
    const baked = controller.captureConstraintBakePose();
    if (!baked) throw new Error("확정된 관절 포즈가 없습니다.");
    controller.removeAppliedPoseOffsets();
    expect(yaw()).toBeCloseTo(-20, 5);
    controller.applyFromRestPose(baked);
    expect(yaw()).toBeCloseTo(57.5, 5);
  });
});
