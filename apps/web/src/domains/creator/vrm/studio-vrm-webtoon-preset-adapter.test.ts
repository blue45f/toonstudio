/**
 * 웹툰 포즈를 실제 캐릭터에 입혀, 데생 인형과 같은 자세가 되는지 확인한다.
 * 인형은 팔을 내린 채, VRM은 팔을 옆으로 뻗은 채 쉬므로 같은 각도를 그대로 입히면 팔이 T자로 벌어진다.
 */
import { VRMUtils, type VRM, type VRMHumanBoneName } from "@pixiv/three-vrm";
import { MathUtils, Matrix4, Quaternion, Vector3 } from "three";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ADVANCED_WEBTOON_POSES, getWebtoonPosePresetById } from "../scene-3d/studio-3d-advanced-poses-library";
import { computeStudioMannequinJointFrames } from "../scene-3d/studio-mannequin-forward-kinematics";
import { buildStudioMannequinSpec, STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS, type StudioMannequinJointId } from "../scene-3d/studio-mannequin-model";
import { convertWebtoonPresetToMannequinPose } from "../scene-3d/studio-webtoon-pose-mannequin-adapter";
import { loadBundledCharacter, lowestShownHeight } from "./studio-vrm-bundled-character.test-fixture";
import { studioVrmPoseHeightOnFloor } from "./studio-vrm-pose-floor";
import { applyPoserVisualState, type PoseBoneMap } from "./studio-vrm-poser-utils";
import { convertWebtoonPresetToVrmPoseBones, fitWebtoonPoseToStudioVrm } from "./studio-vrm-webtoon-preset-adapter";
import { vrmBonesFaceBack } from "./vrm-forward-axis-normalizer";

const SIDES = [["left", 1], ["right", -1]] as const;
const MANNEQUIN = buildStudioMannequinSpec(STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS);
const DOWN = new Vector3(0, -1, 0);

const preset = (id: string) => getWebtoonPosePresetById(id)!;

/** 데생 인형의 관절이 쉴 때에서 돈 각도(세계 기준). */
function mannequinTurns(id: string): (joint: StudioMannequinJointId) => Quaternion {
  const frames = computeStudioMannequinJointFrames(MANNEQUIN, convertWebtoonPresetToMannequinPose(preset(id)));
  return (joint) => {
    const [a, b, c, d, e, f, g, h, i] = frames.get(joint)!.rotation;
    return new Quaternion().setFromRotationMatrix(new Matrix4().set(a!, b!, c!, 0, d!, e!, f!, 0, g!, h!, i!, 0, 0, 0, 0, 1));
  };
}

/** 두 어깨의 한가운데에서 잰 손의 좌우 자리. 팔(어깨~손목) 길이가 1이고 그 손의 바깥쪽이 +다. */
function handsAside(at: (joint: `${"left" | "right"}${"UpperArm" | "LowerArm" | "Hand"}`) => Vector3): number[] {
  const [left, right] = [at("leftUpperArm"), at("rightUpperArm")];
  const outward = left.clone().sub(right).normalize();
  const middle = left.clone().add(right).multiplyScalar(0.5);
  return SIDES.map(([side, out]) => {
    const [shoulder, elbow, hand] = [at(`${side}UpperArm`), at(`${side}LowerArm`), at(`${side}Hand`)];
    return hand.clone().sub(middle).dot(outward) * out / (shoulder.distanceTo(elbow) + elbow.distanceTo(hand));
  });
}

describe.each([["VRM 1.0", "sample.vrm"], ["VRM 0.x", "AliciaSolid.vrm"]])("%s 캐릭터에 입힌 웹툰 포즈", (_version, file) => {
  let vrm: VRM;
  beforeAll(async () => { vrm = await loadBundledCharacter(file); });
  afterAll(() => { VRMUtils.deepDispose(vrm.scene); });

  const node = (bone: VRMHumanBoneName) => vrm.humanoid.getNormalizedBoneNode(bone)!;
  const at = (bone: VRMHumanBoneName) => node(bone).getWorldPosition(new Vector3());
  /** 캐릭터가 앞(+Z)을 보고 T자로 설 때에서 돈 각도(세계 기준). VRM 0.x의 관절은 뒤를 보고 쉰다. */
  const turned = (bone: VRMHumanBoneName) => {
    const world = node(bone).getWorldQuaternion(new Quaternion());
    return vrmBonesFaceBack(vrm) ? world.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI)) : world;
  };
  const show = (bones: PoseBoneMap) => {
    applyPoserVisualState(vrm, { bones, yOffset: studioVrmPoseHeightOnFloor(vrm, { bones }) });
    vrm.scene.updateMatrixWorld(true);
  };
  const wear = (id: string, lockedBones: readonly string[] = []) => {
    const bones = fitWebtoonPoseToStudioVrm(vrm, preset(id), { bones: convertWebtoonPresetToVrmPoseBones(preset(id), vrm) }, lockedBones);
    show(bones);
    return bones;
  };
  /** 부위마다 가장 낮은 점과 바닥 사이(cm). */
  const heights = (parts: readonly VRMHumanBoneName[]) => parts.map((part) => Math.abs(lowestShownHeight(vrm, part)) * 100);
  /** 손바닥 한가운데. */
  const palm = (side: "left" | "right") => at(`${side}Hand`).lerp(at(`${side}MiddleProximal`), 0.7);
  /** 관절에서 본 위치(cm). 캐릭터의 왼쪽이 +X, 앞이 +Z다. */
  const from = (bone: VRMHumanBoneName, point: Vector3) => point.sub(at(bone)).applyQuaternion(turned(bone).invert()).multiplyScalar(100);

  it("몸통과 팔다리, 적어 둔 손바닥이 데생 인형과 같은 쪽을 향한다", () => {
    const different = ADVANCED_WEBTOON_POSES.flatMap(({ id }) => {
      show(convertWebtoonPresetToVrmPoseBones(preset(id), vrm));
      const mannequin = mannequinTurns(id);
      const written = convertWebtoonPresetToMannequinPose(preset(id)).joints;
      const pairs: [name: string, shown: Vector3, wanted: Vector3][] = [];
      for (const [joint, bone] of [["pelvis", "hips"], ["chest", "chest"], ["head", "head"]] as const) {
        for (const axis of [new Vector3(0, 1, 0), new Vector3(0, 0, 1)]) {
          pairs.push([bone, axis.clone().applyQuaternion(turned(bone)), axis.applyQuaternion(mannequin(joint))]);
        }
      }
      for (const [side, out] of SIDES) {
        for (const part of ["UpperLeg", "LowerLeg", "Foot"] as const) {
          pairs.push([`${side}${part}`, DOWN.clone().applyQuaternion(turned(`${side}${part}`)), DOWN.clone().applyQuaternion(mannequin(`${side}${part}`))]);
        }
        for (const part of ["UpperArm", "LowerArm", "Hand"] as const) {
          pairs.push([`${side}${part}`, new Vector3(out, 0, 0).applyQuaternion(turned(`${side}${part}`)), DOWN.clone().applyQuaternion(mannequin(`${side}${part}`))]);
        }
        // 쉬는 손바닥은 인형이 앞을, VRM이 바닥을 본다.
        if (written[`${side}Hand`]) pairs.push([`${side} 손바닥`, DOWN.clone().applyQuaternion(turned(`${side}Hand`)), new Vector3(0, 0, 1).applyQuaternion(mannequin(`${side}Hand`))]);
      }
      return pairs.flatMap(([name, shown, wanted]) => {
        const off = MathUtils.radToDeg(shown.angleTo(wanted));
        return off > 0.5 ? [`${id} ${name} ${off.toFixed(0)}°`] : [];
      });
    });
    expect(different).toEqual([]);
  });

  it("손을 따로 적지 않은 포즈는 내린 팔의 손바닥이 몸을 본다", () => {
    wear("couple-shoulder-lean");
    for (const [side, out] of SIDES) {
      expect(new Vector3(0, -1, 0).applyQuaternion(turned(`${side}Hand`)).x * out, side).toBeLessThan(-0.8);
    }
  });

  it("손바닥을 돌리는 만큼은 아래팔과 손목이 나누어 돈다", () => {
    const most = Math.max(...ADVANCED_WEBTOON_POSES.flatMap(({ id }) => {
      show(convertWebtoonPresetToVrmPoseBones(preset(id), vrm));
      return SIDES.map(([side]) => {
        const { x, w } = node(`${side}Hand`).quaternion;
        return MathUtils.radToDeg(2 * Math.atan(Math.abs(x / w)));
      });
    }));
    expect(most).toBeLessThan(65);
  });

  it("어깨너비가 달라도 두 손의 좌우 자리는 데생 인형과 같다", () => {
    const different = ADVANCED_WEBTOON_POSES.flatMap(({ id }) => {
      // 엎드린 머리를 받치는 두 손은 어깨너비가 아니라 머리 크기를 따라 벌어진다.
      if (id === "sitting-desk-slump") return [];
      const frames = computeStudioMannequinJointFrames(MANNEQUIN, convertWebtoonPresetToMannequinPose(preset(id)));
      wear(id);
      const [wanted, shown] = [handsAside((joint) => new Vector3(...frames.get(joint)!.position)), handsAside(at)];
      return SIDES.flatMap(([side], index) => {
        const off = Math.abs(shown[index]! - wanted[index]!);
        // 옆으로 다 뻗은 팔은 더 뻗을 수 없어 어깨가 좁은 만큼 짧다.
        return off > 0.08 && wanted[index]! < 1.1 ? [`${id} ${side} ${off.toFixed(2)}`] : [];
      });
    });
    expect(different).toEqual([]);
  });

  it("귀와 입에 댄 손, 모은 손은 얼굴과 몸에서 제자리에 있다", () => {
    wear("daily-phone-call");
    const ear = from("head", palm("right"));
    expect(ear.x, "전화기는 얼굴 앞이 아니라 옆에 댄다").toBeLessThan(-2);
    expect(ear.y).toBeGreaterThan(-2);
    wear("daily-coffee-sip");
    expect(from("head", palm("right")).x, "두 손으로 감싼 잔은 엇갈리지 않는다").toBeLessThan(0);
    expect(from("head", palm("left")).x).toBeGreaterThan(0);
    wear("dialogue-listening-nod");
    expect(palm("left").y, "두 손을 내려 모은다").toBeLessThan(at("hips").y);
    expect(palm("left").distanceTo(palm("right"))).toBeLessThan(0.12);
  });

  it("바닥에 짚는 무릎과 발, 손이 함께 바닥에 닿는다", () => {
    // 다리가 가는 캐릭터는 앞무릎이 접히는 한계에 닿아 뒷무릎과 손이 조금 뜬다.
    wear("action-hero-landing");
    for (const height of heights(["leftLowerLeg", "rightFoot", "leftHand"])) expect(height, "히어로 착지").toBeLessThan(3);
    wear("dramatic-knight-oath");
    for (const height of heights(["rightLowerLeg", "leftFoot"])) expect(height, "기사의 맹세").toBeLessThan(1.5);
    wear("dramatic-kneeling-despair");
    for (const height of heights(["leftLowerLeg", "rightLowerLeg", "leftFoot", "rightFoot"])) expect(height, "절망의 무릎").toBeLessThan(2);
    wear("sitting-floor-cross-legged");
    expect(Math.min(...heights(["hips", "leftUpperLeg", "rightUpperLeg"])), "양반다리").toBeLessThan(1.5);
    for (const height of heights(["leftFoot", "rightFoot"])) expect(height, "양반다리 발").toBeLessThan(1.5);
  });

  it("두 발로 선 자세는 낮은 발로 딛고 뜬 발만 내린다", () => {
    const written = convertWebtoonPresetToVrmPoseBones(preset("action-sword-slash"), vrm);
    show(written);
    expect(heights(["rightFoot"])[0]).toBeGreaterThan(5);
    const fitted = wear("action-sword-slash");
    for (const height of heights(["leftFoot", "rightFoot"])) expect(height).toBeLessThan(0.5);
    for (const bone of ["leftUpperLeg", "leftLowerLeg", "leftFoot"] as const) expect(fitted[bone], bone).toEqual(written[bone]);
  });

  it("잠근 팔과 다리는 몸에 맞추느라 움직이지 않는다", () => {
    const arm = ["rightUpperArm", "rightLowerArm", "rightHand"] as const;
    const leg = ["leftUpperLeg", "leftLowerLeg", "leftFoot"] as const;
    const written = convertWebtoonPresetToVrmPoseBones(preset("action-hero-landing"), vrm);
    const fitted = wear("action-hero-landing", [arm[1], leg[0]]);
    for (const bone of [...arm, ...leg]) expect(fitted[bone], bone).toEqual(written[bone]);
    expect(fitted.leftUpperArm).not.toEqual(written.leftUpperArm);
  });
});

describe("웹툰 포즈 → VRM 휴머노이드 본", () => {
  it("인형의 골반은 hips로, 몸통과 다리는 적힌 각도 그대로 옮긴다", () => {
    const bones = convertWebtoonPresetToVrmPoseBones(preset("action-hero-landing"));
    expect(bones.hips?.rotation?.map(MathUtils.radToDeg)).toEqual([35, 0, 0].map((degrees) => expect.closeTo(degrees, 3)));
    expect(bones.leftLowerLeg?.rotation?.map(MathUtils.radToDeg)).toEqual([109, 0, 0].map((degrees) => expect.closeTo(degrees, 3)));
    expect(bones).not.toHaveProperty("pelvis");
  });

  it("표에 없는 프리셋도 팔을 내린 자세로 읽고, 모르는 관절명은 버린다", () => {
    const bones = convertWebtoonPresetToVrmPoseBones({
      ...preset("daily-standing-casual"), id: "test",
      jointRotations: [
        { joint: "head", rotationEulerDeg: [10, 0, 0] },
        { joint: "not-a-vrm-bone", rotationEulerDeg: [10, 20, 30] },
      ],
    });
    expect(bones.head?.rotation?.[0]).toBeCloseTo(MathUtils.degToRad(10), 5);
    expect(bones).not.toHaveProperty("not-a-vrm-bone");
    expect(bones.leftUpperArm?.rotation?.map(MathUtils.radToDeg)).toEqual([0, 0, -90].map((degrees) => expect.closeTo(degrees, 3)));
    expect(bones.rightUpperArm?.rotation?.map(MathUtils.radToDeg)).toEqual([0, 0, 90].map((degrees) => expect.closeTo(degrees, 3)));
  });
});
