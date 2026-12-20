import { describe, expect, it } from "vitest";

import type { StudioStageModel } from "./studio-stage-dialogue-pair";
import { canEditStageHands, canEditStagePoseJoint, stageHeldJointSide } from "./studio-stage-grip-occupancy";

const actor = { id: "a", modelId: "seoyun" };
const cup = { id: "cup", parentId: actor.id, handGrip: { side: "left" as const } };
const joints = [
  "LeftShoulder", "LeftArm", "mixamorig:LeftForeArm", "mixamorigLeftHand",
  "LeftHandThumb1", "LeftHandPinky4", "LeftHandIK", "RightHand", "LeftLeg", "Spine",
].map(name => ({ name, key: name, canonicalKey: name }));

describe("전문가 조인트 편집과 손 소품", () => {
  it("쥐기에 사용한 뼈와 그 별칭만 보호하고 쇄골·보조 뼈·반대쪽은 유지한다", () => {
    const h = { customModels: [actor, cup] };
    const aliases = [...joints, { key: "duplicate", canonicalKey: "LeftHandPinky4", name: "alias" }];
    for (const key of ["LeftArm", "mixamorig:LeftForeArm", "mixamorigLeftHand", "LeftHandThumb1", "LeftHandPinky4", "duplicate"]) {
      expect(stageHeldJointSide(h, actor.id, aliases, key)).toBe("left");
    }
    for (const key of ["LeftShoulder", "LeftHandIK", "RightHand", "LeftLeg", "Spine"]) {
      expect(stageHeldJointSide(h, actor.id, aliases, key)).toBeUndefined();
    }
  });

  it("화면의 오래된 소품보다 현재 장면과 실제 선택을 먼저 확인한다", () => {
    const live: StudioStageModel[] = [actor, { ...cup, handGrip: { side: "right" } }];
    const h = { customModels: [actor, cup], getCustomModels: () => live, selectedCustomModel: actor,
      selectedIdsRef: { current: new Set([actor.id]) } };
    expect(stageHeldJointSide(h, actor.id, joints, "RightHand")).toBe("right");
    expect(stageHeldJointSide(h, actor.id, joints, "LeftArm")).toBeUndefined();
    expect(canEditStageHands(h, actor, ["right"])).toBe(false);
    expect(canEditStageHands(h, actor, ["left"])).toBe(true);
    live.pop();
    expect(stageHeldJointSide(h, actor.id, joints, "RightHand")).toBeUndefined();
    h.selectedIdsRef.current.clear();
    expect(canEditStageHands(h, actor, ["right"])).toBe(false);
  });

  it("다중 선택의 첫 인물은 계속 편집하되 배역·관절·선택 순서나 점유가 바뀌면 입력을 막는다", () => {
    const selection = { modelId: actor.id, key: "LeftArm", canonicalKey: "LeftArm" };
    const live: StudioStageModel[] = [{ ...actor, id: "b" }, actor];
    const h = { getCustomModels: () => live, selectedPoseRigSelection: selection,
      selectedIdsRef: { current: new Set([actor.id, "b"]) } };
    const allowed = () => canEditStagePoseJoint(h, actor, joints, selection);
    expect(allowed()).toBe(true);
    live.push(cup);
    expect(allowed()).toBe(false);
    live.pop();
    h.selectedPoseRigSelection = { ...selection, key: "RightHand", canonicalKey: "RightHand" };
    expect(allowed()).toBe(false);
    h.selectedPoseRigSelection = selection;
    live[1] = { ...actor, modelId: "other" };
    expect(allowed()).toBe(false);
    live[1] = actor;
    h.selectedIdsRef.current = new Set(["b", actor.id]);
    expect(allowed()).toBe(false);
  });
});
