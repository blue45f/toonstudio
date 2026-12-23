/**
 * 실제 캐릭터의 신발 밑창 · 무릎 · 엉덩이가 바닥에 닿는 높이를 확인한다.
 * 관절 높이로 재면 서 있는 캐릭터가 떠 있다고 나오고, 발목을 바닥에 맞추면 신발이 묻힌다.
 */
import { VRMUtils, type VRM, type VRMHumanBoneName } from "@pixiv/three-vrm";
import { BoxGeometry, Group, MathUtils, Mesh, Quaternion, SkinnedMesh, Vector3 } from "three";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { EXTRA_POSE_PRESETS, NATURAL_IDLE_POSES } from "../studio-pose-presets";
import {
  lowestStudioVrmBodyHeight, lowestStudioVrmBodyHeightInPose, lowestStudioVrmBodyPointsInPose, sampleStudioVrmBodySurface,
  studioVrmSoleDrop,
} from "./studio-vrm-body-surface";
import { loadBundledCharacter } from "./studio-vrm-bundled-character.test-fixture";
import { solveStudioVrmFullBodyIk } from "./studio-vrm-full-body-ik";
import {
  applyStudioVrmGroundBalanceTranslation, planStudioVrmGroundBalance, sampleStudioVrmGroundBalance,
} from "./studio-vrm-ground-balance";
import { restoreStudioVrmBakedPose } from "./studio-vrm-pose-bake";
import { measureStudioVrmPoseBalance } from "./studio-vrm-pose-balance-sample";
import { createStudioVrmPoseEvaluationRig } from "./studio-vrm-pose-evaluation-rig";
import { EMPTY_STUDIO_VRM_POSE_TRANSLATIONS } from "./studio-vrm-pose-translations";
import { applyBodyScale, applyPoserVisualState, POSE_PRESETS } from "./studio-vrm-poser-utils";
import { retargetStudioVrmPresetPose } from "./studio-vrm-preset-retarget";
import { rebuildStudioVrmNormalizedHumanoid } from "./studio-vrm-proportion-vrm-adapter";

import type { PoseBoneMap } from "./studio-vrm-poser-utils";

const SIDES = ["left", "right"] as const;
const PRESETS = new Map([...POSE_PRESETS, ...NATURAL_IDLE_POSES, ...EXTRA_POSE_PRESETS].map((preset) => [preset.id, preset]));

/** 화면과 같은 길로 프리셋을 입힌다. lift는 몸 전체를 더 올리는 높이(m)다. */
function pose(vrm: VRM, id: string, lift = 0): void {
  const preset = PRESETS.get(id)!;
  applyPoserVisualState(vrm, { bones: retargetStudioVrmPresetPose(vrm, preset.bones), yOffset: lift });
}

/** 흔들리는 뼈를 뺀 모든 정점(또는 한 뼈에 가장 많이 묶인 정점)을 스키닝해 구한 가장 낮은 높이. 골라 둔 점으로 잰 값과 견준다. */
function lowestOfAllVertices(vrm: VRM, only?: VRMHumanBoneName): number {
  const swinging = new Set([...vrm.springBoneManager?.joints ?? []].map((joint) => joint.bone));
  const human = new Set(Object.values(vrm.humanoid.rawHumanBones).map((bone) => bone.node));
  const point = new Vector3();
  let lowest = Number.POSITIVE_INFINITY;
  vrm.scene.traverseVisible((mesh) => {
    if (!(mesh instanceof SkinnedMesh)) return;
    const body = mesh.skeleton.bones.map((bone) => {
      for (let node: Group["parent"] = bone; node; node = node.parent) {
        if (human.has(node)) return !only || node === vrm.humanoid.getRawBoneNode(only);
        if (swinging.has(node)) return false;
      }
      return false;
    });
    const { skinIndex, skinWeight, position } = mesh.geometry.attributes;
    for (let index = 0; index < position.count; index += 1) {
      let heaviest = 0;
      for (let slot = 1; slot < 4; slot += 1) if (skinWeight.getComponent(index, slot) > skinWeight.getComponent(index, heaviest)) heaviest = slot;
      if (body[skinIndex.getComponent(index, heaviest)]) lowest = Math.min(lowest, mesh.getVertexPosition(index, point).applyMatrix4(mesh.matrixWorld).y);
    }
  });
  return lowest;
}

const lowest = (vrm: VRM, only?: VRMHumanBoneName) => lowestStudioVrmBodyHeight(sampleStudioVrmBodySurface(vrm), only)!;

describe.each([["VRM 1.0", "sample.vrm"], ["VRM 0.x", "AliciaSolid.vrm"], ["머리와 발이 큰", "Teddy.vrm"]])("%s 캐릭터의 바닥", (_kind, file) => {
  let vrm: VRM;
  beforeAll(async () => { vrm = await loadBundledCharacter(file); });
  afterAll(() => { VRMUtils.deepDispose(vrm.scene); });

  const at = (bone: VRMHumanBoneName) => vrm.humanoid.getNormalizedBoneNode(bone)!.getWorldPosition(new Vector3());
  const turnOf = (bone: VRMHumanBoneName) => vrm.humanoid.getNormalizedBoneNode(bone)!.getWorldQuaternion(new Quaternion());
  const lowestAt = (id: string) => { pose(vrm, id); return lowest(vrm); };

  it("골라 둔 점만으로 모든 정점을 스키닝했을 때와 같은 최저점을 찾는다", () => {
    const off = ["default", "run", "sit", "xp_kneel", "xp_sit_floor", "xp_lying_down", "xp_bow_deep"].flatMap((id) => {
      pose(vrm, id);
      const gap = (lowest(vrm) - lowestOfAllVertices(vrm)) * 100;
      return gap > 1 ? [`${id} ${gap.toFixed(1)}cm`] : [];
    });
    expect(off).toEqual([]);
  });

  it("무릎을 접어 밀려 나온 살이 바닥에 닿으면 그 살까지 잰다", () => {
    pose(vrm, "xp_kneel_pray");
    for (const side of SIDES) {
      const knee = lowestStudioVrmBodyHeight(sampleStudioVrmBodySurface(vrm), `${side}LowerLeg`);
      if (knee !== null) expect((knee - lowestOfAllVertices(vrm, `${side}LowerLeg`)) * 100, side).toBeLessThan(0.5);
    }
  });

  /** 정강이를 늘이거나 되돌린다. 체형을 바꿀 때처럼 캐릭터를 처음 자리에 두고 원본 뼈를 옮긴 뒤 정규화 뼈대를 다시 만든다. */
  function stretchShins(by: number): void {
    const facing = vrm.scene.quaternion.clone();
    vrm.scene.position.set(0, 0, 0);
    vrm.scene.quaternion.identity();
    vrm.humanoid.resetNormalizedPose();
    vrm.humanoid.update();
    for (const side of SIDES) vrm.humanoid.getRawBoneNode(`${side}Foot`)!.position.multiplyScalar(by);
    expect(rebuildStudioVrmNormalizedHumanoid(vrm)).toBe(true);
    vrm.scene.quaternion.copy(facing);
  }

  it.each([
    ["앞을 보고 선", { height: 1, width: 1 }, 0, 1], ["키가 크고 좁은 몸을 돌린", { height: 1.3, width: 0.8 }, 2, 1], ["정강이가 긴", { height: 1, width: 1 }, 0, 1.3],
  ] as const)("%s 캐릭터를 움직이지 않고 다른 자세의 가장 낮은 높이를 잰다", (_kind, scale, turn, shins) => {
    stretchShins(shins);
    vrm.scene.rotation.y += turn;
    pose(vrm, "xp_run", 0.4);
    applyBodyScale(vrm, scale);
    const shown = () => {
      const matrices: number[][] = [];
      vrm.scene.traverse((node) => matrices.push(node.matrixWorld.toArray()));
      return matrices;
    };
    const before = shown();
    const others = ["default", "xp_kneel", "xp_sit_floor", "xp_lying_down", "xp_bow_deep"].map((id) => {
      const rig = createStudioVrmPoseEvaluationRig(vrm);
      pose(rig, id);
      return [id, lowestStudioVrmBodyHeightInPose(vrm, rig)!] as const;
    });
    expect(shown()).toEqual(before);
    for (const [id, height] of others) {
      pose(vrm, id);
      expect(height, id).toBeCloseTo(lowest(vrm), 3);
    }
    applyBodyScale(vrm, { height: 1, width: 1 });
    vrm.scene.rotation.y -= turn;
    stretchShins(1 / shins);
  });

  it("발바닥이 바닥에 닿은 채 서 있으면 접지 · 균형을 경고하지 않고, 뜨거나 묻히면 알린다", () => {
    for (const id of ["default", "ni_calm_front", "ni_weight_left", "ni_weight_right", "ni_open_easy"]) {
      pose(vrm, id);
      pose(vrm, id, -lowest(vrm));
      const report = measureStudioVrmPoseBalance(vrm);
      expect([id, report.severity, ...report.warnings]).toEqual([id, "stable"]);
    }
    pose(vrm, "default", 0.2 - lowest(vrm));
    expect(measureStudioVrmPoseBalance(vrm).severity).toBe("airborne");
    expect(measureStudioVrmPoseBalance(vrm, 0.2).severity, "바닥을 20cm 높인 장면").not.toBe("airborne");
    pose(vrm, "default");
    pose(vrm, "default", -0.08 - lowest(vrm));
    expect(measureStudioVrmPoseBalance(vrm).warnings[0]).toContain("바닥 아래로 파고들었어요");
  });

  it("「발 접지·균형 맞춤」은 발목이 아니라 몸의 가장 낮은 곳을 바닥에 올린다", () => {
    for (const [id, lift] of [["default", 0], ["default", 0.3], ["xp_kneel", 0], ["xp_sit_floor", 0], ["xp_lying_down", 0]] as const) {
      pose(vrm, id, lift);
      const plan = planStudioVrmGroundBalance(sampleStudioVrmGroundBalance(vrm)!, 0)!;
      pose(vrm, id, lift + plan.floorDeltaM);
      expect(Math.abs(lowestOfAllVertices(vrm)), id).toBeLessThan(0.01);
    }
  });

  it("「발 접지·균형 맞춤」은 공중에 뜬 자세를 바닥에 내린 뒤의 균형으로 판정한다", () => {
    const plans = ([0, 0.3, -0.2] as const).map((lift) => {
      pose(vrm, "xp_fall_back", lift - lowestAt("xp_fall_back"));
      return planStudioVrmGroundBalance(sampleStudioVrmGroundBalance(vrm)!, 0)!;
    });
    expect(plans.map(({ floorDeltaM }) => floorDeltaM)).toEqual([0, -0.3, 0.2].map((height) => expect.closeTo(height, 6)));
    expect(plans[0]!.correctionDistanceM).toBeGreaterThan(0.01);
    for (const { balanced, correctionWorld } of plans) {
      expect([balanced, ...correctionWorld]).toEqual([true, ...plans[0]!.correctionWorld.map((axis) => expect.closeTo(axis, 6))]);
    }
  });

  it("「발 접지·균형 맞춤」은 알림과 같은 기준으로, 상체를 옮겨 균형이 잡힐 때만 옮긴다", () => {
    const wrong: string[] = [];
    const outcomes = new Set<string>();
    const press = (label: string, bones: PoseBoneMap) => {
      applyPoserVisualState(vrm, { bones, yOffset: 0 });
      const yOffset = -lowest(vrm);
      applyPoserVisualState(vrm, { bones, yOffset });
      const before = measureStudioVrmPoseBalance(vrm);
      const plan = planStudioVrmGroundBalance(sampleStudioVrmGroundBalance(vrm)!, 0)!;
      const { translations } = applyStudioVrmGroundBalanceTranslation(vrm.scene, EMPTY_STUDIO_VRM_POSE_TRANSLATIONS, plan.correctionWorld)!;
      applyPoserVisualState(vrm, { bones, yOffset, poseTranslations: translations });
      const after = measureStudioVrmPoseBalance(vrm);
      const outcome = plan.correctionDistanceM > 0 ? "옮김" : plan.balanced ? "그대로" : "맞출 수 없음";
      outcomes.add(outcome);
      // 상체는 자세마다 4~8cm까지 옮길 수 있고, 무게중심은 그 절반 남짓 따라온다.
      const right = {
        그대로: before.supportMargin! >= 0.04,
        옮김: before.supportMargin! < 0.04 && after.supportMargin! >= (plan.correctionDistanceM < 0.039 ? 0.04 : 0),
        "맞출 수 없음": before.supportMargin! < -0.02,
      }[outcome];
      if (!right) wrong.push(`${label} ${outcome}: ${before.supportMargin} → ${after.supportMargin}`);
    };
    for (const { id, bones } of PRESETS.values()) press(id, retargetStudioVrmPresetPose(vrm, bones));
    for (let lean = 10; lean <= 90; lean += 5) {
      const bent = { ...PRESETS.get("default")!.bones, spine: { rotation: [MathUtils.degToRad(lean), 0, 0] as const } };
      press(`허리 ${lean}°`, retargetStudioVrmPresetPose(vrm, bent));
    }
    expect(wrong).toEqual([]);
    expect([...outcomes].sort()).toEqual(["그대로", "맞출 수 없음", "옮김"]);
  });

  it.each([
    ["손을 앞으로", "leftHand", [0, 0.02, 0.05]], ["손을 아래로", "leftHand", [0, -0.15, 0.1]], ["발을 옆으로", "leftFoot", [0.1, 0, 0]],
  ] as const)("양발을 바닥에 고정하고 %s 끌면 무릎이 굽어도 두 밑창은 바닥에 붙어 있다", (_move, effector, by) => {
    pose(vrm, "default");
    pose(vrm, "default", -lowest(vrm));
    const stood = SIDES.map((side) => at(`${side}Foot`));
    const angles = SIDES.map((side) => turnOf(`${side}Foot`));
    const result = solveStudioVrmFullBodyIk(vrm, {
      primary: { effector, targetWorld: at(effector).add(new Vector3(...by)), mayStopShort: effector === "leftHand" },
      fullBodyIk: true,
      footPlant: { enabled: true, floorHeight: 0 },
    })!;
    expect(result.converged).toBe(true);
    applyPoserVisualState(vrm, {
      bones: restoreStudioVrmBakedPose(result.bones), yOffset: result.yOffset, poseTranslations: result.translations,
    });
    SIDES.forEach((side, index) => {
      expect(Math.abs(lowest(vrm, `${side}Foot`)), side).toBeLessThan(0.015);
      expect(MathUtils.radToDeg(turnOf(`${side}Foot`).angleTo(angles[index]!)), side).toBeLessThan(0.1);
      if (`${side}Foot` !== effector) expect(at(`${side}Foot`).distanceTo(stood[index]!), side).toBeLessThan(0.02);
    });
  });
});

describe("바닥을 딛는 몸으로 볼 것", () => {
  let vrm: VRM;
  beforeAll(async () => { vrm = await loadBundledCharacter("sample.vrm"); pose(vrm, "default"); });
  afterAll(() => { VRMUtils.deepDispose(vrm.scene); });

  it("까치발로 서면 발끝이 그 발에서 가장 낮은 곳이다", () => {
    applyPoserVisualState(vrm, { bones: { leftFoot: { rotation: [0.9, 0, 0] }, leftToes: { rotation: [0.3, 0, 0] } }, yOffset: 0 });
    expect(lowestOfAllVertices(vrm)).toBeLessThan(lowest(vrm, "rightFoot") - 0.03);
    expect(lowest(vrm, "leftFoot")).toBeCloseTo(lowestOfAllVertices(vrm), 2);
    pose(vrm, "default");
  });

  // 두 캐릭터의 골반 · 어깨 · 허벅지에는 다른 뼈를 겨누거나 따라 도는 보조 뼈가 있다. 부모와 함께 옮기면 앉은 엉덩이가 10~24cm 어긋난다.
  it.each(["sample.vrm", "Seed_san.vrm"])("보조 뼈가 살을 펴 주는 %s도 부위마다 실제로 놓일 높이를 미리 잰다", async (file) => {
    const assisted = await loadBundledCharacter(file);
    pose(assisted, "default");
    const off: string[] = [];
    for (const id of ["xp_sit_floor", "xp_sad_sit", "xp_kneel", "sit", "xp_lying_down", "xp_banzai", "default"]) {
      const rig = createStudioVrmPoseEvaluationRig(assisted);
      pose(rig, id);
      const planned = lowestStudioVrmBodyPointsInPose(assisted, rig);
      pose(assisted, id);
      assisted.update(0); // 보조 뼈는 다음 프레임에 따라온다.
      assisted.scene.updateMatrixWorld(true);
      for (const [part, point] of planned) {
        const gap = (point.y - lowest(assisted, part)) * 100;
        if (Math.abs(gap) > 0.1) off.push(`${id} ${part} ${gap.toFixed(1)}cm`);
      }
      expect(planned.size, id).toBeGreaterThan(10);
    }
    expect(off).toEqual([]);
    VRMUtils.deepDispose(assisted.scene);
  });

  it("신발이 발이 아니라 종아리에 묶인 캐릭터도 밑창을 찾는다", async () => {
    const booted = await loadBundledCharacter("BluePixie.vrm");
    pose(booted, "default");
    expect(sampleStudioVrmBodySurface(booted).has("leftFoot")).toBe(false);
    const ankle = booted.humanoid.getNormalizedBoneNode("leftFoot")!.getWorldPosition(new Vector3()).y;
    expect(ankle - studioVrmSoleDrop(booted, "leftFoot", ankle)).toBeCloseTo(lowestOfAllVertices(booted), 1);
    expect(studioVrmSoleDrop(booted, "leftFoot", ankle)).toBeGreaterThan(0.02);
    VRMUtils.deepDispose(booted.scene);
  });

  /** 오른발 뼈에 상자를 매단다. 상자의 아래 면은 발목에서 0.3m 아래다. */
  function hang(name: string): Mesh {
    const holder = new Group();
    holder.name = name;
    const box = new Mesh(new BoxGeometry(0.1, 0.1, 0.1).translate(0, -0.25, 0));
    holder.add(box);
    vrm.humanoid.getRawBoneNode("rightFoot")!.add(holder);
    vrm.scene.updateMatrixWorld(true);
    return box;
  }

  it("옷장에서 신긴 신발은 넣고, 발에 매단 소품과 다른 옷은 뺀다", () => {
    const bare = lowest(vrm);
    for (const name of ["prop:ball", "wardrobe:bottom:skirt"]) {
      const box = hang(name);
      expect(lowest(vrm), name).toBeCloseTo(bare, 6);
      box.parent!.removeFromParent();
    }
    const shoe = hang("wardrobe:shoes:boots:rightFoot");
    expect(lowest(vrm)).toBeLessThan(bare - 0.1);
    shoe.visible = false;
    expect(lowest(vrm)).toBeCloseTo(bare, 6);
    shoe.parent!.removeFromParent();
  });

  it("바닥 아래까지 늘어진 머리카락은 몸을 받치지 않는다", async () => {
    const longHaired = await loadBundledCharacter("AliciaSolid.vrm");
    pose(longHaired, "default");
    const swinging = new Set([...longHaired.springBoneManager!.joints].map((joint) => joint.bone));
    const strands = longHaired.humanoid.getRawBoneNode("head")!.children.filter((bone) => swinging.has(bone));
    const before = lowest(longHaired);
    for (const strand of strands) {
      strand.position.copy(strand.parent!.worldToLocal(strand.getWorldPosition(new Vector3()).add(new Vector3(0, -1.6, 0))));
      strand.updateMatrix(); // three-vrm은 흔들리는 뼈의 행렬을 스스로 고친다.
    }
    longHaired.scene.updateMatrixWorld(true);
    expect(Math.min(...strands.map((strand) => strand.getWorldPosition(new Vector3()).y))).toBeLessThan(0);
    expect(lowest(longHaired)).toBeCloseTo(before, 6);
    VRMUtils.deepDispose(longHaired.scene);
  });

  it("메시가 없는 리그는 발목을 발로 본다", () => {
    const rig = { scene: new Group(), humanoid: vrm.humanoid };
    expect(lowestStudioVrmBodyHeight(sampleStudioVrmBodySurface(rig))).toBeNull();
    const bones = createStudioVrmPoseEvaluationRig(vrm);
    expect(lowestStudioVrmBodyHeightInPose(bones, bones)).toBeNull();
    expect(studioVrmSoleDrop(rig, "leftFoot", 0.1)).toBe(0);
  });
});
