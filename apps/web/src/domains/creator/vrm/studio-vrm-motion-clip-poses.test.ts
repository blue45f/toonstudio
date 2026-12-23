/**
 * 내장 모션 클립의 컷을 실제 캐릭터에 입혀, 클립 이름과 같은 동작이 되는지 확인한다.
 * 클립의 각도는 팔을 내리고 쉬는 데생 인형 규약이라, 숫자를 그대로 입히면 팔이 들리지 않고 무릎이 뒤로 꺾인다.
 */
import { VRMUtils, type VRM, type VRMHumanBoneName } from "@pixiv/three-vrm";
import { MathUtils, Quaternion, Vector3 } from "three";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { loadBundledCharacter } from "./studio-vrm-bundled-character.test-fixture";
import { STUDIO_VRMA_MOTION_CLIP_PRESETS, evaluateStudioVrmaPresetToPose } from "./studio-vrm-motion-clips";
import { applyPoserVisualState } from "./studio-vrm-poser-utils";
import { retargetStudioVrmPresetPose } from "./studio-vrm-preset-retarget";
import { vrmBonesFaceBack } from "./vrm-forward-axis-normalizer";

const SIDES = [["left", 1], ["right", -1]] as const;
const CUTS = [1, 2, 3, 4] as const;
const FRONT = new Vector3(0, 0, 1);
const DOWN = new Vector3(0, -1, 0);

describe.each([["VRM 1.0", "sample.vrm"], ["VRM 0.x", "AliciaSolid.vrm"]])("%s 캐릭터에 입힌 모션 클립", (_version, file) => {
  let vrm: VRM;
  beforeAll(async () => { vrm = await loadBundledCharacter(file); });
  afterAll(() => { VRMUtils.deepDispose(vrm.scene); });

  /** 클립의 `cut`번째 컷(1부터)을 입힌다. */
  const wear = (clipId: string, cut: number, mirrorPose = false) => {
    const result = evaluateStudioVrmaPresetToPose({ clipId, cutIndex: cut - 1, mirrorPose });
    applyPoserVisualState(vrm, { bones: retargetStudioVrmPresetPose(vrm, result.bones), yOffset: 0 });
    vrm.scene.updateMatrixWorld(true);
    return result;
  };
  const node = (bone: VRMHumanBoneName) => vrm.humanoid.getNormalizedBoneNode(bone)!;
  const at = (bone: VRMHumanBoneName) => node(bone).getWorldPosition(new Vector3());
  /** 캐릭터가 앞(+Z)을 보고 T자로 설 때 `rest`를 보던 관절이 지금 보는 쪽. VRM 0.x의 관절은 뒤를 보고 쉰다. */
  const pointing = (bone: VRMHumanBoneName, rest: Vector3) => {
    const world = node(bone).getWorldQuaternion(new Quaternion());
    if (vrmBonesFaceBack(vrm)) world.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI));
    return rest.clone().applyQuaternion(world);
  };
  const degreesFrom = (direction: Vector3, target: Vector3) => MathUtils.radToDeg(direction.angleTo(target));

  it("팔꿈치는 앞으로, 무릎은 뒤로만 접힌다", () => {
    const wrong = STUDIO_VRMA_MOTION_CLIP_PRESETS.flatMap(({ id }) => CUTS.flatMap((cut) => [false, true].flatMap((mirrored) => {
      wear(id, cut, mirrored);
      return SIDES.flatMap(([side, out]) => {
        const along = new Vector3(out, 0, 0);
        // 위쪽 마디의 앞쪽으로 아래쪽 마디가 나간 만큼. 곧게 편 관절은 0이다.
        const elbow = pointing(`${side}LowerArm`, along).dot(pointing(`${side}UpperArm`, FRONT));
        const knee = pointing(`${side}LowerLeg`, DOWN).dot(pointing(`${side}UpperLeg`, FRONT));
        return [...(elbow < -0.01 ? [`${id} ${cut} ${side} 팔꿈치`] : []), ...(knee > 0.01 ? [`${id} ${cut} ${side} 무릎`] : [])];
      });
    })));
    expect(wrong).toEqual([]);
  });

  it("손인사는 오른손을 어깨 위로 들어 손바닥을 보이고, 왼손은 내려 손바닥을 몸에 둔다", () => {
    for (const cut of [2, 3, 4]) {
      wear("vrma-greeting-wave", cut);
      expect(at("rightHand").y - at("rightUpperArm").y, `${cut}컷`).toBeGreaterThan(0.05);
      expect(pointing("rightHand", DOWN).z, `${cut}컷 손바닥`).toBeGreaterThan(0.7);
      expect(at("leftHand").y, `${cut}컷`).toBeLessThan(at("hips").y + 0.05);
      expect(pointing("leftHand", DOWN).x, `${cut}컷 왼 손바닥`).toBeLessThan(-0.7);
    }
  });

  it("질주는 팔과 다리를 엇갈려 내딛고, 땅을 딛고 나서 반대로 내딛는다", () => {
    const forward = (part: "Hand" | "Foot") => at(`left${part}`).z - at(`right${part}`).z;
    const strides = CUTS.map((cut) => ({ clearance: wear("vrma-sprint-dash", cut).clearanceM, hands: forward("Hand"), feet: forward("Foot") }));
    expect(strides[0]!.feet, "오른발이 앞이면 왼손이 앞이다").toBeLessThan(-0.3);
    expect(strides[0]!.hands).toBeGreaterThan(0.2);
    expect(strides[3]!.feet).toBeGreaterThan(0.3);
    expect(strides[3]!.hands).toBeLessThan(-0.2);
    expect(strides.map(({ clearance }) => clearance > 0.05)).toEqual([true, false, false, true]);
  });

  it("검은 머리 위에서 왼쪽 아래로 내려온다", () => {
    const path = CUTS.map((cut) => { wear("vrma-sword-slash", cut); return { hand: at("rightHand"), head: at("head"), hips: at("hips") }; });
    expect(path[0]!.hand.y).toBeGreaterThan(path[0]!.head.y);
    expect(path[3]!.hand.y).toBeLessThan(path[3]!.hips.y + 0.05);
    for (const cut of [1, 2, 3]) {
      expect(path[cut]!.hand.y, `${cut + 1}컷`).toBeLessThan(path[cut - 1]!.hand.y);
    }
    expect(path[3]!.hand.x - path[0]!.hand.x).toBeGreaterThan(0.15);
  });

  it("환호 도약은 웅크렸다가 두 손을 머리 위로 들고 뛰어오른다", () => {
    const knee = () => degreesFrom(at("leftLowerLeg").sub(at("leftUpperLeg")), at("leftFoot").sub(at("leftLowerLeg")));
    expect(wear("vrma-cheer-jump", 1).clearanceM).toBe(0);
    expect(knee()).toBeGreaterThan(50);
    expect(wear("vrma-cheer-jump", 2).clearanceM).toBe(0);
    expect(knee(), "땅을 박차며 무릎을 편다").toBeLessThan(35);
    expect(wear("vrma-cheer-jump", 3).clearanceM).toBeGreaterThan(0.05);
    expect(wear("vrma-cheer-jump", 4).clearanceM).toBeGreaterThan(0.2);
    for (const [side] of SIDES) expect(at(`${side}Hand`).y, side).toBeGreaterThan(at("head").y + 0.1);
  });

  it("뒤돌아보기는 몸을 돌린 채 얼굴만 이쪽을 본다", () => {
    wear("vrma-dramatic-turn", 4);
    expect(degreesFrom(pointing("chest", FRONT), FRONT)).toBeGreaterThan(90);
    expect(degreesFrom(pointing("head", FRONT), FRONT)).toBeLessThan(45);
  });

  it("벽에 기댄 자세는 왼발로 서고 오른발을 뒤로 든다", () => {
    for (const cut of CUTS) {
      expect(wear("vrma-wall-lean", cut).clearanceM, `${cut}컷`).toBe(0);
      expect(at("rightFoot").y - at("leftFoot").y, `${cut}컷`).toBeGreaterThan(0.05);
      expect(at("rightFoot").z, `${cut}컷`).toBeLessThan(at("leftFoot").z);
    }
  });

  it("좌우를 바꾸면 거울에 비친 자세가 된다", () => {
    const limbs = SIDES.flatMap(([side, out]) => ([
      [`${side}UpperArm`, out], [`${side}LowerArm`, out], [`${side}Hand`, out], [`${side}UpperLeg`, 0], [`${side}LowerLeg`, 0], [`${side}Foot`, 0],
    ] as const));
    const different = STUDIO_VRMA_MOTION_CLIP_PRESETS.flatMap(({ id }) => CUTS.flatMap((cut) => {
      const directions = () => new Map(limbs.map(([bone, out]) => [bone as string, pointing(bone, out ? new Vector3(out, 0, 0) : DOWN)]));
      const { clearanceM } = wear(id, cut);
      const straight = directions();
      expect(wear(id, cut, true).clearanceM, `${id} ${cut}`).toBeCloseTo(clearanceM, 3);
      const mirrored = directions();
      return [...straight].flatMap(([bone, direction]) => {
        const seen = mirrored.get(bone.startsWith("left") ? bone.replace("left", "right") : bone.replace("right", "left"))!;
        return degreesFrom(seen, new Vector3(-direction.x, direction.y, direction.z)) > 0.5 ? [`${id} ${cut} ${bone}`] : [];
      });
    }));
    expect(different).toEqual([]);
  });
});
