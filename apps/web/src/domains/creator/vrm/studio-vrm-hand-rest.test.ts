/**
 * 팔짱을 끼거나 가슴 · 무릎 · 머리에 손을 얹는 자세에서 손이 어느 캐릭터든 살갗 위에 놓이는지, 화면에 그려지는 살갗으로 확인한다.
 * 같은 각도를 그대로 입히면 몸이 두꺼운 캐릭터는 손이 살을 뚫고, 가는 캐릭터는 손이 뜬다.
 */
import { VRMUtils, type VRM, type VRMHumanBoneName } from "@pixiv/three-vrm";
import { BufferAttribute, Group, Vector3 } from "three";
import { afterEach, describe, expect, it } from "vitest";

import { getWebtoonPosePresetById } from "../scene-3d/studio-3d-advanced-poses-library";
import { findStudioVrmBodySpotInPose } from "./studio-vrm-body-spots";
import { loadBundledCharacter } from "./studio-vrm-bundled-character.test-fixture";
import { createRestingHand, createStudioVrmHandPose } from "./studio-vrm-hand-poses";
import { restStudioVrmHands } from "./studio-vrm-hand-rest";
import { mirrorStudioVrmPoseBones } from "./studio-vrm-pose-editing";
import { createStudioVrmPoseEvaluationRig } from "./studio-vrm-pose-evaluation-rig";
import { extractStudioVrmFingerRotations, findPoseById } from "./studio-vrm-poser-helpers";
import { applyPoserVisualState, estimateVrmPalmNormal, type FingerRotationMap, type PoseBoneMap } from "./studio-vrm-poser-utils";
import { fitStudioVrmPresetToBody, retargetStudioVrmPresetPose } from "./studio-vrm-preset-retarget";
import { seatStudioVrmHands } from "./studio-vrm-seated-hands";
import { drawnSkin, handSunkInto, skinOwner } from "./studio-vrm-skin-distance.test-fixture";
import { convertWebtoonPresetToVrmPoseBones, fitWebtoonPoseToStudioVrm } from "./studio-vrm-webtoon-preset-adapter";

const HANDS = ["leftHand", "rightHand"] as const;
const TORSO = /^(?:hips|spine|chest|upperChest|neck)$/u;
const LEFT_LEG = /^left(?:Upper|Lower)Leg$/u;
const otherArm = (hand: (typeof HANDS)[number]) => (
  hand === "leftHand" ? /^right(?:Shoulder|UpperArm|LowerArm)$/u : /^left(?:Shoulder|UpperArm|LowerArm)$/u
);
/** 손이 살갗에 놓였다고 보는 한계(cm). 이보다 깊이 들어가지도, 멀리 뜨지도 않는다. */
const ON_SKIN = 1.1;

let vrm: VRM;
afterEach(() => { VRMUtils.deepDispose(vrm.scene); });

const at = (bone: VRMHumanBoneName) => vrm.humanoid.getNormalizedBoneNode(bone)!.getWorldPosition(new Vector3());
const show = (bones: PoseBoneMap, fingerEdits?: FingerRotationMap) => {
  applyPoserVisualState(vrm, { bones, fingerEdits });
  vrm.scene.updateMatrixWorld(true);
  return bones;
};
const authored = (id: string, mirrored = false): PoseBoneMap => {
  const webtoon = getWebtoonPosePresetById(id);
  if (webtoon) return convertWebtoonPresetToVrmPoseBones(webtoon, vrm);
  const { bones } = findPoseById(id)!;
  return retargetStudioVrmPresetPose(vrm, mirrored ? mirrorStudioVrmPoseBones(bones, "all") : bones);
};
/** 앱이 입히는 길로 자세를 고른다. 프리셋은 손가락 모양을 따로 뽑아 함께 입힌다. */
const wear = (id: string, { mirrored = false, lockedBones = [] }: { mirrored?: boolean; lockedBones?: readonly string[] } = {}) => {
  const bones = authored(id, mirrored);
  const webtoon = getWebtoonPosePresetById(id);
  if (webtoon) return show(fitWebtoonPoseToStudioVrm(vrm, webtoon, { bones }, lockedBones));
  const fingerEdits = extractStudioVrmFingerRotations(bones, id);
  return show(fitStudioVrmPresetToBody(vrm, findPoseById(id)!, { bones, fingerEdits }, { lockedBones, mirrored }), fingerEdits);
};

it("지후가 의자에 앉으면 뒤집은 자세에서도 손목을 꺾지 않고 양손을 무릎에 얹는다", async () => {
  vrm = await loadBundledCharacter("toonstudio-hero-v1/academy-male.vrm");
  const preset = findPoseById("xp_chair_sit")!;
  const fingerEdits = { ...createRestingHand("left"), ...createRestingHand("right") };
  const before = structuredClone(fingerEdits);
  for (const mirrored of [false, true]) {
    const bones = authored(preset.id, mirrored);
    show(fitStudioVrmPresetToBody(vrm, preset, { bones, fingerEdits }, { mirrored }), fingerEdits);
    for (const side of ["left", "right"] as const) {
      const hand = `${side}Hand` as const;
      const leg = side === "left" ? LEFT_LEG : /^right(?:Upper|Lower)Leg$/u;
      expect(Math.abs(handSunkInto(vrm, hand, leg))).toBeLessThan(0.8);
      expect(estimateVrmPalmNormal(vrm, side)?.y).toBeLessThan(-0.8);
      const wrist = at(hand), middle = at(`${side}MiddleProximal`), knee = at(`${side}LowerLeg`);
      expect(Math.hypot(middle.x - knee.x, middle.z - knee.z)).toBeLessThan(0.05);
      expect(middle.sub(wrist).angleTo(wrist.clone().sub(at(`${side}LowerArm`)))).toBeLessThan(0.65);
    }
  }
  expect(fingerEdits).toEqual(before);
}, 30_000);

it("착석 보정은 잠근 팔과 주먹을 유지하고 소품을 들었거나 뼈대가 없으면 생략한다", async () => {
  vrm = await loadBundledCharacter("toonstudio-hero-v1/academy-male.vrm");
  const bones = authored("xp_chair_sit");
  const fingers = { ...createRestingHand("left"), ...createStudioVrmHandPose("right", "fist") };
  const before = structuredClone(fingers);
  const placed = seatStudioVrmHands(vrm, bones, fingers, ["leftLowerArm"]);
  for (const name of ["leftUpperArm", "leftLowerArm", "leftHand", "hips", "spine", "rightUpperLeg"] as const) {
    expect(placed[name]).toBe(bones[name]);
  }
  expect(placed.rightHand).not.toBe(bones.rightHand);
  expect(fingers).toEqual(before);
  const cup = new Group();
  cup.name = "prop:cup";
  vrm.scene.add(cup);
  expect(seatStudioVrmHands(vrm, bones, fingers, [])).toBe(bones);
  expect(seatStudioVrmHands(undefined, bones, fingers, [])).toBe(bones);
});

// 옷이 헐렁한 · 소매가 부푼 · 교복 · 어깨가 넓은 캐릭터를 두 VRM 규격에서 고루 본다.
describe.each([
  "sample.vrm", "AliciaSolid.vrm", "Sendagaya_Shibu.vrm", "toonstudio-hero-v1/romance-female.vrm", "toonstudio-hero-v1/academy-male.vrm",
  "toonstudio-hero-v1/rofan-duke.vrm",
])("%s", (file) => {
  it.each(["arrogant", "crossArms"])("팔짱(%s)을 낀 두 손이 반대쪽 팔에 놓이고 몸을 뚫지 않는다", async (id) => {
    vrm = await loadBundledCharacter(file);
    for (const mirrored of [false, true]) {
      wear(id, { mirrored });
      for (const hand of HANDS) {
        expect(Math.abs(handSunkInto(vrm, hand, otherArm(hand))), `${hand} 팔 ${mirrored}`).toBeLessThan(ON_SKIN);
        expect(handSunkInto(vrm, hand, TORSO), `${hand} 몸 ${mirrored}`).toBeLessThan(ON_SKIN);
      }
    }
  });

  it("기사의 맹세는 오른손을 가슴에, 왼손을 세운 무릎에 얹는다", async () => {
    vrm = await loadBundledCharacter(file);
    wear("dramatic-knight-oath");
    expect(Math.abs(handSunkInto(vrm, "rightHand", TORSO)), "가슴").toBeLessThan(ON_SKIN);
    expect(Math.abs(handSunkInto(vrm, "leftHand", LEFT_LEG)), "무릎").toBeLessThan(ON_SKIN);
    // 왼손은 무릎 위에서 앞으로 넘어간다. 손목은 무릎보다 높고, 손가락 뿌리는 무릎보다 앞이다.
    expect(at("leftHand").y).toBeGreaterThan(at("leftLowerLeg").y);
    expect(at("leftMiddleProximal").z).toBeGreaterThan(at("leftLowerLeg").z);
  });

  it("책상에 엎드리면 두 손이 머리에 닿는다", async () => {
    vrm = await loadBundledCharacter(file);
    wear("sitting-desk-slump");
    for (const hand of HANDS) expect(Math.abs(handSunkInto(vrm, hand, /^(?:head|leftEye|rightEye|jaw)$/u)), hand).toBeLessThan(ON_SKIN);
  });
});

it("이미 살갗에 놓인 손은 옮기지 않는다", async () => {
  vrm = await loadBundledCharacter("toonstudio-hero-v1/romance-female.vrm");
  const written = authored("dramatic-knight-oath");
  const worn = wear("dramatic-knight-oath");
  // 가슴에 얹은 오른손은 적힌 자세에서 이미 닿아 있다. 어깨너비에 맞춰 옆으로 옮긴 만큼만 다르다.
  show(written);
  const before = at("rightHand");
  show(worn);
  expect(at("rightHand").distanceTo(before)).toBeLessThan(0.03);
  expect(restStudioVrmHands(vrm, { bones: worn }, [{ hand: "rightHand", on: "chest" }, { hand: "leftHand", on: "knee" }])).toBe(worn);
});

it.each([
  "sample.vrm", "AliciaSolid.vrm", "toonstudio-hero-v1/rofan-duke.vrm",
])("%s: 팔짱을 맞추어도 두 팔이 서로를 타고 떠오르지 않는다", async (file) => {
  vrm = await loadBundledCharacter(file);
  for (const id of ["arrogant", "crossArms"]) {
    show(authored(id));
    const before = HANDS.map(at);
    wear(id);
    HANDS.forEach((hand, index) => expect(at(hand).distanceTo(before[index]!), `${id} ${hand}`).toBeLessThan(0.075));
  }
});

it("잠근 팔은 옮기지 않고, 잠근 팔에 얹으러 가지도 않는다", async () => {
  vrm = await loadBundledCharacter("AliciaSolid.vrm");
  const crossed = authored("crossArms");
  for (const bone of ["leftLowerArm", "rightHand"]) {
    // 발은 발바닥에 맞춰 따로 돈다.
    expect({ ...fitStudioVrmPresetToBody(vrm, findPoseById("crossArms")!, { bones: crossed }, { lockedBones: [bone] }), leftFoot: null, rightFoot: null }, bone)
      .toEqual({ ...crossed, leftFoot: null, rightFoot: null });
  }
  const arm = ["leftUpperArm", "leftLowerArm", "leftHand"] as const;
  const written = authored("dramatic-knight-oath");
  const worn = wear("dramatic-knight-oath", { lockedBones: [arm[1]] });
  for (const bone of arm) expect(worn[bone], bone).toEqual(written[bone]);
  expect(Math.abs(handSunkInto(vrm, "rightHand", TORSO))).toBeLessThan(ON_SKIN);
});

it("그려진 몸이 없거나 캐릭터가 없으면 받은 자세를 돌려준다", async () => {
  vrm = createStudioVrmPoseEvaluationRig(await loadBundledCharacter("sample.vrm"));
  const bones = authored("crossArms");
  expect(fitStudioVrmPresetToBody(vrm, findPoseById("crossArms")!, { bones })).toBe(bones);
  expect(fitStudioVrmPresetToBody(null, findPoseById("crossArms")!, { bones })).toBe(bones);
});

it("머리가 가슴 앞을 덮은 캐릭터도 등이 아니라 그 아래 앞가슴에 손을 댄다", async () => {
  vrm = await loadBundledCharacter("sample.vrm");
  show({});
  const chest = findStudioVrmBodySpotInPose(vrm, vrm, "chest", "leftHand")!.clone();
  const behind = at("chest").z;
  expect(chest.z).toBeGreaterThan(behind);
  // 가슴 자리와 그 아래 3cm까지의 앞가슴을 머리에 딸린 살로 바꾼다.
  const place = new Vector3();
  for (const mesh of drawnSkin(vrm)) {
    const owner = skinOwner(vrm, mesh);
    const head = mesh.skeleton.bones.findIndex((bone) => bone === vrm.humanoid.getRawBoneNode("head"));
    const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
    if (head < 0) continue;
    const covered = Array.from({ length: position!.count }, (_, vertex) => vertex).filter((vertex) => {
      mesh.getVertexPosition(vertex, place).applyMatrix4(mesh.matrixWorld);
      return TORSO.test(owner(vertex)) && place.z > behind && place.y > chest.y - 0.03;
    });
    for (const vertex of covered) {
      (skinIndex as BufferAttribute).setXYZW(vertex, head, 0, 0, 0);
      (skinWeight as BufferAttribute).setXYZW(vertex, 1, 0, 0, 0);
    }
  }
  const lower = findStudioVrmBodySpotInPose(vrm, vrm, "chest", "leftHand")!;
  expect(lower.z).toBeGreaterThan(behind);
  expect(lower.y).toBeLessThan(chest.y);
  expect(lower.y).toBeGreaterThan(chest.y - 0.15);
});
