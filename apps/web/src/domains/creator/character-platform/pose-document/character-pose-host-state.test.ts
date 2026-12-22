import { Quaternion } from "three";
import { describe, expect, it } from "vitest";

import { studioVrmControlQuaternion } from "../../vrm/studio-vrm-pose-bake";
import { createAuthoringPoseVrm } from "../runtime/__fixtures__/character-authoring-vrm";
import { planCharacterPoseScreenState, type CharacterPoseScreenState } from "./character-pose-host-state";
import { captureCharacterPoseRuntimeV3 } from "./character-pose-runtime-adapter";

import type { PoseBoneMap } from "../../vrm/studio-vrm-poser-utils";
import type { VRMHumanBoneName } from "@pixiv/three-vrm";

/** 화면이 숫자로 들고 있는 자세. 두 축이 함께 굽은 팔과 90°를 넘긴 팔이 들어 있고, 항목 순서도 원고와 다르다. */
const BONES: PoseBoneMap = {
  rightUpperArm: { rotation: [2.2, 0.3, 0.4] },
  leftUpperArm: { rotation: [-0.93, -0.37, -1.25] },
  leftIndexProximal: { rotation: [0, 0, -0.4] },
  head: { rotation: [0.1, -0.2, 0.05] },
};

function open(bones: PoseBoneMap = BONES) {
  const vrm = createAuthoringPoseVrm();
  for (const [name, bone] of Object.entries(bones)) {
    if (bone?.rotation) vrm.humanoid.getNormalizedBoneNode(name as VRMHumanBoneName)!.quaternion
      .copy(studioVrmControlQuaternion(name as VRMHumanBoneName, bone.rotation));
  }
  vrm.scene.position.y = 0.02;
  const pose = captureCharacterPoseRuntimeV3({ source: vrm, poseId: "cheer", generationId: 1 });
  const rest = Object.keys(pose.bones).filter((name) => !(name in bones));
  const screen: CharacterPoseScreenState = {
    bones: { ...bones, ...Object.fromEntries(rest.map((name) => [name, { rotation: [0, 0, 0] as const }])) },
    poseId: "cheer", yOffset: 0.02, root: [0, 0, 0], bodyRotation: 0.5,
  };
  return { vrm, pose, screen, next: { poseId: "cheer", bodyRotation: 0.5 } };
}

describe("원고의 포즈를 화면에 적을 값", () => {
  it("이미 같은 자세면 화면의 숫자와 항목 순서를 그대로 쓰고 편집으로 세지 않는다", () => {
    const { vrm, pose, screen, next } = open();
    const rounded = { ...pose, root: { ...pose.root, position: [1e-9, 0.02 + 1e-9, -1e-9] as const } };
    const plan = planCharacterPoseScreenState(vrm, rounded, screen, {
      ...next, bodyRotation: next.bodyRotation + 2 * Math.PI + 1e-9,
    });
    expect(plan.samePose).toBe(true);
    expect(JSON.stringify(plan.bones)).toBe(JSON.stringify(screen.bones));
    expect(plan).toMatchObject({ yOffset: 0.02, root: [0, 0, 0], bodyRotation: 0.5 });
    expect(plan.rotations.rightUpperArm).toEqual([2.2, 0.3, 0.4]);
    expect(plan.rotations.leftIndexProximal).toBeUndefined();
  });

  it("조준 방향으로 적힌 팔은 보이던 각도로 바꿔 적되 편집으로 세지 않는다", () => {
    const { vrm, pose, screen, next } = open();
    const aimed = { ...screen, bones: { ...screen.bones, leftUpperArm: { direction: [0.6, -0.7, 0.4] as const } } };
    const plan = planCharacterPoseScreenState(vrm, pose, aimed, next);
    expect(plan.samePose).toBe(true);
    expect(plan.bones.leftUpperArm?.direction).toBeUndefined();
    expect(studioVrmControlQuaternion("leftUpperArm", plan.bones.leftUpperArm!.rotation!)
      .angleTo(vrm.humanoid.getNormalizedBoneNode("leftUpperArm")!.quaternion)).toBeLessThan(1e-6);

    // 화면의 모델이 다른 자세로 서 있으면 원고가 자세를 바꾸는 것이다.
    vrm.humanoid.getNormalizedBoneNode("leftUpperArm")!.quaternion.identity();
    expect(planCharacterPoseScreenState(vrm, pose, aimed, next).samePose).toBe(false);
  });

  it("원고에서 달라진 관절만 새 각도로 적는다", () => {
    const { vrm, pose, screen, next } = open();
    const turned = new Quaternion(...pose.bones.head!).multiply(new Quaternion(0, Math.sin(0.1), 0, Math.cos(0.1)));
    const plan = planCharacterPoseScreenState(vrm, { ...pose, bones: { ...pose.bones, head: [turned.x, turned.y, turned.z, turned.w] } }, screen, next);
    expect(plan.samePose).toBe(false);
    expect(studioVrmControlQuaternion("head", plan.bones.head!.rotation!).angleTo(turned)).toBeLessThan(1e-6);
    expect({ ...plan.bones, head: null }).toEqual({ ...screen.bones, head: null });
  });

  it("원고에 없는 몸통 관절은 지우고, 화면에 없던 관절은 더하고, 손가락은 남긴다", () => {
    const { vrm, pose, screen, next } = open();
    const { leftFoot: _screenFoot, ...withoutFoot } = screen.bones;
    const { head: _poseHead, ...withoutHead } = pose.bones;
    const plan = planCharacterPoseScreenState(vrm, { ...pose, bones: withoutHead }, { ...screen, bones: withoutFoot }, next);
    expect(plan.bones.head).toBeUndefined();
    expect(plan.bones.leftFoot?.rotation?.map(Math.abs)).toEqual([0, 0, 0]);
    expect(plan.bones.leftIndexProximal).toEqual(screen.bones.leftIndexProximal);
  });

  it.each([
    ["포즈 이름", {}, { poseId: "manual-pose" }],
    ["높이", { yOffset: 0.03 }, {}],
    ["앞뒤 위치", { root: [0, 0, 0.01] }, {}],
    ["몸 방향", {}, { bodyRotation: 0.52 }],
  ])("%s이(가) 다르면 원고의 값을 적고 편집으로 센다", (_label, onScreen, inDocument) => {
    const { vrm, pose, screen, next } = open();
    const plan = planCharacterPoseScreenState(vrm, pose, { ...screen, ...onScreen }, { ...next, ...inDocument });
    expect(plan.samePose).toBe(false);
    expect(plan).toMatchObject({ yOffset: 0.02, root: [0, 0, 0], bodyRotation: 0.5, poseId: "cheer", ...inDocument });
  });
});
