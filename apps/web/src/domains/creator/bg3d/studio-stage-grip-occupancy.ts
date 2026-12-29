import type { StudioStagePropGripPreset } from "./studio-stage-continuity";
import type { StudioStageModel } from "./studio-stage-dialogue-pair";
import type { StageHumanoidBoneSlot } from "./studio-stage-pose-presets";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";
import type { StudioBg3dThreeJointDescriptor } from "./studio-background-3d-rig";
import type { StudioBg3dResolvedRigSelection } from "./studio-bg3d-rig-selection";
import type { StudioBg3dConstraintLayer, StudioBg3dPoseLayer } from "./studio-bg3d-scene-document";

type Host = Pick<StudioUnifiedStageHostLike,
  "customModels" | "getCustomModels" | "physicsRuntimeSourceRef" | "selectedCustomModel" |
  "getSelectedCustomModel" | "selectedIds" | "selectedIdsRef"
>;
const sides = ["left", "right"] as const;
type Side = typeof sides[number];
type Joint = Pick<StudioBg3dThreeJointDescriptor, "key" | "canonicalKey" | "name">;
const armSlots: Record<Side, readonly StageHumanoidBoneSlot[]> = {
  left: ["leftUpperArm", "leftLowerArm", "leftHand"],
  right: ["rightUpperArm", "rightLowerArm", "rightHand"],
};

export function stageArmSide(slot: StageHumanoidBoneSlot) {
  return sides.find(side => armSlots[side].includes(slot));
}

export function stageFreeArmPreset(preset: StudioStagePropGripPreset, held: ReturnType<typeof readStageHeldProps>) {
  const used = sides.filter(side => armSlots[side].some(slot => preset.rotationsDeg[slot]));
  const free = used.filter(side => !held[side]);
  if (free.length === used.length) return { free, preset };
  const rotationsDeg = { ...preset.rotationsDeg };
  for (const side of used) {
    if (held[side]) for (const slot of armSlots[side]) delete rotationsDeg[slot];
  }
  return { free, preset: { ...preset, rotationsDeg } };
}

/** 손 모양과 달리 소품을 맞출 때는 팔과 손가락의 회전이 모두 적용돼야 한다. 분리에는 이 조건을 쓰지 않는다. */
export function readStageGripTarget(h: Host, actorId: string) {
  const models = h.getCustomModels?.() ?? h.physicsRuntimeSourceRef?.current?.customModels ?? h.customModels ?? [];
  const actor: Host["selectedCustomModel"] = models.find(model => model.id === actorId);
  // 모델 목록에 요약 정보만 있는 경우에도 같은 배역의 포즈만 참조한다.
  const selected: Host["selectedCustomModel"] = actor && "pose" in actor ? actor
    : h.getSelectedCustomModel?.() ?? h.selectedCustomModel;
  const pose = selected?.id === actorId && selected.modelId === actor?.modelId ? selected.pose : undefined;
  return { actor, models, poseReady: !pose || (pose.enabled && pose.weight === 1) };
}

/** 에임과 IK는 쥐기 포즈 뒤에 적용되므로 인물에 붙은 소품이 손을 따라가지 못한다. */
export function stageConstraintsBlockGrip(layer: StudioBg3dConstraintLayer | null | undefined) {
  return Boolean(layer?.enabled && (layer.aims.length || layer.twoBoneIks.length));
}

export function hasStageHeldProp(models: readonly Pick<StudioStageModel, "parentId" | "handGrip">[], actorId: string) {
  return models.some(model => model.parentId === actorId && model.handGrip);
}

/** 잠그거나 숨긴 소품도 분리하기 전에는 쥐기 동작이 해당 팔과 손가락을 제어한다. */
export function readStageHeldProps(h: Host, actorId: string | undefined) {
  const held: Partial<Record<Side, StudioStageModel>> = {};
  if (!actorId) return held;
  const models = h.getCustomModels?.() ?? h.physicsRuntimeSourceRef?.current?.customModels ?? h.customModels ?? [];
  for (const model of models) {
    if (model.parentId === actorId && model.handGrip) held[model.handGrip.side] = model;
  }
  return held;
}

/** 화면을 그린 뒤 선택·배역·소품이 바뀌어도 이전 입력이 새 쥐기 자세에 섞이지 않게 한다. */
export function isStagePoseTarget(h: Host, actor: StudioStageModel) {
  const ids = h.selectedIdsRef?.current ?? h.selectedIds;
  const live = h.getSelectedCustomModel ? h.getSelectedCustomModel() : h.selectedCustomModel;
  return (!ids || ids.size === 1 && ids.has(actor.id)) && live?.id === actor.id && live.modelId === actor.modelId;
}

export function canEditStageHands(h: Host, actor: StudioStageModel, targets: readonly Side[]) {
  if (!isStagePoseTarget(h, actor)) return false;
  if (!targets.length) return true;
  const held = readStageHeldProps(h, actor.id);
  return targets.every(side => !held[side]);
}

function armJointSide(name: string): Side | undefined {
  const arm = /^(?:mixamorig:?)?(Left|Right)(?:Arm|ForeArm|Hand(?:(?:Thumb|Index|Middle|Ring|Pinky)[1-4])?)$/u.exec(name);
  if (arm) return arm[1] === "Left" ? "left" : "right";
}

/** 잠그거나 숨긴 소품은 다시 쥐지 않는다. keepHeldPose가 독립적으로 바꿀 수 있는 관절만 초기화한다. */
export function stageProtectedPoseReset(
  h: Host & { readonly effectivelyVisibleLayerIds?: ReadonlySet<string> },
  actor: StudioStageModel, joints: readonly Joint[],
) {
  const pose = actor.pose;
  if (!pose) return;
  const held = readStageHeldProps(h, actor.id);
  if (!sides.some(side => {
    const prop = held[side];
    return prop && (prop.locked || prop.visible === false || h.effectivelyVisibleLayerIds?.has(prop.id) === false);
  })) return;

  const independent = new Set<string>();
  for (const joint of joints) {
    if (joint.key !== joint.canonicalKey) continue;
    const side = armJointSide(joint.name);
    if (side ? !held[side] : /^(?:mixamorig:?)?(?:Neck|Head)$/u.test(joint.name)) independent.add(joint.canonicalKey);
  }
  const kept = pose.joints.filter(joint => !independent.has(joint.jointKey));
  return {
    freeSide: sides.find(side => !held[side]),
    canReset: kept.length < pose.joints.length,
    // 소품을 분리하거나 손을 바꾼 직후에는 이전 자세를 덮지 않는다. 관절만 넘겨 이력 한 건으로 기록한다.
    update: (current: StudioBg3dPoseLayer) => current === pose ? { joints: kept, soleLift: current.soleLift } : current,
  };
}

/** 전문가 탭은 손가락 끝과 같은 뼈의 다른 스킨 키도 노출한다. 쥐기 계산에서 쓰는 뼈만 구분한다. */
export function stageHeldJointSide(h: Host, actorId: string, joints: readonly Joint[], key: string) {
  const held = readStageHeldProps(h, actorId);
  if (!held.left && !held.right) return;
  const selected = joints.find(joint => joint.key === key);
  if (!selected) return;
  const joint = selected.key === selected.canonicalKey ? selected : joints.find(item => item.key === selected.canonicalKey);
  const side = joint && armJointSide(joint.name);
  return side && held[side] ? side : undefined;
}

/** 전문가 탭은 다중 선택의 첫 개체를 편집한다. 같은 순번의 다른 배역이나 다른 관절로 입력을 넘기지 않는다. */
export function canEditStagePoseJoint(
  h: Host & { readonly selectedPoseRigSelection: StudioBg3dResolvedRigSelection | null },
  actor: StudioStageModel, joints: readonly Joint[], selection: StudioBg3dResolvedRigSelection,
) {
  const ids = h.selectedIdsRef?.current ?? h.selectedIds;
  const current = h.selectedPoseRigSelection;
  if (ids?.values().next().value !== actor.id || current?.modelId !== actor.id || selection.modelId !== actor.id
    || current.canonicalKey !== selection.canonicalKey) return false;
  const models = h.getCustomModels?.() ?? h.physicsRuntimeSourceRef?.current?.customModels ?? h.customModels ?? [];
  const live = models.find(model => model.id === actor.id);
  if (!live || live.modelId !== actor.modelId || live.locked || live.visible === false) return false;
  return !stageHeldJointSide({ customModels: models }, actor.id, joints, selection.key);
}
