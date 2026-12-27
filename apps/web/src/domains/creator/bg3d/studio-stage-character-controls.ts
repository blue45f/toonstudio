import { reflectStageBody } from "./studio-stage-body-reflection";
import { buildStageActingHandOverrides, mirrorStageActingHands, stageActingHandChange } from "./studio-stage-acting-hand";
import { isStagePoseTarget, readStageHeldProps } from "./studio-stage-grip-occupancy";
import { highFiveShoulder } from "./studio-stage-high-five-shoulder";
import { createStageModelResolver, hasStageActingHands, stageWebtoonActorForHash } from "./studio-stage-model-identity";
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
  "selectedCustomModel" | "customModels" | "selectedModelCacheEntry" | "selectedModelJoints" | "updateCustomModelPose" | "finishStageHandGesture" |
  "genericModelClassifications" | "selectedIds" | "selectedIdsRef" | "modelLibrary" | "getCustomModels" | "getSelectedCustomModel" |
  "physicsRuntimeSourceRef" | "attachmentByStorageModelIdRef" | "isCapturing" | "captureInFlightRef" |
  "isRestoringScene" | "isBatchRenderingShots" | "isUploadingModel" | "applyingTemplateId" | "deletingModelId" |
  "physicsInteractionLocked" | "dollyZoom" | "readyCloneIds" | "failedCloneIds"
>;
export type StageFaceHost = StageCharacterPoseHost & Pick<StudioUnifiedStageHostLike,
  "selectedModelMorphTargets" | "updateCustomModelMorph" | "finishStageFaceGesture">;
type Host = StageFaceHost;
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

export function applyStagePose(h: Host, id: string, update: PoseUpdater, edit?: "hand-drag") {
  if (!h.updateCustomModelPose || !canEdit(h, id)) return false;
  const layer = h.selectedCustomModel?.pose;
  const inactive = layer && (!layer.enabled || layer.weight === 0);
  const patch: PoseUpdater = current => {
    const next = update(current);
    return inactive ? { ...next, enabled: true, weight: 1 } : next;
  };
  const changed: unknown = edit ? h.updateCustomModelPose(id, patch, edit) : h.updateCustomModelPose(id, patch);
  return changed !== false;
}

/** 전신 포즈를 바꿔도 손가락이나 의상 등 사용자가 별도로 조절한 관절은 남긴다. */
export function stageBodyPosePatch(
  joints: readonly StageJointDescriptorLike[],
  overrides: readonly { readonly jointKey: string; readonly rotation: readonly [number, number, number, number] }[],
): PoseUpdater {
  const bodyKeys = new Set([...resolveStageHumanoidJointMap(joints).values()].map(joint => joint.key));
  return current => {
    const shoulder = highFiveShoulder(joints, current.joints);
    return {
      soleLift: 0,
      joints: [...current.joints.filter(item => !bodyKeys.has(item.jointKey) && item.jointKey !== shoulder?.key), ...overrides],
    };
  };
}

function withActingHands(pose: readonly StudioBg3dJointPoseOverride[], changes: ReturnType<typeof stageActingHandChange>) {
  if (!changes.length) return pose;
  const hand = new Map(changes.map(item => [item.jointKey, item.rotation]));
  return pose.map(item => {
    const rotationOffset = hand.get(item.jointKey);
    return rotationOffset ? { ...item, rotationOffset } : item;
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
  if ((actor.pose && (!actor.pose.enabled || actor.pose.weight !== 1))
    || !hasStageActingHands(createStageModelResolver(h)(actor).contentHash)) {
    return applyStagePose(h, id, body);
  }
  const held = readStageHeldProps(h, id);
  return applyStagePose(h, id, current => {
    // 전신 초기화 직후만 처음 배치와 같은 양손을 만든다. 소품을 잠시 풀어 빈 자세가 된 경우는 제외한다.
    if (!current.joints.length && !held.left && !held.right) {
      return { soleLift: 0, joints: [...overrides, ...buildStageActingHandOverrides(joints, preset.id)] };
    }
    const changes = stageActingHandChange(joints, current.joints, preset.id, !!held.right);
    return body({ joints: withActingHands(current.joints, changes) });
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
  const reflected = reflectStageBody(resolveStageHumanoidJointMap(joints), pose);
  const shoulder = highFiveShoulder(joints, pose);
  return shoulder ? reflected.map(joint => joint.jointKey === shoulder.key ? shoulder.opposite : joint) : reflected;
}

/** 양손에 소품을 들었더라도 소품을 잠시 푼 상태의 관절만 반전한다. */
export function stageMirrorPosePatch(joints: readonly StageJointDescriptorLike[], h?: Host) {
  const actor = h?.selectedCustomModel;
  const held = h && actor && readStageHeldProps(h, actor.id);
  const mirrorPoint = h && actor && !held?.left && !held?.right && isStagePoseTarget(h, actor)
    && actor.pose?.enabled && actor.pose.weight === 1 && h.selectedModelJoints === joints
    && hasStageActingHands(createStageModelResolver(h)(actor).contentHash);
  return (current: { readonly joints: readonly StudioBg3dJointPoseOverride[] }) => {
    const reflected = mirrorStageBodyPose(joints, current.joints);
    return { joints: mirrorPoint ? withActingHands(reflected, mirrorStageActingHands(joints, current.joints)) : reflected };
  };
}

const faceControls = [
  { field: "innerBrow", ko: "눈썹 안쪽", en: "Inner brows" },
  { field: "leftEyebrow", ko: "왼쪽 눈썹", en: "Left brow" },
  { field: "rightEyebrow", ko: "오른쪽 눈썹", en: "Right brow" },
  { field: "bothEyes", ko: "양쪽 눈 감기", en: "Close both eyes" },
  { field: "leftEye", ko: "왼쪽 눈 감기", en: "Close left eye" },
  { field: "rightEye", ko: "오른쪽 눈 감기", en: "Close right eye" },
  { field: "mouth", ko: "입꼬리", en: "Mouth corners" },
  { field: "jaw", ko: "입 벌리기", en: "Open mouth" },
] as const;

type FaceField = typeof faceControls[number]["field"];
type MorphWeight = { readonly key: string; readonly weight: number };

function faceChannel(target: StageMorphTargetLike): { field: FaceField; down: boolean } | null {
  const label = (target.name.trim() || target.key).toLowerCase();
  const name = label.replace(/[_.:\s-]/gu, "");
  if (name === "facsbrowinnerup" || name === "facsbrowdown") {
    return { field: "innerBrow", down: name === "facsbrowdown" };
  }
  if (/(?:mouthfrown|mouthsmile)(?:left|right|l|r)?$/u.test(name) || /fclmth(?:happy|joy)$/u.test(name)) {
    return { field: "mouth", down: name.includes("mouthfrown") };
  }
  if (/(?:jawopen|mouthopen|fclmth(?:a|aa)|^aa)$/u.test(name)) return { field: "jaw", down: false };
  const left = /(?:left|l$)/u.test(name);
  const right = /(?:right|r$)/u.test(name);
  if (!left && !right && /(?:^|[_.:\s-])(?:blink|eyeblink|eye[_.:\s-]?close|closeeyes)$/u.test(label)) {
    return { field: "bothEyes", down: false };
  }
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
export function resolveStageFaceSupport(targets: readonly StageMorphTargetLike[], hash?: string | null) {
  const actor = stageWebtoonActorForHash(hash);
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
  const matches = STUDIO_STAGE_EXPRESSION_PRESETS.map(preset => {
    const weights = buildStageExpressionMorphWeights(targets, preset);
    // 눈썹이 앞머리에 가리거나 컷 안의 얼굴이 작아도 두 감정을 입가로 구별한다.
    // 실제 VRM의 표정 바인딩과 가져온 얼굴의 강도는 그대로 둔다.
    if (!actor || (preset.id !== "sorrow" && preset.id !== "angry")) return { preset, weights };
    const sad = preset.id === "sorrow";
    const corner = sad ? 1 : actor === "sian" || actor === "hajun" ? 0.32 : 0.55;
    return {
      preset: { ...preset, labelKo: sad ? "시무룩" : "단호하게", labelEn: sad ? "Sad" : "Firm" },
      weights: weights.map(entry => entry.key === "mesh-0:target-1" ? { ...entry, weight: corner } : entry),
    };
  });
  for (const { weights } of matches) for (const { key } of weights) keys.add(key);
  const presets = matches.filter(({ preset, weights }) => {
    if (preset.id === "neutral") return keys.size > 0;
    // 입을 열거나 눈을 크게 뜰 수 없는 배역에서는 눈썹만 올리는 조작을 놀란 표정으로 안내하지 않는다.
    if (preset.id === "surprised" && weights.length > 0 && weights.every(({ key }) =>
      channels.some(item => item.key === key && item.channel?.field === "innerBrow"))) return false;
    if (preset.id === "angry" && weights.every(({ key }) =>
      channels.some(item => item.key === key && item.channel?.field === "mouth" && item.channel.down))) return false;
    return weights.length > 0;
  });
  return { fields, presets, keys };
}

export function applyStageFaceWeights(
  h: StageFaceHost, id: string, keys: ReadonlySet<string>, weights: readonly MorphWeight[], dragging = false,
) {
  if (!h.updateCustomModelMorph || !keys.size || !canEdit(h, id)) return false;
  if (h.selectedModelMorphTargets) {
    const available = new Set(h.selectedModelMorphTargets.map(target => target.key));
    for (const key of keys) if (!available.has(key)) return false;
  }
  if (weights.some(({ key, weight }) => !keys.has(key) || !Number.isFinite(weight) || weight < 0 || weight > 1)
    || new Set(weights.map(item => item.key)).size !== weights.length) return false;
  const active = weights.filter(item => item.weight > 0);
  return h.updateCustomModelMorph(id, current => {
    const keep = current.targets.filter(target => !keys.has(target.targetKey));
    // 마지막 표정도 지웠으면 빈 변형 레이어가 배역 교체를 막지 않게 한다.
    if (!active.length) return keep.length ? { ...current, targets: keep } : null;
    return {
      enabled: true, weight: current.weight > 0 ? current.weight : 1,
      targets: [...keep, ...active.map(({ key, weight }) => ({ targetKey: key, weightOffset: weight }))],
    };
  }, dragging ? "expression-drag" : "expression") !== false;
}
