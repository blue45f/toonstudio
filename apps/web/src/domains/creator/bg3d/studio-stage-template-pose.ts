import type { TemplateActorSlotSpec, TemplateTransferResult } from "./studio-bg3d-ground-snap-and-template-transfer";
import { applyStagePose, editableStageCharacter } from "./studio-stage-character-controls";
import {
  buildStagePoseJointOverrides,
  resolveStageHumanoidJointMap,
  STUDIO_STAGE_ACTING_POSE_PRESETS,
} from "./studio-stage-pose-presets";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";

export type StageTemplateTransfer = (request: TemplateTransferResult & {
  readonly slot: TemplateActorSlotSpec;
}) => string | void;
export type StageTemplateSupport = (slot: TemplateActorSlotSpec) => boolean;

interface JointRotation {
  readonly jointKey: string;
  readonly rotation: readonly [number, number, number, number];
}

/** 배경·동선·표정은 유지하고 현재 모델에 연결된 상체 관절만 한 번에 편집한다. */
function planTemplatePose(h: StudioUnifiedStageHostLike, slot: TemplateActorSlotSpec) {
  const dialogue = slot.slotId === "tpl-dialogue-confront";
  if (!dialogue && slot.slotId !== "tpl-window-lean") return "이 예시는 장면에 직접 적용할 수 없어요.";
  if (h.frozenCut || h.selectedCustomModel?.locked) return "장면이나 인물이 잠겨 있어요.";
  if (h.isCapturing || h.isRestoringScene || h.isTransforming || h.placementActive || h.isUploadingModel
    || h.isBatchRenderingShots || h.physicsInteractionLocked || h.applyingTemplateId || h.deletingModelId
    || h.captureInFlightRef?.current || h.dollyZoom?.isActive()) return "현재 작업을 마친 뒤 다시 선택하세요.";
  const selected = editableStageCharacter(h);
  if (!selected || !h.updateCustomModelPose) return "관절을 움직일 수 있는 인물을 한 명 선택하세요.";
  const descriptors = h.selectedModelJoints ?? [];
  const joints = resolveStageHumanoidJointMap(descriptors);
  const overrides: JointRotation[] = [];
  for (const name of ["spine", "head"] as const) {
    const joint = joints.get(name);
    const rotation = slot.performance.boneRotations[name];
    if (!joint || rotation?.length !== 4) return "이 인물의 허리와 머리 관절을 모두 찾지 못했어요.";
    const length = Math.hypot(...rotation);
    if (!Number.isFinite(length) || length < 1e-6) return "포즈의 회전 값을 확인해 주세요.";
    const [x, y, z, w] = rotation;
    overrides.push({ jointKey: joint.key, rotation: [x / length, y / length, z / length, w / length] });
  }
  if (dialogue) {
    // 팔을 내린 모델과 뻗은 모델의 어깨 기준각이 달라 기존 대화 연기의 리그별 보정을 재사용한다.
    const preset = STUDIO_STAGE_ACTING_POSE_PRESETS.find(item => item.id === "dialogue-explain");
    const upper = joints.get("rightUpperArm");
    const lower = joints.get("rightLowerArm");
    if (!preset || !upper || !lower) return "대화 동작에 필요한 오른팔 관절을 모두 찾지 못했어요.";
    const arms = buildStagePoseJointOverrides(descriptors, preset)
      .filter(joint => joint.jointKey === upper.key || joint.jointKey === lower.key);
    if (arms.length !== 2) return "이 인물의 오른팔 관절을 확인할 수 없어요.";
    overrides.push(...arms);
  }
  const keys = new Set(overrides.map(joint => joint.jointKey));
  if (keys.size !== overrides.length || keys.has("")) return "이 인물의 관절을 구분할 수 없어요.";
  return { id: selected.id, name: selected.name?.trim() || "선택한 인물", keys, overrides };
}

export function supportsStageTemplatePose(h: StudioUnifiedStageHostLike, slot: TemplateActorSlotSpec) {
  return typeof planTemplatePose(h, slot) !== "string";
}

export function applyStageTemplatePose(h: StudioUnifiedStageHostLike, slot: TemplateActorSlotSpec): string {
  const plan = planTemplatePose(h, slot);
  const sample = slot.slotId === "tpl-dialogue-confront" ? "상대에게 몸을 돌려 오른팔로 대화하는 자세"
    : slot.slotId === "tpl-window-lean" ? "허리와 고개를 옆으로 기울이는 자세" : slot.labelKo;
  const preview = `미리보기 · ${sample}`;
  if (typeof plan === "string") return `${preview} · ${plan}`;
  let updated = false;
  const applied = applyStagePose(h, plan.id, current => {
    updated = true;
    return { joints: [...current.joints.filter(item => !plan.keys.has(item.jointKey)), ...plan.overrides] };
  });
  return updated && applied
    ? `${plan.name}에 ‘${slot.labelKo}’ 상체 포즈를 적용했어요. 손·표정·조명은 유지했어요.`
    : `${preview} · 현재 포즈가 같거나 편집할 수 없어 장면을 유지했어요.`;
}
