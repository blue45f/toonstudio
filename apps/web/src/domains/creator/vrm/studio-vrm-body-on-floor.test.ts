/**
 * 바닥에 앉고 꿇고 눕는 자세가 캐릭터마다 다른 몸에서도 몸과 두 발로 바닥에 닿는지 확인한다.
 * 같은 각도를 그대로 입히면 다리 길이에 따라 엉덩이나 발이 뜨고, 팔이 긴 캐릭터는 손끝으로, 머리가 큰 캐릭터는 뒤통수로 선다.
 */
import { VRMUtils, type VRM, type VRMHumanBoneName } from "@pixiv/three-vrm";
import { MathUtils, Quaternion, Vector3 } from "three";
import { afterEach, describe, expect, it } from "vitest";

import { createAuthoringPoseVrm } from "../character-platform/runtime/__fixtures__/character-authoring-vrm";
import { restStudioVrmBodyOnFloor } from "./studio-vrm-body-on-floor";
import { loadBundledCharacter, lowestShownHeight } from "./studio-vrm-bundled-character.test-fixture";
import { measureStudioVrmPoseBalance } from "./studio-vrm-pose-balance-sample";
import { mirrorStudioVrmPoseBones } from "./studio-vrm-pose-editing";
import { studioVrmPoseHeightOnFloor } from "./studio-vrm-pose-floor";
import { findPoseById } from "./studio-vrm-poser-helpers";
import { applyBodyScale, applyPoserVisualState, type FingerRotationMap, type PoseBoneMap } from "./studio-vrm-poser-utils";
import { retargetStudioVrmPresetPose } from "./studio-vrm-preset-retarget";

const SEATED = ["xp_sit_floor", "xp_sad_sit", "xp_meditate"];
const KNEELING = ["xp_kneel", "xp_kneel_pray", "xp_propose_kneel"];
const SQUATTING = ["crouch", "xp_crouch"];
const ON_FLOOR = [...SEATED, ...KNEELING, "xp_lying_down"];
/** 두 발과 손 · 머리를 뺀 몸. 다리가 짧은 캐릭터는 무릎 대신 엉덩이나 허벅지가 먼저 닿는다. */
const BODY: readonly VRMHumanBoneName[] = ["hips", "spine", "chest", "leftUpperLeg", "rightUpperLeg", "leftLowerLeg", "rightLowerLeg"];
const FEET = ["leftFoot", "rightFoot"] as const;
const HANDS = ["leftHand", "rightHand"] as const;

let vrm: VRM;
afterEach(() => { VRMUtils.deepDispose(vrm.scene); });

const at = (bone: VRMHumanBoneName) => vrm.humanoid.getNormalizedBoneNode(bone)!.getWorldPosition(new Vector3()).multiplyScalar(100);
const facing = (bone: VRMHumanBoneName) => vrm.humanoid.getNormalizedBoneNode(bone)!.getWorldQuaternion(new Quaternion());

function presetBones(id: string, mirror = false): PoseBoneMap {
  const { bones } = findPoseById(id)!;
  return retargetStudioVrmPresetPose(vrm, mirror ? mirrorStudioVrmPoseBones(bones, "all") : bones);
}

/** 자세를 캐릭터의 몸으로 재서 바닥에 놓는다. */
function show(bones: PoseBoneMap, fingerEdits: FingerRotationMap = {}): void {
  applyPoserVisualState(vrm, { bones, fingerEdits, yOffset: studioVrmPoseHeightOnFloor(vrm, { bones, fingerEdits }) });
}

function rest(id: string, { mirror = false, locked = [] }: { mirror?: boolean; locked?: readonly string[] } = {}): PoseBoneMap {
  const bones = presetBones(id, mirror);
  const rested = findPoseById(id)!.bodyOnFloor ? restStudioVrmBodyOnFloor(vrm, { bones }, locked) : bones;
  show(rested);
  return rested;
}

/** 부위들에서 가장 낮은 점의 높이(cm). 정점이 묶이지 않은 부위는 뺀다. */
function heightOf(parts: readonly VRMHumanBoneName[]): number {
  return Math.min(...parts.flatMap((part) => {
    try { return [lowestShownHeight(vrm, part) * 100]; } catch { return []; }
  }));
}

describe.each([["VRM 1.0", "sample.vrm"], ["VRM 0.x", "AliciaSolid.vrm"], ["머리와 발이 큰", "Teddy.vrm"]])("%s 캐릭터", (_kind, file) => {
  it.each([["그대로의", { height: 1, width: 1 }], ["키가 크고 좁은", { height: 1.3, width: 0.85 }]])("%s 몸으로 앉고 꿇고 누우면 몸과 두 발이 함께 바닥에 닿는다", async (_body, scale) => {
    vrm = await loadBundledCharacter(file);
    applyBodyScale(vrm, scale);
    const off: string[] = [];
    for (const id of ON_FLOOR) for (const mirror of [false, true]) {
      rest(id, { mirror });
      const name = `${id}${mirror ? "(반전)" : ""}`;
      if (Math.abs(heightOf(BODY)) > 1.5) off.push(`${name} 몸 ${heightOf(BODY).toFixed(1)}cm`);
      // 꿇으면 종아리가 발등보다 먼저 닿아 발이 조금 뜬다.
      const hover = id.startsWith("xp_kneel") ? 3 : 1;
      for (const foot of FEET) if (Math.abs(heightOf([foot])) > hover) off.push(`${name} ${foot} ${heightOf([foot]).toFixed(1)}cm`);
      const loose = heightOf([...HANDS, "leftLowerArm", "rightLowerArm", "head"]);
      if (loose < -0.3) off.push(`${name} 손 · 머리 ${loose.toFixed(1)}cm`);
      const { severity } = measureStudioVrmPoseBalance(vrm);
      if (severity !== "stable") off.push(`${name} ${severity}`);
    }
    expect(off).toEqual([]);
  });
});

describe.each([["VRM 1.0", "sample.vrm"], ["VRM 0.x", "AliciaSolid.vrm"]])("%s 사람 캐릭터는 이름대로의 자세가 된다", (_kind, file) => {
  it("바닥에 앉으면 엉덩이를 대고 무릎을 세우거나 다리를 엇갈려 접는다", async () => {
    vrm = await loadBundledCharacter(file);
    for (const id of SEATED) {
      rest(id);
      expect(at("leftUpperLeg").y, `${id} 골반`).toBeLessThan(13);
      expect(at("head").y, `${id} 머리`).toBeGreaterThan(at("hips").y + 30);
      for (const [side, out] of [["left", 1], ["right", -1]] as const) {
        const [knee, ankle] = [at(`${side}LowerLeg`), at(`${side}Foot`)];
        expect(knee.z, `${id} ${side} 무릎은 앞에`).toBeGreaterThan(at("hips").z + 10);
        if (id === "xp_meditate") {
          expect(knee.y, `${id} ${side} 무릎은 바닥 가까이`).toBeLessThan(18);
          expect(knee.x * out, `${id} ${side} 무릎은 바깥으로`).toBeGreaterThan(25);
          expect(ankle.x * out, `${id} ${side} 발은 반대쪽 다리 밑으로`).toBeLessThan(5);
        } else {
          expect(knee.y, `${id} ${side} 무릎을 세운다`).toBeGreaterThan(28);
          expect(ankle.z, `${id} ${side} 발은 무릎보다 앞에`).toBeGreaterThan(knee.z);
        }
      }
    }
    // 명상은 손을 무릎에 얹고, 슬픔 앉기는 두 팔로 정강이를 안는다.
    rest("xp_meditate");
    for (const side of ["left", "right"] as const) expect(at(`${side}Hand`).distanceTo(at(`${side}LowerLeg`)), side).toBeLessThan(16);
    rest("xp_sad_sit");
    expect(at("leftHand").distanceTo(at("rightHand"))).toBeLessThan(22);
    for (const side of ["left", "right"] as const) expect(at(`${side}Hand`).z, side).toBeGreaterThan(at(`${side}LowerLeg`).z - 2);
  });

  it("꿇으면 두 무릎을, 고백할 때는 한 무릎만 바닥에 댄다", async () => {
    vrm = await loadBundledCharacter(file);
    for (const id of ["xp_kneel", "xp_kneel_pray"]) {
      rest(id);
      for (const side of ["left", "right"] as const) {
        expect(at(`${side}LowerLeg`).y, `${id} ${side} 무릎`).toBeLessThan(5);
        expect(at(`${side}Foot`).z, `${id} ${side} 발은 무릎 뒤에`).toBeLessThan(at(`${side}LowerLeg`).z - 20);
      }
    }
    expect(at("leftUpperLeg").y, "무릎 기도는 몸을 세운다").toBeGreaterThan(35);
    expect(at("leftHand").distanceTo(at("rightHand")), "두 손을 모은다").toBeLessThan(12);
    expect(at("leftHand").y).toBeGreaterThan(at("spine").y + 15);
    rest("xp_kneel");
    expect(at("leftUpperLeg").y, "무릎 꿇기는 발꿈치에 앉는다").toBeLessThan(28);

    for (const [mirror, down, up] of [[false, "right", "left"], [true, "left", "right"]] as const) {
      rest("xp_propose_kneel", { mirror });
      expect(at(`${down}LowerLeg`).y, `${down} 무릎`).toBeLessThan(5);
      expect(at(`${up}LowerLeg`).y, `${up} 무릎`).toBeGreaterThan(35);
      expect(Math.hypot(at(`${up}LowerLeg`).x - at(`${up}Foot`).x, at(`${up}LowerLeg`).z - at(`${up}Foot`).z), `${up} 정강이는 곧게`).toBeLessThan(8);
    }
  });

  it("누우면 온몸이 낮고, 쪼그리면 엉덩이를 낮춘 채 두 발바닥으로 선다", async () => {
    vrm = await loadBundledCharacter(file);
    rest("xp_lying_down");
    for (const bone of ["hips", "chest", "head", "leftLowerLeg", "rightLowerLeg", "leftFoot", "rightFoot", "leftHand", "rightHand"] as const) {
      expect(at(bone).y, bone).toBeLessThan(23);
    }
    for (const id of SQUATTING) {
      rest(id);
      expect(at("leftUpperLeg").y, `${id} 골반은 무릎보다 낮다`).toBeLessThan(at("leftLowerLeg").y);
      for (const foot of FEET) expect(Math.abs(heightOf([foot])), `${id} ${foot}`).toBeLessThan(1);
      expect(heightOf(HANDS), `${id} 손`).toBeGreaterThan(20);
      expect(measureStudioVrmPoseBalance(vrm).severity, id).toBe("stable");
    }
  });
});

describe("몸이 다른 캐릭터", () => {
  it("팔이 길어도 손끝이 아니라 무릎으로 꿇는다", async () => {
    vrm = await loadBundledCharacter("Nightmare.vrm");
    show(presetBones("xp_kneel"));
    expect(heightOf(BODY), "각도만 입히면 손끝으로 선다").toBeGreaterThan(30);
    const palms = HANDS.map(facing);
    rest("xp_kneel");
    expect(Math.abs(heightOf(BODY))).toBeLessThan(0.5);
    expect(heightOf(HANDS)).toBeGreaterThan(-0.3);
    HANDS.forEach((hand, index) => {
      expect(MathUtils.radToDeg(facing(hand).angleTo(palms[index]!)), `${hand}은 향하던 쪽을 본다`).toBeLessThan(0.5);
    });
  });

  it("의자에 앉은 자세는 팔이 길어도 손끝이 아니라 두 발로 바닥을 딛고, 다리를 펴지 않는다", async () => {
    vrm = await loadBundledCharacter("Nightmare.vrm");
    show(presetBones("sit"));
    expect(heightOf(FEET), "각도만 입히면 손끝으로 버틴다").toBeGreaterThan(15);
    const leg = () => at("leftUpperLeg").y - at("leftFoot").y;
    const seat = leg();
    show(restStudioVrmBodyOnFloor(vrm, { bones: presetBones("sit") }, [], { standing: true }));
    for (const foot of FEET) expect(Math.abs(heightOf([foot])), foot).toBeLessThan(0.3);
    expect(heightOf(HANDS)).toBeGreaterThan(-0.3);
    expect(Math.abs(leg() - seat), "뜬 발만 조금 내린다").toBeLessThan(3);
  });

  it("손끝 대신 손목이 바닥을 짚어도 팔을 올리고, 주먹을 쥐면 그만큼 덜 올린다", async () => {
    vrm = await loadBundledCharacter("CoolRamen.vrm");
    rest("xp_sad_sit");
    expect(Math.abs(heightOf(["hips"])), "손목으로 버티면 엉덩이가 뜬다").toBeLessThan(0.5);
    VRMUtils.deepDispose(vrm.scene);

    vrm = await loadBundledCharacter("Nightmare.vrm");
    const bones = presetBones("xp_kneel");
    show(restStudioVrmBodyOnFloor(vrm, { bones }));
    const wrist = at("leftHand").y;
    const fingerEdits: FingerRotationMap = Object.fromEntries(["Index", "Middle", "Ring", "Little"]
      .flatMap((finger) => ["Proximal", "Intermediate"].map((joint) => [`left${finger}${joint}`, [0, 0, 1.3]])));
    show(restStudioVrmBodyOnFloor(vrm, { bones, fingerEdits }), fingerEdits);
    expect(wrist - at("leftHand").y).toBeGreaterThan(10);
    expect(Math.abs(heightOf(["leftHand"]))).toBeLessThan(0.3);
  });

  it("머리가 크면 목을 굽혀 등과 엉덩이로 눕되, 0.6라디안 넘게는 굽히지 않는다", async () => {
    vrm = await loadBundledCharacter("Witch.vrm");
    show(presetBones("xp_lying_down"));
    expect(heightOf(BODY), "각도만 입히면 뒤통수로 버틴다").toBeGreaterThan(15);
    rest("xp_lying_down");
    expect(Math.abs(heightOf(BODY))).toBeLessThan(0.5);
    expect(heightOf(["head"])).toBeGreaterThan(-0.3);
    VRMUtils.deepDispose(vrm.scene);

    vrm = await loadBundledCharacter("Astronaut.vrm");
    const neck = () => vrm.humanoid.getNormalizedBoneNode("neck")!.quaternion.clone();
    show(presetBones("xp_lying_down"));
    const before = neck();
    rest("xp_lying_down");
    expect(neck().angleTo(before)).toBeCloseTo(0.6, 2);
    expect(Math.abs(heightOf(["head"]))).toBeLessThan(0.5);
  });

  it("장화가 종아리에 묶여 있으면 장화 밑창을 엉덩이와 함께 바닥에 댄다", async () => {
    vrm = await loadBundledCharacter("BluePixie.vrm");
    rest("xp_sit_floor");
    expect(heightOf(FEET), "발에 묶인 정점이 없다").toBe(Number.POSITIVE_INFINITY);
    for (const parts of [["hips", "leftUpperLeg", "rightUpperLeg"], ["leftLowerLeg"], ["rightLowerLeg"]] as const) {
      expect(Math.abs(heightOf(parts)), parts.join()).toBeLessThan(0.5);
    }
  });
});

describe("바꾸지 않을 것", () => {
  it("잠근 팔다리와 목은 그대로 두고 나머지만 바닥에 맞춘다", async () => {
    vrm = await loadBundledCharacter("Teddy.vrm");
    const legLocked = rest("xp_sit_floor", { locked: ["leftLowerLeg"] });
    for (const bone of ["leftUpperLeg", "leftLowerLeg", "leftFoot"] as const) expect(legLocked[bone], bone).toEqual(presetBones("xp_sit_floor")[bone]);
    expect(heightOf(["leftFoot"]), "잠근 발은 뜬 채로 둔다").toBeGreaterThan(3);
    expect(Math.abs(heightOf(["rightFoot"]))).toBeLessThan(0.5);
    VRMUtils.deepDispose(vrm.scene);

    // 잠근 발이 엉덩이보다 낮으면 몸이 그 발로 버티므로 다른 발도 거기에 맞춘다.
    vrm = await loadBundledCharacter("sample.vrm");
    show(restStudioVrmBodyOnFloor(vrm, { bones: { ...presetBones("xp_sit_floor"), leftUpperLeg: { direction: { sideX: 0, y: -0.3, z: 1 } } } }, ["leftUpperLeg"]));
    expect(heightOf(["hips"])).toBeGreaterThan(20);
    for (const foot of FEET) expect(Math.abs(heightOf([foot])), foot).toBeLessThan(0.5);
    VRMUtils.deepDispose(vrm.scene);

    vrm = await loadBundledCharacter("Nightmare.vrm");
    const armLocked = rest("xp_kneel", { locked: ["rightHand"] });
    for (const bone of ["rightUpperArm", "rightLowerArm", "rightHand"] as const) expect(armLocked[bone], bone).toEqual(presetBones("xp_kneel")[bone]);
    VRMUtils.deepDispose(vrm.scene);

    vrm = await loadBundledCharacter("Witch.vrm");
    expect(rest("xp_lying_down", { locked: ["neck"] }).neck).toEqual(presetBones("xp_lying_down").neck);
  });

  it("발바닥이 향한 쪽을 지키고, 돌리고 옮겨 둔 화면의 캐릭터는 움직이지 않는다", async () => {
    vrm = await loadBundledCharacter("sample.vrm");
    vrm.scene.rotation.y += 2;
    for (const id of ON_FLOOR) {
      show(presetBones(id));
      const soles = FEET.map(facing);
      rest(id);
      FEET.forEach((foot, index) => expect(MathUtils.radToDeg(facing(foot).angleTo(soles[index]!)), `${id} ${foot}`).toBeLessThan(0.5));
      expect(Math.abs(heightOf(BODY)), id).toBeLessThan(0.5);
    }
    applyPoserVisualState(vrm, { bones: presetBones("xp_run"), yOffset: 0.4, poseTranslations: { version: 1, root: [0.3, 0, 0.2], hips: [0, 0, 0], spine: [0, 0, 0] } });
    const shown = () => {
      const matrices: number[][] = [];
      vrm.scene.traverse((node) => matrices.push(node.matrixWorld.toArray()));
      return matrices;
    };
    vrm.scene.updateMatrixWorld(true);
    const before = shown();
    restStudioVrmBodyOnFloor(vrm, { bones: presetBones("xp_sit_floor") });
    expect(shown()).toEqual(before);
  });

  it("잴 몸이 없으면 자세를 그대로 돌려준다", async () => {
    vrm = createAuthoringPoseVrm("1");
    const bones: PoseBoneMap = { hips: { rotation: [-1, 0, 0] } };
    expect(restStudioVrmBodyOnFloor(vrm, { bones })).toBe(bones);
    expect(restStudioVrmBodyOnFloor(null, { bones })).toBe(bones);

    // 몸을 숨기고 얼굴만 남기면 머리를 견줄 바닥이 없다.
    vrm = await loadBundledCharacter("sample.vrm");
    vrm.scene.traverse((node) => { if (node.name.startsWith("Body")) node.visible = false; });
    expect(restStudioVrmBodyOnFloor(vrm, { bones })).toBe(bones);
  });
});
