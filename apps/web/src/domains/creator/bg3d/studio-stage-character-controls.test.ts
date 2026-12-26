import { describe, expect, it, vi } from "vitest";

import { STUDIO_STAGE_QUICK_PROP_CATALOG } from "./studio-stage-actor-catalog";
import { applyMultiHandSyncToStageHost } from "./studio-head-guide-and-hand-sync";
import { planBgCustomModelMorphUpdate, planBgCustomModelPoseUpdate } from "./studio-bg3d-custom-model-updaters";
import {
  applyStageFaceWeights,
  editableStageCharacter,
  mirrorStageBodyPose,
  resolveStageFaceSupport,
  resolveStageHandSupport,
  stageBodyPosePatch,
} from "./studio-stage-character-controls";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";
import type { StudioBg3dMorphLayer } from "./studio-bg3d-scene-document";

const actor = { id: "lead", modelId: "webtoon-seoyun", name: "서윤 1" };
const partner = { id: "partner", modelId: "webtoon-dojin", name: "도진 1" };
const wrist = { key: "skin-0:joint-10", name: "J_Bip_R_Hand" };
const left = { key: "skin-0:joint-15", name: "J_Bip_L_Index1" };
const right = { key: "skin-0:joint-31", name: "J_Bip_R_Index1" };
const currentMorph: StudioBg3dMorphLayer = {
  enabled: true, weight: 0.7,
  targets: [
    { targetKey: "coat", weightOffset: 0.3 },
    { targetKey: "mouth", weightOffset: 0.85 },
    { targetKey: "left", weightOffset: 0.2 },
  ],
};
const base: StudioUnifiedStageHostLike = {
  selectedCustomModel: actor, customModels: [actor, partner],
  selectedIds: new Set([actor.id]), selectedModelJoints: [wrist, left],
};

describe("선택한 캐릭터의 실제 조절 범위", () => {
  it("직전 인물의 관절이 남아 있어도 등록 소품은 제외하고 가져온 인체 리그는 허용한다", () => {
    const sofa = STUDIO_STAGE_QUICK_PROP_CATALOG.find(entry => entry.id === "stage-prop-sofa");
    if (!sofa) throw new Error("소파 소품이 필요합니다.");
    const model = { id: "guest", modelId: "library-file", name: "직접 가져온 모델" };
    const host = {
      selectedIds: new Set([model.id]), selectedCustomModel: model, customModels: [model],
      selectedModelJoints: ["Hips", "LeftArm", "RightArm", "LeftHandIndex1"].map(name => ({ key: name, name })),
      updateCustomModelPose: vi.fn(),
    };
    expect(editableStageCharacter(host)).toEqual(model);
    const hash = "sha256:" + sofa.sha256;
    for (const source of [
      { modelLibrary: [{ id: model.modelId, name: sofa.labelKo + " 2" }] },
      { modelLibrary: [{ id: model.modelId, contentHash: hash }] },
      { attachmentByStorageModelIdRef: { current: new Map([[model.modelId, { hash }]]) } },
    ]) {
      expect(editableStageCharacter({ ...host, ...source })).toBeNull();
      expect(applyMultiHandSyncToStageHost({ ...host, ...source }, "phone-grip", "left").syncedActorCount).toBe(0);
    }
    expect(host.updateCustomModelPose).not.toHaveBeenCalled();
  });

  it("손목과 좌우 손가락 관절을 구별한다", () => {
    expect(resolveStageHandSupport([wrist])).toEqual({ left: false, right: false, both: false });
    expect(resolveStageHandSupport([wrist, left])).toEqual({ left: true, right: false, both: false });
    expect(resolveStageHandSupport([left, right])).toEqual({ left: true, right: true, both: true });
    const updateCustomModelPose = vi.fn();
    const h = { ...base, updateCustomModelPose };
    for (const side of ["both", "right"] as const) {
      const rejected = applyMultiHandSyncToStageHost(h, "coffee-cup", side);
      expect(rejected.syncedActorCount).toBe(0);
      expect(rejected.plans).toEqual([]);
    }
    expect(updateCustomModelPose).not.toHaveBeenCalled();
    const result = applyMultiHandSyncToStageHost(h, "coffee-cup", "left");
    expect(result.syncedActorCount).toBe(1);
    expect(updateCustomModelPose).toHaveBeenCalledTimes(1);
    expect(updateCustomModelPose).toHaveBeenCalledWith(actor.id, expect.any(Function));
    expect(result.plans[0]?.stageJointOverrides.map(item => item.jointKey)).toEqual([left.key]);
  });

  it.each([
    { selectedIds: new Set([actor.id, partner.id]) },
    { selectedCustomModel: { ...actor, locked: true } },
    { selectedCustomModel: { ...actor, visible: false } },
    { getSelectedCustomModel: () => partner },
    { getCustomModels: () => [{ ...actor, locked: true }] },
    { customModels: [actor, actor] },
    { customModels: [partner] },
    { genericModelClassifications: new Map([[actor.modelId, "prop"]]) },
    { failedCloneIds: new Set([actor.id]) },
  ])("잠금·누락·동시 선택·대상 변경 시 다른 개체에 손을 적용하지 않는다 (#%#)", changes => {
    const updateCustomModelPose = vi.fn();
    const h = { ...base, ...changes, updateCustomModelPose };
    expect(editableStageCharacter(h)).toBeNull();
    expect(applyMultiHandSyncToStageHost(h, "phone-grip", "left").syncedActorCount).toBe(0);
    expect(updateCustomModelPose).not.toHaveBeenCalled();
  });

  it("손가락이 없는 모델과 갱신 불가 상태는 성공한 인원이 0명이다", () => {
    for (const h of [
      base,
      { ...base, updateCustomModelPose: () => false },
      { ...base, isCapturing: true, updateCustomModelPose: vi.fn() },
      { ...base, selectedModelJoints: [wrist], updateCustomModelPose: vi.fn() },
    ]) {
      expect(applyMultiHandSyncToStageHost(h, "phone-grip", "left").syncedActorCount).toBe(0);
    }
  });

  it("장면에서 저장한 관절 키와 회전값으로 반전하고 전신 포즈를 바꿔도 손가락은 유지한다", () => {
    const oppositeWrist = { key: "skin-0:joint-11", name: "J_Bip_L_Hand" };
    const joints = [wrist, oppositeWrist, left];
    const original = { jointKey: wrist.key, rotationOffset: [0.5, 0.5, 0.5, 0.5] as const };
    const finger = { ...original, jointKey: left.key };
    expect(mirrorStageBodyPose(joints, [original, finger])).toEqual([
      { jointKey: oppositeWrist.key, rotationOffset: [0.5, -0.5, -0.5, 0.5] }, finger,
    ]);
    const pose = stageBodyPosePatch(joints, [{ jointKey: wrist.key, rotation: [0, 0, 0, 1] }]);
    expect(pose({ joints: [original, finger] }).joints).toEqual([finger, { jointKey: wrist.key, rotation: [0, 0, 0, 1] }]);
  });

  it("의상 모프나 시선 이동은 눈 감기·입 조절로 오인하지 않는다", () => {
    const unrelated = [{ key: "a", name: "coat" }, { key: "b", name: "EyeLookUpLeft" }];
    expect(resolveStageFaceSupport(unrelated).presets).toEqual([]);
    expect(resolveStageFaceSupport(unrelated).fields).toEqual([]);
    const support = resolveStageFaceSupport([
      ...unrelated,
      { key: "left", name: "Fcl_EYE_Close_L" },
      { key: "brow", name: "browDownRight" },
      { key: "mouth", name: "jawOpen" },
    ]);
    expect(support.fields.map(field => field.field)).toEqual(["rightEyebrow", "leftEye", "jaw"]);
    expect(support.fields[0]).toMatchObject({ positive: [], negative: ["brow"] });
    expect(support.fields[1]).toMatchObject({ positive: ["left"], negative: [] });
  });

  it("빈 표정이나 거부된 갱신을 성공 처리하지 않고 조절하는 부위 외에는 유지한다", () => {
    const update = vi.fn<NonNullable<StudioUnifiedStageHostLike["updateCustomModelMorph"]>>((id, patch) => {
      expect(id).toBe(actor.id);
      expect(patch(currentMorph)).toEqual({ ...currentMorph, targets: currentMorph.targets.slice(0, 2) });
      return false;
    });
    const h = { ...base, updateCustomModelMorph: update };
    expect(applyStageFaceWeights(h, actor.id, new Set(), [])).toBe(false);
    expect(applyStageFaceWeights(h, actor.id, new Set(["left"]), [{ key: "right", weight: 1 }])).toBe(false);
    expect(update).not.toHaveBeenCalled();
    expect(applyStageFaceWeights(h, actor.id, new Set(["left"]), [])).toBe(false);
    expect(update).toHaveBeenCalledTimes(1);
  });

  it("모델에 있는 네 표정과 양쪽 눈 감기만 해석하고 없는 시선·부위는 만들지 않는다", () => {
    const names = ["joy", "angry", "sorrow", "surprised", "blink", "EyeLookUpLeft", "Coat"];
    const targets = names.map((name, index) => ({ key: "shape-" + index, name }));
    const support = resolveStageFaceSupport(targets);
    expect(support.presets.map(item => item.preset.id)).toEqual(["neutral", ...names.slice(0, 4)]);
    expect(support.fields).toMatchObject([{ field: "bothEyes", positive: ["shape-4"], negative: [] }]);
    expect(support.keys).toEqual(new Set(targets.slice(0, 5).map(target => target.key)));
    const update = vi.fn();
    const h = { ...base, updateCustomModelMorph: update, selectedModelMorphTargets: targets };
    expect(applyStageFaceWeights(h, actor.id, new Set(["stale"]), [])).toBe(false);
    expect(applyStageFaceWeights(h, actor.id, support.keys, [{ key: "shape-4", weight: 1.5 }])).toBe(false);
    expect(update).not.toHaveBeenCalled();
  });

  it("표정 초기화로 숨겨 둔 의상이 켜지거나 강도가 달라지지 않는다", () => {
    const update = vi.fn<NonNullable<StudioUnifiedStageHostLike["updateCustomModelMorph"]>>((_id, patch) => {
      const layer = { ...currentMorph, enabled: false, weight: 0 };
      expect(patch(layer)).toEqual({ ...layer, targets: layer.targets.slice(0, 1) });
      return true;
    });
    const h = { ...base, updateCustomModelMorph: update };
    expect(applyStageFaceWeights(h, actor.id, new Set(["mouth", "left"]), [])).toBe(true);
    expect(update).toHaveBeenCalledTimes(1);
  });

  it("원고에 기록할 수 없는 관절 목록은 통째로 거부하고 반대 부호의 회전은 한 가지로 기록한다", () => {
    const model = {
      ...actor, position: [0, 0, 0] as [number, number, number],
      rotation: [0, 0, 0] as [number, number, number], scale: [1, 1, 1] as [number, number, number],
    };
    const joint = { jointKey: wrist.key, rotationOffset: [-0.6, 0, -0, -0.8] } as const;
    const plan = planBgCustomModelPoseUpdate([model], actor.id, { joints: [joint] });
    expect(plan?.customModels[0]?.pose?.joints).toEqual([{ jointKey: wrist.key, rotationOffset: [0.6, 0, 0, 0.8] }]);
    const many = Array.from({ length: 257 }, (_, i) => ({ ...joint, jointKey: "joint-" + i }));
    expect(planBgCustomModelPoseUpdate([model], actor.id, { joints: many })).toBeNull();
    expect(planBgCustomModelPoseUpdate([model], actor.id, { joints: [joint, joint] })).toBeNull();
    expect(planBgCustomModelPoseUpdate([model], actor.id, {
      joints: [joint, { jointKey: left.key, rotationOffset: [NaN, 0, 0, 1] }],
    })).toBeNull();
  });

  it("호스트에서 잠금·숨김·변화 없는 값을 거부하고 다른 모델을 보존한다", () => {
    const model = {
      ...actor, position: [0, 0, 0] as [number, number, number],
      rotation: [0, 0, 0] as [number, number, number], scale: [1, 1, 1] as [number, number, number],
    };
    for (const locked of [{ ...model, locked: true }, { ...model, visible: false }]) {
      expect(planBgCustomModelMorphUpdate([locked], actor.id, currentMorph)).toBeNull();
      expect(planBgCustomModelPoseUpdate([locked], actor.id, { joints: [] })).toBeNull();
    }
    expect(planBgCustomModelMorphUpdate([{ ...model, morph: currentMorph }], actor.id, currentMorph)).toBeNull();
    const target = { targetKey: "eye", weightOffset: 0.4 };
    for (const targets of [
      [target, target], [{ ...target, weightOffset: NaN }], [{ ...target, targetKey: "x".repeat(129) }],
      Array.from({ length: 257 }, (_, i) => ({ ...target, targetKey: "item-" + i })),
    ]) expect(planBgCustomModelMorphUpdate([model], actor.id, { ...currentMorph, targets })).toBeNull();
    const second = { ...model, ...partner };
    const result = planBgCustomModelMorphUpdate([model, second], actor.id, currentMorph);
    expect(result?.[0]?.morph).toEqual(currentMorph);
    expect(result?.[1]).toBe(second);
  });
});

it("여러 얼굴 메시의 양쪽 입꼬리를 함께 올리되 입 벌리기와 분리한다", () => {
  const targets = ["facs:mouthSmile", "facs:mouthSmile", "facs:mouthFrown", "facs:jawOpen", "Fcl_MTH_A", "MouthClosed", "facs:mouthFrown"]
    .map((name, i) => ({ key: "shape-" + i, name }));
  const support = resolveStageFaceSupport(targets);
  expect(support.fields).toMatchObject([
    { field: "mouth", positive: ["shape-0", "shape-1"], negative: ["shape-2", "shape-6"] },
    { field: "jaw", positive: ["shape-3", "shape-4"], negative: [] },
  ]);
  expect(support.keys.has("shape-5")).toBe(false);
});
