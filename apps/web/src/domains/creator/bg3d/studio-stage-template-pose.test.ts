import { describe, expect, it, vi } from "vitest";
import type { TemplateActorSlotSpec } from "./studio-bg3d-ground-snap-and-template-transfer";
import { applyStageTemplatePose, supportsStageTemplatePose } from "./studio-stage-template-pose";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";

const actor = { id: "lead", modelId: "webtoon-seoyun", name: "서윤 1" };
const partner = { id: "partner", modelId: "webtoon-dojin", name: "도진 1" };
const spine = { key: "skin-0:joint-2", name: "J_Bip_C_Spine" };
const head = { key: "skin-0:joint-4", name: "J_Bip_C_Head" };
const upper = { key: "skin-0:joint-12", name: "J_Bip_R_UpperArm" };
const lower = { key: "skin-0:joint-13", name: "J_Bip_R_LowerArm" };
const hand = { jointKey: "skin-0:joint-14", rotationOffset: [0.5, 0.5, 0.5, 0.5] as const };
const leg = { ...hand, jointKey: "skin-0:joint-22" };
const base: StudioUnifiedStageHostLike = {
  selectedCustomModel: actor, customModels: [actor, partner], selectedIds: new Set([actor.id]),
  selectedModelJoints: [spine, head, upper, lower],
};
const dialogue: TemplateActorSlotSpec = {
  slotId: "tpl-dialogue-confront",
  labelKo: "대화 대치 스탠딩",
  performance: {
    worldPosition: [-0.85, 0.12, 0], worldRotationEulerDeg: [0, 72, 0],
    boneRotations: { spine: [0.04, 0.08, 0, 0.996], head: [0.02, -0.14, 0, 0.99] },
    expressionWeights: { joy: 0.25 },
  },
};
const windowPose = { ...dialogue, slotId: "tpl-window-lean", labelKo: "창가 기대기" };

describe("전문가의 장면 연출 포즈", () => {
  it("선택한 인물만 한 번 갱신하고 다른 관절, 위치, 표정, 조명은 유지한다", () => {
    const updateCustomModelPose = vi.fn<NonNullable<StudioUnifiedStageHostLike["updateCustomModelPose"]>>(
      (_id, apply) => { apply({ joints: [] }); },
    );
    const untouched = vi.fn();
    const h = {
      ...base, updateCustomModelPose, updateLightingSettings: untouched,
      updateLtLineSettings: untouched, updateCustomModelTransform: untouched, updateCustomModelMorph: untouched,
    };
    expect(supportsStageTemplatePose(h, dialogue)).toBe(true);
    expect(applyStageTemplatePose(h, dialogue)).toContain("서윤 1");
    expect(updateCustomModelPose).toHaveBeenCalledExactlyOnceWith(actor.id, expect.any(Function));
    const apply = updateCustomModelPose.mock.calls[0]?.[1];
    if (!apply) throw new Error("선택한 인물의 포즈 갱신이 누락됐어요.");
    const before = [hand, leg, { ...hand, jointKey: spine.key }];
    const after = apply({ joints: before }).joints;
    expect(after.slice(0, 2)).toEqual([hand, leg]);
    expect(after.slice(2).map(item => item.jointKey)).toEqual([spine.key, head.key, upper.key, lower.key]);
    for (const item of after.slice(2)) expect(Math.hypot(...(item.rotation ?? []))).toBeCloseTo(1);
    expect(untouched).not.toHaveBeenCalled();
  });

  it("오른팔이 없어도 허리와 머리만 필요한 포즈는 적용할 수 있다", () => {
    const updateCustomModelPose = vi.fn<NonNullable<StudioUnifiedStageHostLike["updateCustomModelPose"]>>(
      (_id, apply) => { apply({ joints: [] }); },
    );
    const h = { ...base, selectedModelJoints: [spine, head], updateCustomModelPose };
    expect(supportsStageTemplatePose(h, dialogue)).toBe(false);
    expect(applyStageTemplatePose(h, dialogue)).toContain("미리보기");
    expect(supportsStageTemplatePose(h, windowPose)).toBe(true);
    expect(applyStageTemplatePose(h, windowPose)).toContain("상체 포즈를 적용");
    expect(updateCustomModelPose).toHaveBeenCalledTimes(1);
  });

  it.each([
    { selectedCustomModel: null },
    { selectedCustomModel: { ...actor, locked: true } },
    { frozenCut: true },
    { isCapturing: true },
    { isRestoringScene: true },
    { selectedIds: new Set([actor.id, partner.id]) },
    { getSelectedCustomModel: () => partner },
    { selectedModelJoints: [spine, { ...head, key: spine.key }] },
    { selectedModelJoints: [spine] },
  ])("대상이 바뀌거나 편집할 수 없으면 미리보기만 제공한다 (#%#)", changes => {
    const updateCustomModelPose = vi.fn();
    const h = { ...base, ...changes, updateCustomModelPose };
    expect(supportsStageTemplatePose(h, windowPose)).toBe(false);
    expect(applyStageTemplatePose(h, windowPose)).toContain("미리보기");
    expect(updateCustomModelPose).not.toHaveBeenCalled();
  });

  it("호스트가 적용을 거절하거나 지원하지 않는 예시일 때 성공을 표시하지 않는다", () => {
    const updateCustomModelPose = vi.fn(() => false);
    const h = { ...base, updateCustomModelPose };
    expect(applyStageTemplatePose(h, dialogue)).toContain("장면을 유지");
    expect(applyStageTemplatePose({ ...h, updateCustomModelPose: vi.fn() }, dialogue)).toContain("미리보기");
    expect(applyStageTemplatePose(h, { ...dialogue, slotId: "example" })).toContain("미리보기");
    expect(updateCustomModelPose).toHaveBeenCalledTimes(1);
  });
});
