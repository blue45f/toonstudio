/**
 * 턱을 괴거나 경례하거나 가슴에 손을 얹는 자세에서 손이 어느 캐릭터든 그 자리에 닿는지, 화면에 그려지는 살갗으로 확인한다.
 * 같은 각도를 그대로 입히면 머리 크기와 팔 길이가 달라 손이 얼굴 앞에 뜨거나 얼굴 속에 묻힌다.
 */
import { VRMUtils, type VRM, type VRMHumanBoneName } from "@pixiv/three-vrm";
import { MathUtils, Raycaster, Vector3, type SkinnedMesh } from "three";
import { afterEach, describe, expect, it } from "vitest";

import { EXTRA_POSE_PRESETS, NATURAL_IDLE_POSES } from "../studio-pose-presets";
import { findStudioVrmBodySpotInPose, type StudioVrmBodySpot } from "./studio-vrm-body-spots";
import { loadBundledCharacter } from "./studio-vrm-bundled-character.test-fixture";
import { mirrorStudioVrmPoseBones } from "./studio-vrm-pose-editing";
import { createStudioVrmPoseEvaluationRig } from "./studio-vrm-pose-evaluation-rig";
import { extractStudioVrmFingerRotations, findPoseById } from "./studio-vrm-poser-helpers";
import { applyPoserVisualState, POSE_PRESETS, type FingerRotationMap, type PoseBoneMap } from "./studio-vrm-poser-utils";
import { fitStudioVrmPresetToBody, retargetStudioVrmPresetPose } from "./studio-vrm-preset-retarget";
import { drawnSkin, handSkin, handSkinDistance, skinOwner } from "./studio-vrm-skin-distance.test-fixture";

const TOUCHING = [...POSE_PRESETS, ...NATURAL_IDLE_POSES, ...EXTRA_POSE_PRESETS].filter(({ handOnBody }) => handOnBody).map(({ id }) => id);

let vrm: VRM;
afterEach(() => { VRMUtils.deepDispose(vrm.scene); });

const at = (bone: VRMHumanBoneName) => vrm.humanoid.getNormalizedBoneNode(bone)!.getWorldPosition(new Vector3());
/** 자세를 고를 때 함께 입는 손 모양. */
const fingers = (id: string, mirrored = false): FingerRotationMap => {
  const worn = extractStudioVrmFingerRotations(findPoseById(id)!.bones, id);
  if (!mirrored) return worn;
  const bones = Object.fromEntries(Object.entries(worn).map(([bone, rotation]) => [bone, { rotation }]));
  return Object.fromEntries(Object.entries(mirrorStudioVrmPoseBones(bones, "all")).map(([bone, { rotation }]) => [bone, rotation!]));
};
const authored = (id: string, mirrored = false): PoseBoneMap => {
  const { bones } = findPoseById(id)!;
  return retargetStudioVrmPresetPose(vrm, mirrored ? mirrorStudioVrmPoseBones(bones, "all") : bones);
};
const show = (id: string, bones = authored(id), mirrored = false) => {
  applyPoserVisualState(vrm, { bones, fingerEdits: fingers(id, mirrored) });
  vrm.scene.updateMatrixWorld(true);
};
const wear = (id: string, options: { mirrored?: boolean; lockedBones?: readonly string[] } = {}) => {
  const pose = { bones: authored(id, options.mirrored), fingerEdits: fingers(id, options.mirrored) };
  const bones = fitStudioVrmPresetToBody(vrm, findPoseById(id)!, pose, options);
  show(id, bones, options.mirrored);
  return bones;
};
/** 자세가 손을 대려는 자리에서 그 손의 가장 가까운 살갗까지(cm). */
const gap = (id: string, mirrored = false) => {
  const { hand, spot } = findPoseById(id)!.handOnBody!;
  const used = (hand === "leftHand") !== mirrored ? "leftHand" : "rightHand";
  return handSkinDistance(vrm, used, findStudioVrmBodySpotInPose(vrm, vrm, spot, used)!);
};

describe.each([
  ["VRM 1.0", "sample.vrm"], ["VRM 0.x", "AliciaSolid.vrm"], ["입이 큰", "Jimmy.vrm"], ["머리가 큰", "Jennifer.vrm"],
  ["모자챙이 넓은", "Witch.vrm"], ["로봇 팔을 단", "Seed_san.vrm"],
])("%s 캐릭터", (_kind, file) => {
  it("턱은 얼굴 맨 아래에서 앞으로 나온 살갗이고, 다른 자리는 그 위에 차례로 있다", async () => {
    vrm = await loadBundledCharacter(file);
    applyPoserVisualState(vrm, { bones: {} });
    vrm.scene.updateMatrixWorld(true);
    const find = (spot: StudioVrmBodySpot) => findStudioVrmBodySpotInPose(vrm, vrm, spot, "rightHand")!;
    const [chin, mouth, brow, ear, chest] = (["chin", "mouth", "brow", "ear", "chest"] as const).map(find) as [Vector3, Vector3, Vector3, Vector3, Vector3];
    // 앞에서 쏜 빛이 처음 만나는 곳이 그 자리다.
    for (const [name, spot] of Object.entries({ chin, mouth, brow, chest })) {
      const hit = new Raycaster(new Vector3(spot.x, spot.y + 0.0005, 5), new Vector3(0, 0, -1)).intersectObjects(drawnSkin(vrm), false)[0]!;
      expect(hit.point.z - spot.z, name).toBeLessThan(name === "chest" ? 0.12 : 0.02);
    }
    // 옆에서 쏜 빛이 머리에서 처음 만나는 곳이 귀다.
    const side = new Raycaster(new Vector3(-5, ear.y, ear.z + 0.0005), new Vector3(1, 0, 0)).intersectObjects(drawnSkin(vrm), false)
      .find(({ object, face }) => skinOwner(vrm, object as SkinnedMesh)(face!.a) === "head")!;
    expect(Math.abs(side.point.x - ear.x)).toBeLessThan(0.03);
    // 턱 2cm 밑에서 앞으로는 얼굴이 끝나고 목만 남는다.
    const below = new Raycaster(new Vector3(chin.x, chin.y - 0.02, 5), new Vector3(0, 0, -1)).intersectObjects(drawnSkin(vrm), false)
      .find(({ object, face }) => skinOwner(vrm, object as SkinnedMesh)(face!.a) === "head");
    expect(below ? chin.z - below.point.z : 1).toBeGreaterThan(0.01);
    expect(chest.y).toBeLessThan(at("neck").y);
    expect(chin.y).toBeGreaterThan(at("neck").y - 0.02);
    expect(mouth.y).toBeGreaterThan(chin.y);
    expect(ear.y).toBeGreaterThan(mouth.y);
    expect(brow.y).toBeGreaterThan(ear.y);
    // 오른쪽 귀와 눈썹은 캐릭터의 오른쪽(화면의 왼쪽)에 있다.
    expect(ear.x).toBeLessThan(brow.x);
    expect(brow.x).toBeLessThan(mouth.x - 0.01);
  });

  it.each(TOUCHING)("%s 자세의 손이 제자리에 닿는다", async (id) => {
    vrm = await loadBundledCharacter(file);
    for (const mirrored of [false, true]) {
      wear(id, { mirrored });
      // 앞머리가 한쪽으로 솟은 제니퍼는 뒤집은 경례에서 손이 앞머리를 비켜 간다.
      expect(gap(id, mirrored), mirrored ? "반전" : "").toBeLessThan(file === "Jennifer.vrm" && mirrored ? 9 : 5);
    }
  });
});

it("프리셋을 만든 캐릭터에서는 적어 둔 자세 그대로다", async () => {
  vrm = await loadBundledCharacter("sample.vrm");
  for (const id of TOUCHING) {
    const bones = authored(id);
    expect(fitStudioVrmPresetToBody(vrm, findPoseById(id)!, { bones, fingerEdits: fingers(id) }), id).toBe(bones);
    show(id);
    expect(gap(id), id).toBeLessThan(2);
  }
});

it("적어 둔 각도만으로는 머리가 큰 캐릭터의 손이 얼굴에 닿지 않는다", async () => {
  vrm = await loadBundledCharacter("Astronaut.vrm");
  for (const id of ["thinking", "xp_blush_cover", "phone"]) {
    show(id);
    expect(gap(id), id).toBeGreaterThan(6);
    wear(id);
    expect(gap(id), id).toBeLessThan(id === "xp_blush_cover" ? 8 : 3);
  }
});

/** 앞에서 볼 때 몸통이나 머리에 가려지는 손의 비율(%). 앞에서 손의 점까지 빛을 쏘아 본다. */
const hidden = (hand: "leftHand" | "rightHand") => {
  const limbs = /Shoulder|Arm|Hand|Thumb|Index|Middle|Ring|Little|Leg|Foot|Toes/u;
  const meshes = drawnSkin(vrm);
  const every = handSkin(vrm, hand);
  const points = every.filter((_, index) => index % Math.ceil(every.length / 60) === 0);
  const covered = points.filter(({ x, y, z }) => new Raycaster(new Vector3(x, y, 5), new Vector3(0, 0, -1), 0, 5 - z - 0.005)
    .intersectObjects(meshes, false).some(({ object, face }) => !limbs.test(skinOwner(vrm, object as SkinnedMesh)(face!.a))));
  return covered.length / points.length * 100;
};

describe("몸이 두꺼운 캐릭터", () => {
  it.each([["Witch.vrm", "xp_hold_heart"], ["CoolRamen.vrm", "thinking"], ["Teddy.vrm", "xp_hold_heart"]])("%s의 %s 자세에서 손이 몸속에 묻히지 않는다", async (file, id) => {
    vrm = await loadBundledCharacter(file);
    wear(id);
    expect(hidden(findPoseById(id)!.handOnBody!.hand)).toBeLessThan(25);
    expect(gap(id)).toBeLessThan(9);
  });

  it("귀에 댄 손은 옷깃 속에 있어도 귀에서 떼지 않는다", async () => {
    vrm = await loadBundledCharacter("Nightmare.vrm");
    wear("phone");
    expect(gap("phone")).toBeLessThan(5);
  });

  it("고개를 숙여 얼굴이 가슴 앞에 와도 손은 가슴에 댄다", async () => {
    vrm = await loadBundledCharacter("Jimmy.vrm");
    const bow = { rotation: [MathUtils.degToRad(55), 0, 0] as const };
    const { bones, handOnBody } = findPoseById("xp_hold_heart")!;
    const bowed = retargetStudioVrmPresetPose(vrm, { ...bones, neck: bow, head: bow } as PoseBoneMap);
    show("xp_hold_heart", fitStudioVrmPresetToBody(vrm, { handOnBody }, { bones: bowed }));
    expect(gap("xp_hold_heart")).toBeLessThan(4);
  });
});

describe("몸의 자리", () => {
  const editHead = (edit: (x: number) => number) => {
    for (const mesh of drawnSkin(vrm)) {
      const owner = skinOwner(vrm, mesh);
      const position = mesh.geometry.attributes.position!;
      for (let vertex = 0; vertex < position.count; vertex += 1) if (owner(vertex) === "head") position.setX(vertex, edit(position.getX(vertex)));
    }
  };
  const find = (spot: StudioVrmBodySpot, hand: "leftHand" | "rightHand") => findStudioVrmBodySpotInPose(vrm, vrm, spot, hand)!.clone();

  it("한가운데 꼭짓점이 딱 0에 놓인 좌우 대칭 얼굴에서도 턱을 찾는다", async () => {
    vrm = await loadBundledCharacter("Seed_san.vrm");
    applyPoserVisualState(vrm, { bones: {} });
    const chin = find("chin", "rightHand");
    editHead((x) => (Math.abs(x) < 0.02 ? 0 : x));
    expect(find("chin", "rightHand").distanceTo(chin)).toBeLessThan(0.02);
  });

  it("귀는 대는 손과 같은 쪽에서 찾는다", async () => {
    vrm = await loadBundledCharacter("Jimmy.vrm");
    applyPoserVisualState(vrm, { bones: {} });
    const [left, right] = [find("ear", "leftHand").x, find("ear", "rightHand").x];
    expect(left).toBeGreaterThan(0.1);
    expect(right).toBeLessThan(-0.1);
    // 원본 정점은 화면과 좌우가 반대다(VRM 0.x). 화면 왼쪽 반만 넓힌다.
    editHead((x) => (x < 0 ? x * 1.5 : x));
    expect(find("ear", "leftHand").x).toBeCloseTo(left * 1.5, 2);
    expect(find("ear", "rightHand").x).toBeCloseTo(right, 2);
  });
});

it("턱을 괸 손은 손가락을 굽히고, 경례하는 손은 편다", async () => {
  vrm = await loadBundledCharacter("sample.vrm");
  /** 손목에서 가운뎃손가락 끝마디까지의 곧은 거리를 손을 편 길이로 나눈 값. */
  const straightness = (id: string) => {
    show(id);
    const joints = ["rightHand", "rightMiddleProximal", "rightMiddleIntermediate", "rightMiddleDistal"] as const;
    const length = joints.slice(1).reduce((sum, joint, index) => sum + at(joint).distanceTo(at(joints[index]!)), 0);
    return at("rightHand").distanceTo(at("rightMiddleDistal")) / length;
  };
  for (const id of ["thinking", "think", "xp_chin_rest", "xp_think_chin", "phone"]) expect(straightness(id), id).toBeLessThan(0.97);
  for (const id of ["salute", "xp_salutation"]) expect(straightness(id), id).toBeGreaterThan(0.985);
});

it("손가락을 몸과 함께 적어 준 자세도 그 손 모양으로 잰다", async () => {
  vrm = await loadBundledCharacter("Nightmare.vrm");
  const bones = authored("xp_think_chin");
  const preset = findPoseById("xp_think_chin")!;
  expect(fitStudioVrmPresetToBody(vrm, preset, { bones })).toEqual(fitStudioVrmPresetToBody(vrm, preset, { bones, fingerEdits: fingers("xp_think_chin") }));
});

it("몸을 돌려 두었어도 앞을 볼 때와 같은 자세다", async () => {
  vrm = await loadBundledCharacter("AliciaSolid.vrm");
  const front = wear("thinking");
  vrm.scene.rotation.y += MathUtils.degToRad(120);
  vrm.scene.position.set(0.4, 0.1, -0.3);
  vrm.scene.updateMatrixWorld(true);
  const turned = fitStudioVrmPresetToBody(vrm, findPoseById("thinking")!, { bones: authored("thinking"), fingerEdits: fingers("thinking") });
  for (const [name, bone] of Object.entries(front)) {
    expect(turned[name as VRMHumanBoneName]?.rotation?.map((angle) => angle.toFixed(3)), name).toEqual(bone.rotation?.map((angle) => angle.toFixed(3)));
  }
});

it("대는 팔을 잠갔으면 그대로 두고, 반대쪽 팔만 잠갔으면 댄다", async () => {
  vrm = await loadBundledCharacter("Jennifer.vrm");
  const fit = (lockedBones: readonly string[], mirrored = false) => {
    const bones = authored("xp_chin_rest", mirrored);
    return fitStudioVrmPresetToBody(vrm, findPoseById("xp_chin_rest")!, { bones }, { lockedBones, mirrored }) === bones;
  };
  expect(fit(["rightLowerArm"])).toBe(true);
  expect(fit(["leftHand"])).toBe(false);
  expect(fit(["leftHand"], true)).toBe(true);
  expect(fit(["rightHand"], true)).toBe(false);
});

it("그려진 몸이 없거나 캐릭터가 없으면 적어 둔 자세를 돌려준다", async () => {
  vrm = createStudioVrmPoseEvaluationRig(await loadBundledCharacter("Jennifer.vrm"));
  for (const id of TOUCHING) {
    const bones = authored(id);
    expect(fitStudioVrmPresetToBody(vrm, findPoseById(id)!, { bones }), id).toBe(bones);
    expect(fitStudioVrmPresetToBody(null, findPoseById(id)!, { bones }), id).toBe(bones);
  }
});
