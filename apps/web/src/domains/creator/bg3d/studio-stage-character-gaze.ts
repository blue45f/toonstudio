import { Quaternion, Vector3 } from "three";

import { readStageActorEyeline } from "./studio-stage-actor-eyeline";
import { applyStagePose, editableStageCharacter } from "./studio-stage-character-controls";
import {
  buildCharacterGazeJointOverrides,
  solveCharacterGazeTrackingAngles,
  type ComicPanelBeatPreset,
} from "./studio-stage-comic-cut-director";
import { resolveStageCast, type StageDialogueActor } from "./studio-stage-dialogue-pair";
import {
  buildStagePoseJointOverrides,
  resolveStageHumanoidJointMap,
  STUDIO_STAGE_ACTING_POSE_PRESETS,
} from "./studio-stage-pose-presets";
import type { StudioUnifiedStageHostLike as Host } from "./studio-unified-stage-inspector-types";
import type { StageDialoguePair } from "./useStageDialoguePair";

type Vec3 = StageDialogueActor["position"];
type GazeMode = ComicPanelBeatPreset["gazeTargetMode"];

export function stageGazeBlocked(h: Host) {
  return Boolean(h.frozenCut || h.isTransforming || h.placementActive || h.physicsInteractionLocked
    || h.captureInFlightRef?.current || h.dollyZoom?.isActive());
}

/** 선택하지 않은 배역이나 원고에 연결된 인물은 시선의 목표로만 사용한다. */
export function stageGazeActors(h: Host, cast: StageDialoguePair["cast"]) {
  const selected = editableStageCharacter(h);
  const actor = cast.selected;
  const ids = h.selectedIdsRef?.current;
  if (!selected || !actor || actor.model?.id !== selected.id || actor.model.modelId !== selected.modelId
    || actor.status !== "ready" || actor.locked || !h.updateCustomModelPose
    || (ids && (ids.size !== 1 || !ids.has(selected.id)))) return null;
  const slots = resolveStageHumanoidJointMap(h.selectedModelJoints ?? []);
  const partner = cast.pair.some(item => item.key === actor.key)
    ? cast.pair.find(item => item.id !== actor.id && item.status === "ready") : undefined;
  return { actor, selected, partner, canLook: slots.has("neck") || slots.has("head") };
}

function cameraPosition(h: Host): Vec3 | undefined {
  // 한 번의 클릭으로 시점도 바꾸면 React가 보유한 원고 카메라는 아직 이전 위치다.
  const view = h.viewportApiRef?.current?.readFramingState?.()?.view;
  if (view) return view.position;
  const camera = h.captureRef?.current?.camera;
  if (camera?.isCamera) return camera.getWorldPosition(camera.position.clone()).toArray();
  return h.sceneBaseDocument?.camera?.position;
}

type GazeRotation = ReturnType<typeof buildCharacterGazeJointOverrides>[number]["rotation"];

/** 렌더러가 포즈 강도로 구면 보간한 뒤 목표각에 닿도록 시선 관절만 역산한다. */
function storedGazeRotation(rotation: GazeRotation, weight: number): GazeRotation {
  if (weight === 1) return rotation;
  const [x, y, z, w] = rotation;
  const sinHalf = Math.hypot(x, y, z);
  if (sinHalf < 1e-10) return rotation;
  // 매우 약한 포즈에서 180도를 넘겨 저장하면 보간이 반대쪽 짧은 경로로 뒤집힌다.
  const half = Math.min(Math.PI / 2 - 1e-6, Math.atan2(sinHalf, w) / weight);
  const scale = Math.sin(half) / sinHalf;
  return [x * scale, y * scale, z * scale, Math.cos(half)];
}

function gazeOverrides(
  h: Host, actor: StageDialogueActor, partner: StageDialogueActor | undefined,
  body: ReturnType<typeof buildStagePoseJointOverrides>,
) {
  const from = readStageActorEyeline(h, actor);
  const target = partner ? readStageActorEyeline(h, partner)?.point : cameraPosition(h);
  if (!from || !target?.every(Number.isFinite)) return [];
  const delta = new Vector3(...target).sub(new Vector3(...from.point));
  // 눈 바로 앞 5cm 이내나 머리의 수직 축 위에서는 작은 움직임에도 좌우가 반전될 수 있다.
  if (delta.lengthSq() < 0.05 ** 2 || Math.hypot(delta.x, delta.z) < 1e-4) return [];
  // 몸통을 돌린 연기에서 같은 각도를 목에 다시 더하지 않는다. 이번에 고른 포즈를 우선한다.
  const joints = h.selectedModelJoints ?? [];
  const slots = resolveStageHumanoidJointMap(joints);
  const pose = h.selectedCustomModel?.pose;
  if (pose && (!Number.isFinite(pose.weight) || pose.weight < 0 || pose.weight > 1)) return [];
  const weight = pose?.enabled && pose.weight > 0 ? pose.weight : 1;
  // 월드 방향을 인물 축으로 되돌릴 때 부모의 회전과 비균일 배율도 함께 제거한다.
  const local = delta.transformDirection(from.worldToActor);
  for (const slot of ["hips", "spine", "chest"] as const) {
    const key = slots.get(slot)?.key;
    if (!key) continue;
    const rotation = body.find(item => item.jointKey === key)?.rotation
      ?? pose?.joints.find(item => item.jointKey === key)?.rotationOffset;
    if (rotation) local.applyQuaternion(new Quaternion().slerp(new Quaternion(...rotation).normalize(), weight).invert());
  }
  // 몸통 뒤의 목표로 목만 꺾지 않는다. 정확히 옆에 있는 목표는 관절 한계까지 허용한다.
  if (!local.toArray().every(Number.isFinite) || local.z < -1e-6 || Math.hypot(local.x, local.z) < 1e-4) return [];
  const angles = solveCharacterGazeTrackingAngles({
    actorHeadWorld: [0, 0, 0], actorYawRadians: 0, targetWorld: local.toArray(),
  });
  return buildCharacterGazeJointOverrides(joints, angles).map(joint => ({
    ...joint, rotation: storedGazeRotation(joint.rotation, weight),
  }));
}

export function applyStageCharacterGaze(h: Host, pair: StageDialoguePair, mode: GazeMode, poseId?: string) {
  if (stageGazeBlocked(h)) return false;
  // 편집 명령이 실행되는 사이 모델이 교체돼도 원래 고른 두 배역을 다른 사람으로 대신하지 않는다.
  const models = h.getCustomModels?.() ?? h.physicsRuntimeSourceRef?.current?.customModels ?? h.customModels;
  const cast = resolveStageCast(h, pair.keys ?? pair.selection, models);
  const focus = stageGazeActors(h, cast);
  if (!focus || focus.actor.key !== pair.cast.selected?.key) return false;
  const { actor, selected, partner, canLook } = focus;
  if (mode === "partner" && (cast.stale || !partner
    || !pair.cast.pair.some(item => item.key === partner.key && item.status === "ready"))) return false;
  const pose = STUDIO_STAGE_ACTING_POSE_PRESETS.find(item => item.id === poseId);
  const body = pose ? buildStagePoseJointOverrides(h.selectedModelJoints ?? [], pose) : [];
  const gaze = !canLook || mode === "forward"
    ? [] : gazeOverrides(h, actor, mode === "partner" ? partner : undefined, body);
  if (canLook && mode !== "forward" && !gaze.length) return false;
  // 같은 관절은 시선이 우선한다. 이번 동작에 없는 수동 관절과 손가락은 원래 값을 남긴다.
  const changes = new Map([...body, ...gaze].map(item => [item.jointKey, item]));
  if (!changes.size) return false;
  const applied = applyStagePose(h, selected.id, current => ({
    joints: [...current.joints.filter(item => !changes.has(item.jointKey)), ...changes.values()],
  }));
  if (applied && mode === "partner" && gaze.length) pair.remember();
  return applied;
}
