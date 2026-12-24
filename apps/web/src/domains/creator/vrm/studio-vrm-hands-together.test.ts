/**
 * 두 손이 만나는 자세가 어깨너비 · 팔 길이 · 손 크기가 다른 캐릭터에서도 만나는지, 화면에 그려지는 살갗으로 확인한다.
 * 같은 각도를 그대로 입히면 어깨가 넓은 캐릭터는 손이 수십 cm 벌어지고, 좁은 캐릭터는 서로 뚫고 지나간다.
 */
import { VRMUtils, type VRM, type VRMHumanBoneName } from "@pixiv/three-vrm";
import { MathUtils, Raycaster, SkinnedMesh, Vector3, type Object3D } from "three";
import { afterEach, describe, expect, it } from "vitest";

import { EXTRA_POSE_PRESETS, NATURAL_IDLE_POSES } from "../studio-pose-presets";
import { sampleStudioVrmBodySurface } from "./studio-vrm-body-surface";
import { loadBundledCharacter } from "./studio-vrm-bundled-character.test-fixture";
import { mirrorStudioVrmPoseBones } from "./studio-vrm-pose-editing";
import { createStudioVrmPoseEvaluationRig } from "./studio-vrm-pose-evaluation-rig";
import { extractStudioVrmFingerRotations, findPoseById } from "./studio-vrm-poser-helpers";
import { applyPoserVisualState, POSE_PRESETS, type PoseBoneMap } from "./studio-vrm-poser-utils";
import { fitStudioVrmPresetToBody, retargetStudioVrmPresetPose } from "./studio-vrm-preset-retarget";

const PRESETS = [...POSE_PRESETS, ...NATURAL_IDLE_POSES, ...EXTRA_POSE_PRESETS];
const TOGETHER = PRESETS.filter(({ handsTogether }) => handsTogether).map(({ id }) => id);

let vrm: VRM;
afterEach(() => { VRMUtils.deepDispose(vrm.scene); });

const at = (bone: VRMHumanBoneName) => vrm.humanoid.getNormalizedBoneNode(bone)!.getWorldPosition(new Vector3());
/** 오른손목에서 왼손목까지를 손 크기로 나눈 값. */
const apart = () => {
  const size = (at("leftHand").distanceTo(at("leftMiddleProximal")) + at("rightHand").distanceTo(at("rightMiddleProximal"))) / 2;
  return at("leftHand").sub(at("rightHand")).divideScalar(size);
};
const authored = (id: string, mirrored = false): PoseBoneMap => {
  const { bones } = findPoseById(id)!;
  return retargetStudioVrmPresetPose(vrm, mirrored ? mirrorStudioVrmPoseBones(bones, "all") : bones);
};
/** 자세를 고를 때 함께 입는 손 모양. */
const fingers = (id: string) => extractStudioVrmFingerRotations(findPoseById(id)!.bones, id);
const show = (id: string, bones = authored(id)) => {
  applyPoserVisualState(vrm, { bones, fingerEdits: fingers(id) });
  vrm.scene.updateMatrixWorld(true);
};
const wear = (id: string, options: { mirrored?: boolean; lockedBones?: readonly string[] } = {}) => {
  const bones = fitStudioVrmPresetToBody(vrm, findPoseById(id)!, { bones: authored(id, options.mirrored), fingerEdits: fingers(id) }, options);
  show(id, bones);
  return bones;
};
/** 두 손의 살갗 사이(cm). */
const gap = () => {
  const surface = sampleStudioVrmBodySurface(vrm);
  const [left, right] = [surface.get("leftHand")!, surface.get("rightHand")!];
  return Math.min(...left.map((point) => Math.min(...right.map((other) => other.distanceTo(point))))) * 100;
};
/** 앞에서 볼 때 머리 · 몸통에 가려지는 손의 비율(%). 화면처럼 앞에서 손까지 빛을 쏘아 본다. */
const hidden = () => {
  const limbs = /Shoulder|Arm|Hand|Thumb|Index|Middle|Ring|Little|Leg|Foot|Toes/u;
  const names = new Map<Object3D, string>(Object.entries(vrm.humanoid.rawHumanBones).map(([name, bone]) => [bone.node, name]));
  const meshes: SkinnedMesh[] = [];
  vrm.scene.traverseVisible((node) => {
    if (!(node instanceof SkinnedMesh)) return;
    node.computeBoundingSphere();
    meshes.push(node);
  });
  const isTrunk = (mesh: SkinnedMesh, vertex: number) => {
    const { skinIndex, skinWeight } = mesh.geometry.attributes;
    const weights = [0, 1, 2, 3].map((slot) => skinWeight!.getComponent(vertex, slot));
    let bone: Object3D | null = mesh.skeleton.bones[skinIndex!.getComponent(vertex, weights.indexOf(Math.max(...weights)))]!;
    while (bone && !names.has(bone)) bone = bone.parent;
    return bone !== null && !limbs.test(names.get(bone)!);
  };
  const surface = sampleStudioVrmBodySurface(vrm);
  const hands = [...surface.get("leftHand")!, ...surface.get("rightHand")!];
  const covered = hands.filter(({ x, y, z }) => new Raycaster(new Vector3(x, y, 5), new Vector3(0, 0, -1), 0, 5 - z - 0.01)
    .intersectObjects(meshes, false).some(({ object, face }) => isTrunk(object as SkinnedMesh, face!.a)));
  return covered.length / hands.length * 100;
};
/** 어깨에서 손목까지의 곧은 거리를 팔 길이로 나눈 값. 1이면 끝까지 뻗은 팔이다. */
const stretch = (side: "left" | "right") => (
  at(`${side}UpperArm`).distanceTo(at(`${side}Hand`))
    / (at(`${side}UpperArm`).distanceTo(at(`${side}LowerArm`)) + at(`${side}LowerArm`).distanceTo(at(`${side}Hand`)))
);

describe.each([
  ["VRM 1.0", "sample.vrm"], ["VRM 0.x", "AliciaSolid.vrm"], ["몸이 네모나고 팔이 가는", "CoolRamen.vrm"],
  ["어깨가 넓은", "Jimmy.vrm"], ["머리가 큰", "Jennifer.vrm"], ["손이 긴", "Witch.vrm"],
])("%s 캐릭터", (_kind, file) => {
  it.each(TOGETHER.filter((id) => id !== "heart"))("%s 자세의 두 손이 만난다", async (id) => {
    vrm = await loadBundledCharacter(file);
    for (const mirrored of [false, true]) {
      wear(id, { mirrored });
      const [x, y, z] = findPoseById(id)!.handsTogether!.apart;
      const off = apart().distanceTo(new Vector3(x, mirrored ? -y : y, mirrored ? -z : z));
      // 팔을 다 뻗어도 모자라는 캐릭터는 닿는 데까지만 모인다.
      const short = stretch("left") > 0.9 && stretch("right") > 0.9;
      if (!short) expect(off, `${mirrored ? "반전 " : ""}손목 자리`).toBeLessThan(0.12);
      expect(gap(), `${mirrored ? "반전 " : ""}살갗 사이`).toBeLessThan(short ? 5 : 2.5);
      // 앞에 모은 손은 앞에, 뒷짐 진 손은 뒤에 있다.
      const behind = id === "xp_hands_behind";
      for (const hand of ["leftHand", "rightHand"] as const) expect(at(hand).z < at("hips").z, `${hand} 뒤쪽`).toBe(behind);
    }
  });
});

/** 발은 발바닥에 맞춰 따로 돌므로, 손을 맞추는 일이 건드린 관절이 있는지는 발을 빼고 본다. */
const exceptFeet = (bones: PoseBoneMap): PoseBoneMap => ({ ...bones, leftFoot: undefined, rightFoot: undefined });

it("프리셋을 만든 캐릭터에서는 적어 둔 자세 그대로다", async () => {
  vrm = await loadBundledCharacter("sample.vrm");
  for (const id of TOGETHER) for (const mirrored of [false, true]) {
    const bones = authored(id, mirrored);
    const { handsTogether } = findPoseById(id)!;
    expect(exceptFeet(fitStudioVrmPresetToBody(vrm, { handsTogether }, { bones }, { mirrored })), id).toEqual(exceptFeet(bones));
  }
});

it("두 손이 만나는 프리셋을 빠뜨리지 않는다", async () => {
  vrm = await loadBundledCharacter("sample.vrm");
  const touching = PRESETS.filter(({ id }) => { show(id); return gap() < 2; }).map(({ id }) => id);
  // 자기를 안는 손은 반대쪽 팔에, 폰을 보는 손은 폰에 닿는다. 서로 만나는 자세가 아니다.
  expect(touching.filter((id) => !["xp_hug_self", "xp_phone_look"].includes(id)).sort()).toEqual([...TOGETHER].sort());
});

it("몸을 돌려 두었어도 앞을 볼 때와 같은 자세다", async () => {
  vrm = await loadBundledCharacter("AliciaSolid.vrm");
  const front = wear("pray");
  vrm.scene.rotation.y += MathUtils.degToRad(120);
  vrm.scene.position.set(0.4, 0.1, -0.3);
  vrm.scene.updateMatrixWorld(true);
  const turned = fitStudioVrmPresetToBody(vrm, findPoseById("pray")!, { bones: authored("pray") });
  for (const [name, bone] of Object.entries(front)) {
    expect(turned[name as VRMHumanBoneName]?.rotation?.map((angle) => angle.toFixed(4)), name).toEqual(bone.rotation?.map((angle) => angle.toFixed(4)));
  }
});

describe("얼굴이 크거나 몸이 둥근 캐릭터", () => {
  it.each(["Astronaut.vrm", "Jennifer.vrm"])("%s의 모은 손은 얼굴 속에 묻히지 않고 앞에 놓인다", async (file) => {
    vrm = await loadBundledCharacter(file);
    show("shy2");
    expect(hidden(), "적어 둔 각도 그대로").toBeGreaterThan(30);
    wear("shy2");
    expect(hidden()).toBeLessThan(file === "Astronaut.vrm" ? 40 : 5);
    expect(gap()).toBeLessThan(1);
  });

  it("머리 위에서 만나는 손이 머리에 가려질 캐릭터는 적어 둔 자세로 둔다", async () => {
    vrm = await loadBundledCharacter("Witch.vrm");
    const bones = authored("heart");
    expect(exceptFeet(fitStudioVrmPresetToBody(vrm, findPoseById("heart")!, { bones }))).toEqual(exceptFeet(bones));
  });

  it("머리 위로 팔이 닿는 캐릭터는 하트에서도 손끝이 만난다", async () => {
    vrm = await loadBundledCharacter("Seed_san.vrm");
    show("heart");
    expect(gap()).toBeGreaterThan(3);
    wear("heart");
    expect(gap()).toBeLessThan(2);
  });
});

it("한쪽 팔이라도 잠갔으면 모으지 않는다", async () => {
  vrm = await loadBundledCharacter("CoolRamen.vrm");
  for (const lockedBones of [["leftUpperArm"], ["rightHand"]]) {
    const bones = authored("pray");
    expect(exceptFeet(fitStudioVrmPresetToBody(vrm, findPoseById("pray")!, { bones }, { lockedBones }))).toEqual(exceptFeet(bones));
  }
});

it("손가락 뼈가 없는 캐릭터는 아래팔 길이로 손 크기를 어림해 모은다", async () => {
  vrm = await loadBundledCharacter("Jimmy.vrm");
  const { humanoid } = vrm;
  const every = humanoid.getNormalizedBoneNode.bind(humanoid);
  humanoid.getNormalizedBoneNode = (name) => (/Metacarpal|Proximal|Intermediate|Distal/u.test(name) ? null : every(name));
  wear("pray");
  const forearm = at("leftLowerArm").distanceTo(at("leftHand"));
  expect(at("leftHand").distanceTo(at("rightHand")) / forearm).toBeCloseTo(0.53 * 0.35, 2);
});

it("그려진 몸이 없어도 뼈대만으로 모으고, 캐릭터가 없으면 그대로 돌려준다", async () => {
  vrm = createStudioVrmPoseEvaluationRig(await loadBundledCharacter("Jimmy.vrm"));
  wear("pray");
  expect(apart().distanceTo(new Vector3(0.53, 0, 0))).toBeLessThan(0.12);
  const bones = authored("pray");
  expect(fitStudioVrmPresetToBody(null, findPoseById("pray")!, { bones })).toBe(bones);
});
