import { Quaternion, Vector3 } from "three";

import { measureSubject } from "./studio-bg3d-camera-composition";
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

// 실제 머리 관절이 없으면 렌더링된 신체 높이, 모델을 측정할 수 없으면 장면의 배치값을 쓴다.
function headPosition(h: Host, actor: StageDialogueActor) {
  const measured = measureSubject(h, actor, true);
  const base = measured?.base ?? actor.position;
  const height = measured?.height ?? actor.height;
  const head: Vec3 = measured?.anchors?.head ?? [base[0], base[1] + height * 0.9, base[2]];
  const yaw = measured?.yaw ?? actor.yaw;
  return height > 0 && head.every(Number.isFinite) && Number.isFinite(yaw) ? { head, yaw } : null;
}

function cameraPosition(h: Host): Vec3 | undefined {
  // 한 번의 클릭으로 시점도 바꾸면 React가 보유한 원고 카메라는 아직 이전 위치다.
  const view = h.viewportApiRef?.current?.readFramingState?.()?.view;
  if (view) return view.position;
  const camera = h.captureRef?.current?.camera;
  if (camera?.isCamera) return camera.getWorldPosition(camera.position.clone()).toArray();
  return h.sceneBaseDocument?.camera?.position;
}

function gazeOverrides(
  h: Host, actor: StageDialogueActor, partner: StageDialogueActor | undefined,
  body: ReturnType<typeof buildStagePoseJointOverrides>,
) {
  const from = headPosition(h, actor);
  const target = partner ? headPosition(h, partner)?.head : cameraPosition(h);
  if (!from || !target?.every(Number.isFinite)
    || Math.hypot(target[0] - from.head[0], target[2] - from.head[2]) < 1e-4) return [];
  // 몸통을 돌린 연기에서 같은 각도를 목에 다시 더하지 않는다. 이번에 고른 포즈를 우선한다.
  const joints = h.selectedModelJoints ?? [];
  const slots = resolveStageHumanoidJointMap(joints);
  const pose = h.selectedCustomModel?.pose;
  const weight = pose?.enabled && pose.weight > 0 ? pose.weight : 1;
  const local = new Vector3(...target).sub(new Vector3(...from.head))
    .applyAxisAngle(new Vector3(0, 1, 0), -from.yaw);
  for (const slot of ["hips", "spine", "chest"] as const) {
    const key = slots.get(slot)?.key;
    if (!key) continue;
    const rotation = body.find(item => item.jointKey === key)?.rotation
      ?? pose?.joints.find(item => item.jointKey === key)?.rotationOffset;
    if (rotation) local.applyQuaternion(new Quaternion().slerp(new Quaternion(...rotation), weight).invert());
  }
  const angles = solveCharacterGazeTrackingAngles({
    actorHeadWorld: [0, 0, 0], actorYawRadians: 0, targetWorld: local.toArray(),
  });
  return buildCharacterGazeJointOverrides(joints, angles);
}

export function applyStageCharacterGaze(h: Host, pair: StageDialoguePair, mode: GazeMode, poseId?: string) {
  if (stageGazeBlocked(h)) return false;
  // 편집 명령이 실행되는 사이 모델이 교체돼도 원래 고른 두 배역을 다른 사람으로 대신하지 않는다.
  const models = h.getCustomModels?.() ?? h.physicsRuntimeSourceRef?.current?.customModels ?? h.customModels;
  const cast = resolveStageCast(h, pair.keys ?? pair.selection, models);
  const focus = stageGazeActors(h, cast);
  if (!focus || focus.actor.key !== pair.cast.selected?.key) return false;
  const { actor, selected, partner, canLook } = focus;
  if (mode === "partner" && (cast.stale || (pair.keys && !partner)
    || (partner && !pair.cast.pair.some(item => item.key === partner.key)))) return false;
  const pose = STUDIO_STAGE_ACTING_POSE_PRESETS.find(item => item.id === poseId);
  const body = pose ? buildStagePoseJointOverrides(h.selectedModelJoints ?? [], pose) : [];
  const gaze = !canLook || mode === "forward" || (mode === "partner" && !partner)
    ? [] : gazeOverrides(h, actor, mode === "partner" ? partner : undefined, body);
  // 같은 관절은 시선이 우선한다. 이번 동작에 없는 수동 관절과 손가락은 원래 값을 남긴다.
  const changes = new Map([...body, ...gaze].map(item => [item.jointKey, item]));
  if (!changes.size) return false;
  return applyStagePose(h, selected.id, current => ({
    joints: [...current.joints.filter(item => !changes.has(item.jointKey)), ...changes.values()],
  }));
}
