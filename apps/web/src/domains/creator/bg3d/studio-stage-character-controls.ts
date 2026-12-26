import { reflectStageBody } from "./studio-stage-body-reflection";
import { stageActingHandChange } from "./studio-stage-acting-hand";
import { isStagePoseTarget, readStageHeldProps } from "./studio-stage-grip-occupancy";
import { createStageModelResolver, stageWebtoonActorForHash } from "./studio-stage-model-identity";
import {
  buildStageExpressionMorphWeights,
  resolveStageHumanoidJointMap,
  STUDIO_STAGE_EXPRESSION_PRESETS,
  type StageJointDescriptorLike, type StudioStageActingPosePreset,
} from "./studio-stage-pose-presets";
import { buildStageHandFingerJointOverrides } from "./studio-stage-proportion-ik-rig";
import type { StageMorphTargetLike, StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";
import type { StudioBg3dJointPoseOverride } from "./studio-bg3d-scene-document-types";

export type StageCharacterPoseHost = Pick<StudioUnifiedStageHostLike,
  "selectedCustomModel" | "customModels" | "selectedModelJoints" | "updateCustomModelPose" |
  "genericModelClassifications" | "selectedIds" | "selectedIdsRef" | "modelLibrary" | "getCustomModels" | "getSelectedCustomModel" |
  "physicsRuntimeSourceRef" | "attachmentByStorageModelIdRef" | "isCapturing" | "captureInFlightRef" |
  "isRestoringScene" | "isBatchRenderingShots" | "isUploadingModel" | "applyingTemplateId" | "deletingModelId" |
  "physicsInteractionLocked" | "dollyZoom" | "readyCloneIds" | "failedCloneIds"
>;
type Host = StageCharacterPoseHost & Pick<StudioUnifiedStageHostLike, "updateCustomModelMorph">;
type PoseUpdater = Parameters<NonNullable<Host["updateCustomModelPose"]>>[1];

/** 관절과 표정 목록은 선택한 개체 한 명의 캐시다. 선택이 바뀌면 다른 개체에 재사용할 수 없다. */
export function editableStageCharacter(h: Host) {
  const selected = h.selectedCustomModel;
  if (!selected?.id || !selected.modelId || selected.locked || selected.visible === false
    || h.selectedIds && (h.selectedIds.size !== 1 || !h.selectedIds.has(selected.id))) return null;
  const current = h.getSelectedCustomModel ? h.getSelectedCustomModel() : selected;
  if (current?.id !== selected.id || current.modelId !== selected.modelId || current.locked || current.visible === false) return null;
  const instances = h.getCustomModels?.() ?? h.physicsRuntimeSourceRef?.current?.customModels ?? h.customModels;
  const matches = instances?.filter(model => model.id === selected.id) ?? [selected];
  const model = matches[0];
  if (!model || matches.length !== 1 || model.modelId !== selected.modelId) return null;
  const identity = createStageModelResolver(h)(model);
  if (identity.locked || identity.kind === "environment" || identity.registeredProp) return null;
  // 가져온 인체 리그는 분류가 아직 없더라도 실제 몸통과 팔이 연결돼 있으면 조작할 수 있다.
  if (identity.kind !== "character") {
    if (h.genericModelClassifications?.has(selected.modelId)) return null;
    const slots = resolveStageHumanoidJointMap(h.selectedModelJoints ?? []);
    if (!slots.has("hips") || !slots.has("leftUpperArm") || !slots.has("rightUpperArm")) return null;
  }
  return selected;
}

function canEdit(h: Host, id: string) {
  return !h.isCapturing && !h.captureInFlightRef?.current && !h.isRestoringScene && !h.isBatchRenderingShots
    && !h.isUploadingModel && !h.applyingTemplateId && !h.deletingModelId && !h.physicsInteractionLocked
    && !h.dollyZoom?.isActive() && editableStageCharacter(h)?.id === id;
}

export function applyStagePose(h: Host, id: string, update: PoseUpdater) {
  if (!h.updateCustomModelPose || !canEdit(h, id)) return false;
  const layer = h.selectedCustomModel?.pose;
  const inactive = layer && (!layer.enabled || layer.weight === 0);
  const changed: unknown = h.updateCustomModelPose(id, (current) => {
    const next = update(current);
    return inactive ? { ...next, enabled: true, weight: 1 } : next;
  });
  return changed !== false;
}

/** 전신 포즈를 바꿔도 손가락이나 의상 등 사용자가 별도로 조절한 관절은 남긴다. */
export function stageBodyPosePatch(
  joints: readonly StageJointDescriptorLike[],
  overrides: readonly { readonly jointKey: string; readonly rotation: readonly [number, number, number, number] }[],
): PoseUpdater {
  const bodyKeys = new Set([...resolveStageHumanoidJointMap(joints).values()].map(joint => joint.key));
  return current => ({
    joints: [...current.joints.filter(item => !bodyKeys.has(item.jointKey)), ...overrides],
  });
}

/** 장면 도우미와 정밀 편집에서 손가락까지 같은 실행 취소 단위로 반영한다. */
export function applyStageActingPose(
  h: Host, id: string, preset: StudioStageActingPosePreset, overrides: Parameters<typeof stageBodyPosePatch>[1],
) {
  const actor = h.selectedCustomModel;
  const joints = h.selectedModelJoints;
  if (!actor || actor.id !== id || !joints || !overrides.length || !isStagePoseTarget(h, actor)) return false;
  const body = stageBodyPosePatch(joints, overrides);
  // 소품을 다시 쥘 때 포저에는 쥐기 전의 손이 전달된다. 실제 점유 상태는 그 전에 확인한다.
  if (!actor.pose?.enabled || actor.pose.weight !== 1 || !stageWebtoonActorForHash(createStageModelResolver(h)(actor).contentHash)) {
    return applyStagePose(h, id, body);
  }
  const rightHeld = !!readStageHeldProps(h, id).right;
  return applyStagePose(h, id, current => {
    const changes = stageActingHandChange(joints, current.joints, preset.id, rightHeld);
    if (!changes.length) return body(current);
    const hand = new Map(changes.map(item => [item.jointKey, item.rotation]));
    const updated = current.joints.map(item => {
      const rotationOffset = hand.get(item.jointKey);
      return rotationOffset ? { ...item, rotationOffset } : item;
    });
    return body({ joints: updated });
  });
}

export function resolveStageHandSupport(joints: readonly StageJointDescriptorLike[]) {
  const supports = (side: "left" | "right") => buildStageHandFingerJointOverrides(joints, {
    side, curl01: 0.5, spread01: 0.2, thumbOpposition01: 0.5,
  }).length > 0;
  const left = supports("left");
  const right = supports("right");
  return { left, right, both: left && right };
}

/** 저장 키는 skin-0:joint-12처럼 방향이 없다. 관절 이름으로 상대편 키를 찾고 양쪽이 있을 때만 맞바꾼다. */
export function mirrorStageBodyPose(
  joints: readonly StageJointDescriptorLike[], pose: readonly StudioBg3dJointPoseOverride[],
) {
  return reflectStageBody(resolveStageHumanoidJointMap(joints), pose);
}

/** 양손에 소품을 들었더라도 소품을 잠시 푼 상태의 관절만 반전한다. */
export function stageMirrorPosePatch(joints: readonly StageJointDescriptorLike[]) {
  return (current: { readonly joints: readonly StudioBg3dJointPoseOverride[] }) =>
    ({ joints: mirrorStageBodyPose(joints, current.joints) });
}

const faceControls = [
  { field: "leftEyebrow", ko: "왼쪽 눈썹", en: "Left brow" },
  { field: "rightEyebrow", ko: "오른쪽 눈썹", en: "Right brow" },
  { field: "leftEye", ko: "왼쪽 눈 감기", en: "Close left eye" },
  { field: "rightEye", ko: "오른쪽 눈 감기", en: "Close right eye" },
  { field: "mouth", ko: "입 표정", en: "Mouth" },
] as const;

type FaceField = typeof faceControls[number]["field"];
type MorphWeight = { readonly key: string; readonly weight: number };

function faceChannel(target: StageMorphTargetLike): { field: FaceField; down: boolean } | null {
  const name = (target.name.trim() || target.key).toLowerCase().replace(/[_.:\s-]/gu, "");
  if (/(?:jawopen|mouthopen|mouthsmile|fclmth(?:a|aa|happy|joy)|^aa)$/u.test(name)) {
    return { field: "mouth", down: false };
  }
  const left = /(?:left|l$)/u.test(name);
  const right = /(?:right|r$)/u.test(name);
  if (left === right) return null;
  if (/(?:brow|fclbrw)/u.test(name)) {
    return { field: left ? "leftEyebrow" : "rightEyebrow", down: /down|angry/u.test(name) };
  }
  if (/(?:blink|wink|eyeclose|closeeye)/u.test(name)) {
    return { field: left ? "leftEye" : "rightEye", down: false };
  }
  return null;
}

/** 지원하는 방향과 모프만 노출하고 의상·체형처럼 무관한 채널의 키는 변경하지 않는다. */
export function resolveStageFaceSupport(targets: readonly StageMorphTargetLike[]) {
  const channels = targets.map(target => ({ key: target.key, channel: faceChannel(target) }));
  const keys = new Set<string>();
  const fields = faceControls.flatMap(control => {
    const positive: string[] = [];
    const negative: string[] = [];
    for (const { key, channel } of channels) {
      if (channel?.field !== control.field) continue;
      keys.add(key);
      (channel.down ? negative : positive).push(key);
    }
    return positive.length || negative.length ? [{ ...control, positive, negative }] : [];
  });
  const matches = STUDIO_STAGE_EXPRESSION_PRESETS.map(preset => ({
    preset, weights: buildStageExpressionMorphWeights(targets, preset),
  }));
  for (const { weights } of matches) for (const { key } of weights) keys.add(key);
  const presets = matches.filter(({ preset, weights }) => weights.length > 0 || (preset.id === "neutral" && keys.size > 0));
  return { fields, presets, keys };
}

export function applyStageFaceWeights(h: Host, id: string, keys: ReadonlySet<string>, weights: readonly MorphWeight[]) {
  if (!h.updateCustomModelMorph || !keys.size || !canEdit(h, id)) return false;
  if (weights.some(({ key, weight }) => !keys.has(key) || !Number.isFinite(weight))) return false;
  return h.updateCustomModelMorph(id, current => ({
    enabled: true, weight: current.weight > 0 ? current.weight : 1,
    targets: [
      ...current.targets.filter(target => !keys.has(target.targetKey)),
      ...weights.map(({ key, weight }) => ({ targetKey: key, weightOffset: weight })),
    ],
  })) !== false;
}
