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

type GazeFrame = NonNullable<NonNullable<ReturnType<typeof readStageActorEyeline>>["webtoon"]>;

/** 실측한 눈을 기준으로 목표를 찾는다. 화면에 그려진 이전 포즈와 이번에 선택한 몸 연기를 섞지 않는다. */
function webtoonGaze(
  frame: GazeFrame, target: Vec3, joints: NonNullable<Host["selectedModelJoints"]>,
  rotationFor: (key: string) => GazeRotation | undefined, weight: number, headScale: number,
) {
  if (joints.length !== 65) return [];
  const named = new Map(joints.map(joint => [joint.name.replace(/^mixamorig:?/u, ""), joint]));
  const basis = (name: string) => {
    const joint = named.get(name);
    const rest = joint?.restWorldRotation;
    if (!joint?.restPosition?.every(Number.isFinite) || !rest?.every(Number.isFinite) || Math.hypot(...rest) < 1e-6) return;
    return { key: joint.key, position: new Vector3(...joint.restPosition), rotation: new Quaternion(...rest).normalize() };
  };
  const neck = basis("Neck"), head = basis("Head");
  if (!neck || !head) return [];
  const faceJoints = joints.filter(item => item.key === neck.key || item.key === head.key);
  const goal = new Vector3(...target).applyMatrix4(frame.worldToModel);
  // 상위 관절부터 바인드 자세의 피벗 주위로 되감는다. Spine1과 Spine2는 서로 다른 수동 보정을 가질 수 있다.
  for (const name of ["Hips", "Spine", "Spine1", "Spine2"]) {
    const parent = basis(name);
    if (!parent) return [];
    const saved = rotationFor(parent.key);
    if (!saved) continue;
    if (!saved.every(Number.isFinite) || Math.hypot(...saved) < 1e-6) return [];
    const local = new Quaternion().slerp(new Quaternion(...saved).normalize(), weight);
    const undo = parent.rotation.clone().multiply(local.invert()).multiply(parent.rotation.invert());
    goal.sub(parent.position).applyQuaternion(undo).add(parent.position);
  }
  goal.sub(neck.position);
  const pivot = head.position.sub(neck.position);
  // 월드 눈 위치에는 이미 머리 배율이 들어 있다. 중립 자세에서 잰 홍채 변위에만 배율을 적용한다.
  const eye = frame.offset.clone().multiplyScalar(headScale);
  // 시선축 위의 깊이는 목표까지의 거리만 검사하고 회전은 수직·수평 편차로 푼다.
  const depth = eye.z;
  eye.z = 0;
  const aim = goal.clone().sub(pivot).sub(eye);
  if (aim.z < -1e-6) return [];
  let result: ReturnType<typeof buildCharacterGazeJointOverrides> = [];
  for (let i = 0; i < 6; i += 1) {
    if (!aim.toArray().every(Number.isFinite) || Math.hypot(aim.x, aim.z) < 1e-4
      || aim.lengthSq() <= depth ** 2) return [];
    const angles = solveCharacterGazeTrackingAngles({
      actorHeadWorld: [0, 0, 0], actorYawRadians: 0, targetWorld: aim.toArray(),
    });
    result = buildCharacterGazeJointOverrides(faceJoints, angles);
    const [n, h] = result;
    if (n?.jointKey !== neck.key || h?.jointKey !== head.key) return [];
    const origin = eye.clone().applyQuaternion(new Quaternion(...h.rotation)).add(pivot)
      .applyQuaternion(new Quaternion(...n.rotation));
    aim.copy(goal).sub(origin);
  }
  return result.map(({ jointKey, rotation }) => {
    // 모델의 +Z를 기준으로 푼 회전을 각 뼈의 로컬 축에 저장한다.
    const rest = jointKey === head.key ? head.rotation : neck.rotation;
    const offset = rest.clone().invert().multiply(new Quaternion(...rotation)).multiply(rest).normalize();
    return { jointKey, rotation: storedGazeRotation(offset.toArray(), weight) };
  });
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
  const pose = h.selectedCustomModel?.pose;
  if (pose && (!Number.isFinite(pose.weight) || pose.weight < 0 || pose.weight > 1)) return [];
  const weight = pose?.enabled && pose.weight > 0 ? pose.weight : 1;
  const rotationFor = (key: string) => body.find(item => item.jointKey === key)?.rotation
    ?? pose?.joints.find(item => item.jointKey === key)?.rotationOffset;
  if (from.webtoon) {
    return webtoonGaze(from.webtoon, target, joints, rotationFor, weight, actor.model?.bodyProportions?.headScale ?? 1);
  }
  // 월드 방향을 인물 축으로 되돌릴 때 부모의 회전과 비균일 배율도 함께 제거한다.
  const local = delta.transformDirection(from.worldToActor);
  const slots = resolveStageHumanoidJointMap(joints);
  for (const slot of ["hips", "spine", "chest"] as const) {
    const key = slots.get(slot)?.key;
    if (!key) continue;
    const rotation = rotationFor(key);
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
