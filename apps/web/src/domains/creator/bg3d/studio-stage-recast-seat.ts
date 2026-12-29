import { Box3, Group, MathUtils, Quaternion, Vector3, type Object3D } from "three";

import { jsonStructuresEqual, MAX_WORLD_COORDINATE } from "../contracts/studio-bg3d-scene-document-primitives";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import {
  collectStudioBg3dThreeJoints, createStudioBg3dThreePoseController, type StudioBg3dThreeJointDescriptor,
} from "./studio-background-3d-rig";
import { measureStudioBg3dModelBounds } from "./studio-bg3d-model-bounds";
import { cloneStudioBg3dPoseRig, groundBgCustomModelPose } from "./studio-bg3d-pose-grounding";
import { normalizeStudioBg3dPoseLayer, type StudioBg3dPoseLayer } from "./studio-bg3d-scene-document";
import { measureStageBackrestSeat, stageBackrestSupportsBody, type StageBackrestChairId } from "./studio-stage-backrest-seat";
import { stageCafeSeatStatus } from "./studio-stage-cafe-seating";
import { mirrorStageBodyPose } from "./studio-stage-character-controls";
import { canRecastStageFace } from "./studio-stage-recast-anchor";
import {
  buildStagePoseJointOverrides, resolveStageHumanoidJointMap, STUDIO_STAGE_ACTING_POSE_PRESETS,
} from "./studio-stage-pose-presets";
import { measureStageCafeFixture, type StageCafeFixture, type StageStoolKind } from "./studio-stage-seat-fixtures";
import { findStageWebtoonSkin, measureStageSeatSupport, type StageSeatSupport } from "./studio-stage-seat-support";

type Model = BgCustomModelInstance;
type Seat = { readonly kind: StageStoolKind | StageBackrestChairId; readonly model: Model; readonly root: Object3D };
type Turn = { readonly key: string; readonly axis: Vector3; readonly base: Quaternion };

const seated = STUDIO_STAGE_ACTING_POSE_PRESETS.find(preset => preset.id === "chair-seated");
const tiltLimit = MathUtils.degToRad(15);

function tilted({ base, axis }: Turn, angle: number) {
  return angle === 0 ? base : new Quaternion().setFromAxisAngle(axis, angle).multiply(base).normalize();
}

/** 양쪽 허벅지를 같은 각도로 기울이고 무릎에서 정확히 상쇄한다. 발목·발끝의 방향은 바뀌지 않는다. */
function seatedLegs(pose: StudioBg3dPoseLayer | undefined, joints: readonly StudioBg3dThreeJointDescriptor[]) {
  if (!seated || !pose?.enabled || pose.weight !== 1) return null;
  const slots = resolveStageHumanoidJointMap(joints);
  const saved = new Map(pose.joints.map(j => [j.jointKey, new Quaternion(...j.rotationOffset)]));
  if (saved.size !== pose.joints.length || [...saved.values()].some(q => !(Math.abs(q.lengthSq() - 1) < 1e-6))) return null;
  const preset = buildStagePoseJointOverrides(joints, seated)
    .map(({ jointKey, rotation }) => ({ jointKey, rotationOffset: rotation }));
  for (const reference of [preset, mirrorStageBodyPose(joints, preset)]) {
    const base = new Map(reference.map(j => [j.jointKey, new Quaternion(...j.rotationOffset)]));
    if (!(["hips", "leftFoot", "rightFoot"] as const).every(name => {
      const key = slots.get(name)?.key;
      if (!key) return false;
      const a = saved.get(key), b = base.get(key);
      return a && b && a.angleTo(b) < 1e-6;
    })) continue;
    const turns: Turn[] = [];
    for (const side of ["left", "right"] as const) {
      const hip = slots.get(`${side}UpperLeg`), knee = slots.get(`${side}LowerLeg`);
      const thigh = hip && base.get(hip.key), shin = knee && base.get(knee.key);
      if (!hip?.restWorldRotation || !knee?.restWorldRotation || !thigh || !shin) return null;
      const hipFrame = new Quaternion(...hip.restWorldRotation);
      const kneeFrame = new Quaternion(...knee.restWorldRotation);
      // 두 뼈의 로컬 축이 다르므로 교정축을 무릎의 기준 자세로 옮긴 뒤 역회전한다.
      const axis = new Vector3(1, 0, 0).applyQuaternion(hipFrame.clone().invert());
      const inverse = axis.clone().applyQuaternion(thigh.clone().invert())
        .applyQuaternion(hipFrame).applyQuaternion(kneeFrame.invert()).negate();
      turns.push({ key: hip.key, axis, base: thigh }, { key: knee.key, axis: inverse, base: shin });
    }
    // 저장한 포즈에 별도 표시를 붙이지 않는다. 반전 여부와 네 관절의 축·각도가 모두 맞아야 한다.
    const [first] = turns;
    const delta = saved.get(first.key)?.clone().multiply(first.base.clone().invert());
    if (!delta) return null;
    const angle = 2 * Math.atan(new Vector3(delta.x, delta.y, delta.z).dot(first.axis) / delta.w);
    if (!(Math.abs(angle) <= tiltLimit + 1e-8) || !turns.every(turn => {
      const current = saved.get(turn.key);
      return current && current.angleTo(tilted(turn, angle)) < 1e-6;
    })) continue;
    const adjust = (radians: number) => {
      const changes = new Map(turns.map(turn => [turn.key, tilted(turn, radians).toArray()]));
      const updated = pose.joints.map(j => ({ ...j, rotationOffset: changes.get(j.jointKey) ?? j.rotationOffset }));
      const result = normalizeStudioBg3dPoseLayer({ ...pose, joints: updated });
      return result && result.joints.length === updated.length
        && result.joints.every((joint, i) => joint.jointKey === updated[i].jointKey) ? result : null;
    };
    return { angle, adjust };
  }
  return null;
}

/** 교체를 반복해도 이전 배역의 의자 보정을 다음 배역으로 누적하지 않는다. */
export function restoreStageSeatPose(actor: Model, from: Object3D): Model {
  if (!actor.pose?.enabled || actor.pose.weight !== 1 || from.parent) return actor;
  try {
    const legs = seatedLegs(actor.pose, collectStudioBg3dThreeJoints(from));
    if (!legs || Math.abs(legs.angle) < 1e-6) return actor;
    const pose = legs.adjust(0);
    return pose ? groundBgCustomModelPose(actor, { ...actor, pose }, from) : actor;
  } catch {
    // 읽을 수 없는 원본은 손대지 않고 교체 단계의 리그 검증에 맡긴다.
    return actor;
  }
}

/** 캐시 원본의 정규화 배율을 유지하고 그 바깥에 원고의 변환을 한 번만 적용한다. */
function placed(model: Model, copy: Object3D) {
  if (model.parentId || model.animation || model.constraints?.enabled
    || !model.scale.every(value => Number.isFinite(value) && value > 0)
    || !model.rotation.every(Number.isFinite) || !model.position.every(Number.isFinite)) return null;
  const frame = new Group().add(copy);
  frame.position.set(...model.position);
  frame.rotation.set(...model.rotation);
  frame.scale.set(...model.scale);
  return frame;
}

function posedSeat(model: Model, root: Object3D) {
  if (root.parent) return null;
  const copy = cloneStudioBg3dPoseRig(root)?.copy;
  if (!copy) return null;
  const frame = placed(model, copy);
  const skin = findStageWebtoonSkin(copy);
  if (!frame || !skin) return null;
  const controller = createStudioBg3dThreePoseController(copy);
  const keys = new Set(controller.joints.map(joint => joint.key));
  if (model.pose?.joints.some(turn => !keys.has(turn.jointKey))) return null;
  controller.applyFromRestPose(model.pose);
  frame.updateMatrixWorld(true);
  // 포즈 ID는 저장되지 않는다. 한쪽이라도 허벅지가 아래로 서 있으면 좌판·발 정점 검사를 생략한다.
  let reach = 0;
  for (const { hip, knee } of [skin.left, skin.right]) {
    const thigh = new Vector3().setFromMatrixPosition(knee.matrixWorld)
      .sub(new Vector3().setFromMatrixPosition(hip.matrixWorld));
    if (!(thigh.lengthSq() > 1e-12)) return null;
    if (thigh.y < -0.4 * thigh.length()) return "standing";
    reach += Math.hypot(thigh.x, thigh.z) / 2;
  }
  const support = measureStageSeatSupport(copy);
  const point = new Vector3();
  const ankles = () => skin.left.ankle.getWorldPosition(point).y - skin.right.ankle.getWorldPosition(point).y;
  const level = ankles();
  const measure = (pose: StudioBg3dPoseLayer) => {
    controller.applyFromRestPose(pose);
    const seat = measureStageSeatSupport(copy);
    return Math.abs(ankles() - level) < 0.005 ? seat : null;
  };
  return support && { support, measure, reach, joints: controller.joints, frame };
}

function worldBounds(frame: Object3D) {
  const box = measureStudioBg3dModelBounds(frame);
  return [...box.min, ...box.max].every(Number.isFinite)
    && box.min.x < box.max.x && box.min.y < box.max.y && box.min.z < box.max.z ? box : null;
}

function fixture({ kind, model, root }: Seat): StageCafeFixture | Box3 | null {
  if (root.parent || model.morph?.enabled) return null;
  const frame = placed(model, root.clone());
  if (!frame) return null;
  if (model.rotation[0] !== 0 || model.rotation[2] !== 0) {
    // 기울어진 등받이 의자는 좌판으로 쓰지 않는다. 실제 경계가 두 배역에서 모두 멀 때만 제외한다.
    if (kind === "linden-stool" || kind === "caster-wheel-bench" || model.billboard || model.linkedSourceId) return null;
    return worldBounds(frame);
  }
  return kind === "linden-stool" || kind === "caster-wheel-bench"
    ? measureStageCafeFixture(kind, frame) : measureStageBackrestSeat(frame, kind);
}

type Seated = Exclude<ReturnType<typeof posedSeat>, null | "standing">;
const rise = ({ center, floorY }: StageSeatSupport) => center[1] - floorY;

function alignSeat(before: StageSeatSupport, next: Model, after: Seated, chair: StageCafeFixture) {
  const height = chair.position[1] + chair.heightMeters - before.floorY;
  let { support } = after;
  let { pose } = next;
  if (Math.abs(before.floorY - support.floorY) >= 0.0001 || Math.abs(height - rise(support)) > 0.12) return null;
  const legs = Math.abs(height - rise(support)) > 0.001 && seatedLegs(pose, after.joints);
  if (legs && Math.abs(legs.angle) < 1e-6 && next.rotation[0] === 0 && next.rotation[2] === 0) {
    // 좌판에 닿는 피부도 허벅지와 함께 움직인다. 실제 정점 높이로 다시 계산하고 항상 원래 각도에서 시작한다.
    let angle = 0;
    for (let i = 0; i < 5; i++) {
      const delta = height - rise(support);
      if (Math.abs(delta) < 0.001) break;
      const tilt = MathUtils.clamp(angle + delta / after.reach, -tiltLimit, tiltLimit);
      if (tilt === angle) break;
      angle = tilt;
      const adjusted = legs.adjust(angle);
      const measured = adjusted && after.measure(adjusted);
      if (!adjusted || !measured) return null;
      pose = adjusted;
      support = measured;
    }
  }
  let { rotation } = next;
  if ("base" in chair) {
    // 같은 자세라도 좌우 허벅지 길이와 골반이 달라 앉는 방향에 작은 편차가 생긴다.
    const delta = chair.rotationYRadians - support.rotationY;
    const yaw = Math.atan2(Math.sin(delta), Math.cos(delta));
    if (Math.abs(yaw) > MathUtils.degToRad(2) || rotation[0] !== 0 || rotation[2] !== 0) return null;
    rotation = [0, rotation[1] + yaw, 0];
    after.frame.rotation.set(...rotation);
    const turned = measureStageSeatSupport(after.frame);
    if (!turned) return null;
    support = turned;
  }
  const target = "base" in chair ? chair.position : before.center;
  const dx = target[0] - support.center[0], dz = target[2] - support.center[2];
  const dy = before.floorY - support.floorY;
  // 인물의 이동을 12cm 이내로 묶고, 발밑은 그대로 두며 좌판 오차를 신발 접지 허용치 안으로 제한한다.
  if (Math.hypot(dx, dz) > 0.12 || Math.abs(dy) > 0.12 || Math.abs(height - rise(support)) > 0.008) return null;
  const [x, y, z] = next.position;
  const position: Model["position"] = [x + dx, y + dy, z + dz];
  if (!position.every(v => Number.isFinite(v) && Math.abs(v) <= MAX_WORLD_COORDINATE)) return null;
  if ("base" in chair) {
    // 의자와 네 발은 고정한다. 다리 보정과 이동을 모두 반영한 뒤 등판과 옷 사이의 여유를 다시 잰다.
    after.frame.position.set(...position);
    const seat = measureStageSeatSupport(after.frame);
    if (!seat || !stageBackrestSupportsBody(after.frame, seat, chair)) return null;
    return { model: { ...next, pose, position, rotation }, seat };
  }
  const center: StageSeatSupport["center"] = [before.center[0], support.center[1] + dy, before.center[2]];
  return { model: { ...next, pose, position }, seat: { ...support, center, floorY: before.floorY } };
}

/** 이미 앉은 의자를 유지한다. 옆 의자가 새 자세에 맞더라도 원래 좌석을 대신할 수 없다. */
export function fitStageRecastSeat(
  actor: Model, next: Model, from: Object3D, to: Object3D, seats: readonly Seat[],
): Model | null {
  if (!jsonStructuresEqual(actor.morph, next.morph) || !canRecastStageFace(actor.morph, from, to)) return null;
  if (!seats.some(({ model }) => model.visible !== false) || !actor.pose?.enabled || actor.pose.weight === 0) return next;
  try {
    const before = posedSeat(actor, from);
    if (before === "standing") return next;
    if (!before) return null;
    const after = posedSeat(next, to);
    if (!after || after === "standing") return null;
    let own: StageCafeFixture | undefined;
    const others: StageCafeFixture[] = [];
    const tilted: Box3[] = [];
    for (const item of seats) {
      if (item.model.visible === false) continue;
      const chair = fixture(item);
      if (!chair) return null;
      if (chair instanceof Box3) {
        tilted.push(chair);
        continue;
      }
      const status = stageCafeSeatStatus(before.support, chair);
      if (status === "occupied") return null;
      if (status === "free") others.push(chair);
      else {
        if (own || Math.abs(before.support.center[1] - chair.position[1] - chair.heightMeters) >= 0.02) return null;
        if ("base" in chair && (item.model.locked || item.model.linkedSourceId || item.model.billboard
          || !stageBackrestSupportsBody(before.frame, before.support, chair))) return null;
        own = chair;
      }
    }
    const fit = own ? alignSeat(before.support, next, after, own) : { model: next, seat: after.support };
    if (!fit || others.some(chair => stageCafeSeatStatus(fit.seat, chair) !== "free")) return null;
    if (own && (stageCafeSeatStatus(fit.seat, own) !== "present"
      || Math.abs(fit.seat.center[1] - own.position[1] - own.heightMeters) >= 0.02)) return null;
    if (tilted.length) {
      // 원형 의자의 보정도 반영한 뒤, 두 몸과 옷의 외곽에 좌판 반 폭만큼 여유를 둔다.
      after.frame.position.set(...fit.model.position);
      after.frame.rotation.set(...fit.model.rotation);
      const start = worldBounds(before.frame), end = worldBounds(after.frame);
      if (!start || !end) return null;
      const margin = Math.max(before.support.width, before.support.depth, fit.seat.width, fit.seat.depth) / 2;
      const occupied = start.union(end).expandByScalar(margin);
      if (tilted.some(box => occupied.intersectsBox(box))) return null;
    }
    return fit.model;
  } catch {
    // 스킨이나 경계를 읽지 못했을 때는 원래 배역과 가구를 그대로 둔다.
    return null;
  }
}
