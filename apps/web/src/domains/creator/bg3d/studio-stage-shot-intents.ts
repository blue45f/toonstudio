import { STUDIO_STAGE_COMIC_PANEL_BEATS } from "./studio-stage-comic-cut-director";
import { applyStageActingPose, editableStageCharacter } from "./studio-stage-character-controls";
import { resolveStageCast, stageDialoguePlacementIssue, type StageDialogueSelection } from "./studio-stage-dialogue-pair";
import { hasDrawingPalmContact } from "./studio-stage-drawing-palm-contact";
import { hasStageHeldProp, isStagePoseTarget } from "./studio-stage-grip-occupancy";
import { highFiveShoulder } from "./studio-stage-high-five-shoulder";
import { buildStagePoseJointOverrides, resolveStageHumanoidJointMap, STUDIO_STAGE_ACTING_POSE_PRESETS } from "./studio-stage-pose-presets";
import type { StageActorShot } from "./studio-bg3d-camera-composition";
import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import type { StageRecastCache } from "./studio-stage-recast-target";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";

const beatPose = (id: string) => STUDIO_STAGE_COMIC_PANEL_BEATS.find(beat => beat.id === id)?.suggestedPoseId;

// 연기 프리셋은 정밀 편집과 공유한다. 구도는 고정 시점 대신 현재 배역을 기준으로 계산한다.
export const STAGE_SHOT_INTENTS = [
  { id: "conversation", labelKo: "대화 시작", labelEn: "Start talking",
    poseId: beatPose("beat-ots-dialogue"), solo: "waistUp", pair: ["dialogue", "dialogue"] },
  { id: "surprise", labelKo: "깜짝 놀람", labelEn: "Startled",
    poseId: "surprised-step-back", solo: "hands", pair: ["handsA", "handsB"] },
  { id: "showObject", labelKo: "물건 보여 주기", labelEn: "Show an object",
    poseId: beatPose("beat-action-callout"), solo: "hands", pair: ["handsA", "handsB"] },
  { id: "resolve", labelKo: "결심", labelEn: "Resolve",
    poseId: beatPose("beat-low-heroic"), solo: "waistUp", pair: ["speakerA", "speakerB"] },
] as const;
export type StageShotIntentId = typeof STAGE_SHOT_INTENTS[number]["id"];
type Host = StudioBg3dSceneAssistantHost & Pick<StudioUnifiedStageHostLike, "dollyZoom"> & Partial<Pick<StageRecastCache, "modelRootCacheRef">>;
type Actor = ReturnType<typeof resolveStageCast>["pair"][number];
type MotionIssue = "select" | "linked" | "locked" | "held" | "contact" | "rig" | "stale";

function motionIssue(h: Host, actor: Actor): MotionIssue | null {
  const model = actor.model;
  if (!model) return "linked";
  if (actor.locked || model.linkedSourceId || model.parentId) return "locked";
  const ids = h.selectedIdsRef?.current ?? h.selectedIds;
  if (!ids?.has(model.id) || ids.size !== 1 || !isStagePoseTarget(h, model)) return "select";
  const models = h.getCustomModels?.() ?? h.physicsRuntimeSourceRef?.current?.customModels ?? h.customModels ?? [];
  if (hasStageHeldProp(models, model.id)) return "held";
  const selected = editableStageCharacter(h);
  const cached = h.selectedModelCacheEntry;
  if (!selected || selected.id !== model.id || selected.modelId !== model.modelId
    || cached && (cached.record.id !== model.modelId || actor.contentHash && cached.record.contentHash !== actor.contentHash)) return "stale";
  const joints = h.selectedModelJoints;
  if (!joints?.length || !h.updateCustomModelPose || model.pose && (!model.pose.enabled || model.pose.weight !== 1)
    || ("animation" in model && model.animation) || ("constraints" in model && model.constraints)) return "rig";
  if (model.pose?.joints.length && (highFiveShoulder(joints, model.pose.joints) || hasDrawingPalmContact(h))) return "contact";
  const slots = resolveStageHumanoidJointMap(joints);
  if (!slots.has("leftUpperArm") || !slots.has("rightUpperArm") || !slots.has("leftLowerArm") || !slots.has("rightLowerArm")) return "rig";
  return null;
}

function unavailable(h: Host) {
  return !h.open || h.frozenCut || h.cameraFrameLocked || h.actorDetailPreview || !h.updateCameraLens || h.isTransforming
    || h.isCapturing || h.captureInFlightRef?.current || h.renderingThumbnail || h.isRestoringScene || h.isBatchRenderingShots
    || h.isUploadingModel || h.applyingTemplateId || h.deletingModelId || h.physicsInteractionLocked || h.immersiveSceneActive
    || h.placementActive || h.placementSession?.phase === "preview" || h.placementSessionRef?.current?.phase === "preview"
    || h.dollyZoom?.isActive() || (h.readinessState && h.readinessState.phase !== "ready");
}

/** 추천을 펼친 때와 실행 직전에 같은 배역·선택·원본을 확인한다. 저장한 대화 상대를 다른 사람으로 대체하지 않는다. */
export function readStageShotIntent(h: Host, selection: StageDialogueSelection | undefined, id: StageShotIntentId) {
  const models = h.getCustomModels?.() ?? h.physicsRuntimeSourceRef?.current?.customModels ?? h.customModels;
  const cast = resolveStageCast(h, selection, models);
  const intent = STAGE_SHOT_INTENTS.find(item => item.id === id);
  const actor = cast.pair.find(item => item.key === cast.selected?.key) ?? cast.slots[0];
  if (!actor || !intent || cast.stale || !cast.pair.length) return null;
  const index = actor === cast.pair[1] ? 1 : 0;
  const choice: StageActorShot = cast.pair.length === 1 ? intent.solo : intent.pair[index];
  const pose = STUDIO_STAGE_ACTING_POSE_PRESETS.find(item => item.id === intent.poseId);
  const selectedIds = h.selectedIdsRef?.current ?? h.selectedIds;
  const key = JSON.stringify([h.sharedStageSessionScopeKey, h.cutWorkId, h.cutDocumentKey, h.cutCopy?.frameId, id,
    cast.pair.map(item => [item.key, item.model?.modelId, item.linked?.runtimeKey, item.linked?.placementHash]),
    actor.key, [...(selectedIds ?? [])].sort()]);
  const live = h.getSelectedCustomModel?.();
  const changed = h.getSelectedCustomModel && h.selectedCustomModel
    && (live?.id !== h.selectedCustomModel.id || live?.modelId !== h.selectedCustomModel.modelId);
  const blocked = !!changed || !!unavailable(h) || cast.pair.some(item => item.status !== "ready" || item.previewOnly || stageDialoguePlacementIssue(item)
    || (item.model && models?.filter(model => model.id === item.model?.id).length !== 1));
  const issue: MotionIssue | null = pose && !blocked ? motionIssue(h, actor) : "rig";
  return { key, cast, actor, intent, choice, pose, blocked, issue, selection };
}

export type StageShotIntentPlan = NonNullable<ReturnType<typeof readStageShotIntent>>;

export function currentStageShotIntent(h: Host, proposed: StageShotIntentPlan) {
  const current = readStageShotIntent(h, proposed.selection, proposed.intent.id);
  return !proposed.blocked && !current?.blocked && current?.key === proposed.key ? current : null;
}

/** 동작과 카메라는 각각 한 번씩 되돌린다. 다음 구도 명령은 그려진 새 자세에서 다시 측정한다. */
export function applyStageShotIntentPose(h: Host, proposed: StageShotIntentPlan) {
  const plan = currentStageShotIntent(h, proposed);
  const joints = h.selectedModelJoints;
  if (!plan || proposed.issue || plan.issue || !plan.pose || !plan.actor.model || !joints?.length) return false;
  const overrides = buildStagePoseJointOverrides(joints, plan.pose);
  return applyStageActingPose(h, plan.actor.model.id, plan.pose, overrides);
}
