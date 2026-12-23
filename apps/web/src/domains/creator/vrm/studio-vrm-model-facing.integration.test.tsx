// @vitest-environment jsdom
/**
 * 라이브러리 캐릭터는 대부분 VRM 0.x다. 관절이 -Z를 앞으로 여겨, 같은 동작이라도 X·Z 각도의 부호가 VRM 1.0과 반대다.
 * 두 판의 실제 캐릭터에 같은 입력을 넣고 화면에 보이는 팔다리로 견준다.
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { openStudio, photoOf, type Studio } from "./studio-vrm-pose-history.test-fixture";
import { POSE_LM, solvePoseToVrmBones, type PoseLandmark } from "./studio-vrm-pose-solver";
import { estimateVrmPalmNormal } from "./studio-vrm-poser-utils";
import { BONE_LABELS } from "./studio-vrm-poser-catalogs";
import { StudioVrmPoserPanelBodyB } from "./StudioVrmPoserPanelBodyB";

import type { StudioHumanoidBoneName } from "./humanoid-bones";

const CHARACTERS = [["VRM 1.0", "sample.vrm"], ["VRM 0.x", "AliciaSolid.vrm"]] as const;

/** 사진 속 관절 자리(m). MediaPipe 월드 좌표라 y는 아래, z는 카메라 쪽이 음수다. 왼손은 가슴 앞, 오른손은 허리, 왼 무릎은 의자에 앉은 듯 앞으로 굽혔다. */
const SEEN: Readonly<Record<number, readonly [x: number, y: number, z: number]>> = {
  [POSE_LM.leftShoulder]: [0.18, -0.45, 0], [POSE_LM.rightShoulder]: [-0.18, -0.45, 0],
  [POSE_LM.leftHip]: [0.1, 0, 0], [POSE_LM.rightHip]: [-0.1, 0, 0],
  [POSE_LM.leftElbow]: [0.26, -0.2, -0.12], [POSE_LM.leftWrist]: [0.02, -0.24, -0.28],
  [POSE_LM.rightElbow]: [-0.41, -0.3, 0.08], [POSE_LM.rightWrist]: [-0.19, -0.1, -0.02],
  [POSE_LM.leftKnee]: [0.14, 0.06, -0.38], [POSE_LM.leftAnkle]: [0.13, 0.45, -0.33],
  [POSE_LM.rightKnee]: [-0.1, 0.4, -0.02], [POSE_LM.rightAnkle]: [-0.1, 0.8, 0.02],
};
const LIMBS = [
  ["leftUpperArm", "leftLowerArm", POSE_LM.leftShoulder, POSE_LM.leftElbow], ["leftLowerArm", "leftHand", POSE_LM.leftElbow, POSE_LM.leftWrist],
  ["rightUpperArm", "rightLowerArm", POSE_LM.rightShoulder, POSE_LM.rightElbow], ["rightLowerArm", "rightHand", POSE_LM.rightElbow, POSE_LM.rightWrist],
  ["leftUpperLeg", "leftLowerLeg", POSE_LM.leftHip, POSE_LM.leftKnee], ["leftLowerLeg", "leftFoot", POSE_LM.leftKnee, POSE_LM.leftAnkle],
  ["rightUpperLeg", "rightLowerLeg", POSE_LM.rightHip, POSE_LM.rightKnee], ["rightLowerLeg", "rightFoot", POSE_LM.rightKnee, POSE_LM.rightAnkle],
] as const;

const solved = () => solvePoseToVrmBones(Array.from({ length: 33 }, (_, index): PoseLandmark => {
  const [x, y, z] = SEEN[index] ?? [0, 0, 0];
  return { x, y, z, visibility: SEEN[index] ? 1 : 0 };
}), { mirror: false, zDamp: 1, minVisibility: 0.5 });

const at = ({ vrm }: Studio, name: StudioHumanoidBoneName) => {
  vrm.scene.updateMatrixWorld(true);
  return vrm.humanoid.getNormalizedBoneNode(name)!.getWorldPosition(new Vector3());
};
/** 화면에서 이 팔다리가 사진과 다른 방향으로 놓인 정도(°). */
const turnedFromPhoto = (studio: Studio) => Object.fromEntries(LIMBS.map(([from, to, start, end]) => {
  const [a, b] = [SEEN[start]!, SEEN[end]!];
  const wanted = new Vector3(b[0] - a[0], -(b[1] - a[1]), -(b[2] - a[2]));
  return [from, Math.round(at(studio, to).sub(at(studio, from)).angleTo(wanted) * 180 / Math.PI)];
}));
const CLOSE = Object.fromEntries(LIMBS.map(([from]) => [from, expect.closeTo(0, -1)]));

describe.each(CHARACTERS)("%s 캐릭터", (_version, model) => {
  it("사진 포즈를 적용하면 앞 포즈와 상관없이 팔다리가 사진과 같은 쪽을 향한다", async () => {
    const studio = await openStudio({ withDocument: false, model });
    // 만세는 어깨를 17° 들어 올린다.
    for (const before of ["default", "xp_cheer_both"]) {
      act(() => { studio.h().handlePoseSelect(before); });
      await studio.settle();
      act(() => { expect(studio.h().handlePhotoPoseApply(photoOf(solved()))).toBe(true); });
      await studio.settle();
      expect(turnedFromPhoto(studio), before).toEqual(CLOSE);
    }
  });

  it("손 인사는 손바닥을 앞으로 보이고, 웹툰 포즈의 의자에 앉기는 무릎을 앞으로 접는다", async () => {
    const studio = await openStudio({ withDocument: false, model });
    act(() => { studio.h().handlePoseSelect("xp_wave_greeting"); });
    await studio.settle();
    expect(estimateVrmPalmNormal(studio.vrm, "right")!.z).toBeGreaterThan(0.6);
    act(() => { studio.h().handleWebtoonPoseSelect("daily-sitting-chair"); });
    await studio.settle();
    for (const side of ["left", "right"] as const) {
      const [hip, knee, ankle] = [at(studio, `${side}UpperLeg`), at(studio, `${side}LowerLeg`), at(studio, `${side}Foot`)];
      expect(knee.z - hip.z).toBeGreaterThan(0.2);
      expect(knee.y - ankle.y).toBeGreaterThan(0.2);
    }
  });

  it("손 모양을 고르지 않은 엄지도 관절 슬라이더를 움직인 만큼만 돈다", async () => {
    const studio = await openStudio({ withDocument: false, model });
    act(() => {
      studio.h().setFingerEdits({});
      studio.h().setActiveCategory("leftFingers");
    });
    await studio.settle();
    const thumb = studio.vrm.humanoid.getNormalizedBoneNode("leftThumbMetacarpal")!;
    const rest = thumb.quaternion.clone();
    render(<StudioVrmPoserPanelBodyB h={studio.h()} />);
    const slider = screen.getByLabelText<HTMLInputElement>(`${BONE_LABELS.leftThumbMetacarpal} 앞뒤 회전`);
    fireEvent.change(slider, { target: { value: String(Number(slider.value) + 5) } });
    await studio.settle();
    expect(thumb.quaternion.angleTo(rest) * 180 / Math.PI).toBeCloseTo(5, 0);
  });
});
