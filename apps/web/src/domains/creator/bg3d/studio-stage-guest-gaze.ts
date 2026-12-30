import { Euler, MathUtils, Matrix4, Quaternion, Vector3, type Object3D } from "three";

import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import type { StudioBg3dThreeJointDescriptor as Joint } from "./studio-background-3d-rig";
import { isFiniteVec3, isWithinWorldBounds } from "./studio-bg3d-inference-math";
import { normalizeStudioBg3dPoseLayer } from "./studio-bg3d-scene-document";
import { isStageDialogueActorHash } from "./studio-stage-dialogue-acting";
import { stageWebtoonActorForHash } from "./studio-stage-model-identity";
import { stageWebtoonEyeOffset } from "./studio-stage-webtoon-eyes";
import { stageWorkshopEyeOffset } from "./studio-stage-workshop-eyes";

interface Subject {
  readonly model: BgCustomModelInstance;
  readonly root: Object3D;
  readonly joints: readonly Joint[];
  readonly contentHash: string;
}

function basis(joint: Joint) {
  const rotation = joint.restWorldRotation;
  return rotation?.every(Number.isFinite) && Math.hypot(...rotation) > 1e-6
    ? new Quaternion(...rotation).normalize() : null;
}

/** 화면의 복제본이 이전 포즈를 그리고 있어도 현재 원고의 관절과 배치만으로 목까지 재구성한다. */
function readActor({ model, root, joints, contentHash }: Subject) {
  const vrm = isStageDialogueActorHash(contentHash);
  const workshopEye = stageWorkshopEyeOffset(contentHash);
  if (!vrm && !workshopEye && (!stageWebtoonActorForHash(contentHash) || joints.length !== 65)) return null;
  if (model.locked || model.visible === false
    || model.parentId != null || model.linkedSourceId || model.animation || model.handGrip || model.billboard
    || model.constraints?.enabled && (model.constraints.aims.length || model.constraints.twoBoneIks.length)
    || !isFiniteVec3(model.position) || !isWithinWorldBounds(model.position) || !isFiniteVec3(model.rotation)
    || !isFiniteVec3(model.scale) || model.scale.some(value => value <= 0)) return null;
  if (!(root.scale.x > 0) || !Number.isFinite(root.scale.x) || root.scale.x !== root.scale.y || root.scale.x !== root.scale.z
    || !(root.position.lengthSq() <= 1e-12) || !(Math.abs(root.quaternion.w) >= 1 - 1e-8)) return null;
  const rig = joints.filter(joint => joint.key === joint.canonicalKey);
  const byName = new Map(rig.map(joint => [joint.name.replace(/^mixamorig:?/u, "").replace(/^TS_Eye\./u, "TS_Eye"), joint]));
  if (workshopEye && (joints.length !== 53 || byName.size !== 53 || byName.get("Root")?.parentKey !== null)) return null;
  const neck = byName.get("Neck"), head = byName.get("Head");
  if (!neck || !head || head.parentKey !== neck.key) return null;
  const neckBasis = basis(neck), headBasis = basis(head);
  if (!neckBasis || !headBasis) return null;
  const pose = model.pose;
  const weight = pose?.weight ?? 1;
  if (pose && (!pose.enabled || !Number.isFinite(weight) || weight <= 0 || weight > 1)) return "pose" as const;
  const offsets = new Map(pose?.joints.map(j => [j.jointKey, j.rotationOffset]));
  // 여러 스킨에서 같은 본에 다른 키를 부여할 수 있다. 기존 수동 보정 위에 시선 회전을 이중 적용하지 않는다.
  if (joints.some(j => j.key !== j.canonicalKey && offsets.has(j.key)
    && /^(?:mixamorig:?)?(?:Hips|Spine[12]?|Neck|Head)$/u.test(j.name))) return null;
  const origin = new Vector3(...neck.restPosition);
  const torso = new Quaternion();
  let child = neck;
  // 척추 중간 관절의 수동 편집도 포함한다. 각 피벗의 회전은 관절의 바인드 축에서 모델 축으로 옮긴다.
  // 공방 인물은 골반 위의 Root를 직접 돌려도 원고와 같은 방향을 바라봐야 한다.
  const chain = workshopEye ? ["Spine2", "Spine1", "Spine", "Hips", "Root"] : ["Spine2", "Spine1", "Spine", "Hips"];
  for (const name of chain) {
    const parent = byName.get(name);
    if (!parent || child.parentKey !== parent.key) return null;
    child = parent;
    const saved = offsets.get(parent.key);
    if (!saved) continue;
    const rest = basis(parent);
    if (!rest || !saved.every(Number.isFinite) || Math.hypot(...saved) < 1e-6) return null;
    const local = new Quaternion().slerp(new Quaternion(...saved).normalize(), weight);
    const turn = rest.clone().multiply(local).multiply(rest.invert());
    const pivot = new Vector3(...parent.restPosition);
    origin.sub(pivot).applyQuaternion(turn).add(pivot);
    torso.premultiply(turn);
  }
  const world = new Matrix4().compose(new Vector3(...model.position), new Quaternion().setFromEuler(new Euler(...model.rotation)),
    new Vector3(...model.scale).multiplyScalar(root.scale.x)).multiply(new Matrix4().makeRotationFromQuaternion(torso).setPosition(origin));
  const offset = new Vector3(...head.restPosition).sub(new Vector3(...neck.restPosition));
  if (!world.elements.every(Number.isFinite) || !(world.determinant() > 0)) return null;
  const eye = new Vector3();
  if (vrm) {
    const left = byName.get("TS_EyeL"), right = byName.get("TS_EyeR");
    if (!byName.has("TS_Jaw") || left?.parentKey !== head.key || right?.parentKey !== head.key) return null;
    eye.fromArray(left.restPosition).lerp(new Vector3(...right.restPosition), 0.5).sub(new Vector3(...head.restPosition));
  } else if (workshopEye) {
    eye.copy(workshopEye);
  } else {
    // 실제 홍채 중심을 쓰고, 측정하지 않은 원고 첨부는 기존 정수리 기준을 유지한다.
    const crown = byName.get("TS_HeadCrown") ?? byName.get("TS_PortraitCrown");
    if (crown?.parentKey !== head.key) return null;
    const measured = stageWebtoonEyeOffset(contentHash);
    // 해시별 실측치는 원본 머리 기준이고, 정수리 관절에는 이미 배율이 반영되어 있다.
    if (measured) eye.copy(measured).multiplyScalar(model.bodyProportions?.headScale ?? 1);
    else eye.y = (crown.restPosition[1] - head.restPosition[1]) * 0.4;
    if (!(eye.y > 0)) return null;
  }
  if (!eye.toArray().every(Number.isFinite)) return null;
  return { model, weight, neck, head, neckBasis, headBasis, offset, eye, world, inverse: world.clone().invert() };
}

type Actor = Exclude<ReturnType<typeof readActor>, null | "pose">;
const neckShare = 0.35;

function face(actor: Actor, turn: Quaternion) {
  const neck = new Quaternion().slerp(turn, neckShare);
  return actor.offset.clone().applyQuaternion(neck)
    .add(actor.eye.clone().applyQuaternion(turn)).applyMatrix4(actor.world);
}

function look(actor: Actor, target: Vector3, clampPitch = false): Quaternion | "turn" | "distance" {
  const local = target.clone().transformDirection(actor.inverse);
  const yaw = Math.atan2(local.x, local.z);
  const pitch = -Math.atan2(local.y, Math.hypot(local.x, local.z));
  if (Math.abs(yaw) > MathUtils.degToRad(65)) return "turn";
  const limit = MathUtils.degToRad(38);
  if (!clampPitch && Math.abs(pitch) > limit) return "distance";
  return new Quaternion().setFromEuler(new Euler(MathUtils.clamp(pitch, -limit, limit), yaw, 0, "YXZ"));
}

function withGaze(actor: Actor, turn: Quaternion) {
  const { model, weight, neck, head, neckBasis, headBasis } = actor;
  const kept = model.pose?.joints.filter(item => item.jointKey !== neck.key && item.jointKey !== head.key) ?? [];
  const joints = [...kept];
  for (const [joint, rest, share] of [[neck, neckBasis, neckShare], [head, headBasis, 1 - neckShare]] as const) {
    // 렌더러가 포즈 강도로 구면 보간한다. 역산 각도가 반 바퀴를 넘으면 다른 관절 강도를 바꾸지 않고 중단한다.
    if (2 * Math.acos(MathUtils.clamp(turn.w, -1, 1)) * share >= Math.PI * weight) return null;
    const target = new Quaternion().slerp(turn, share / weight);
    const rotationOffset = rest.clone().invert().multiply(target).multiply(rest).normalize().toArray();
    joints.push({ jointKey: joint.key, rotationOffset });
  }
  const pose = normalizeStudioBg3dPoseLayer({ ...model.pose, enabled: true, weight, joints });
  if (!pose || pose.joints.length !== joints.length) return null;
  const same = pose.joints.slice(kept.length).every(j => {
    const prior = model.pose?.joints.find(item => item.jointKey === j.jointKey);
    return j.rotationOffset.every((v, i) => Math.abs(v - (prior?.rotationOffset[i] ?? (i === 3 ? 1 : 0))) < 1e-7);
  });
  return same ? model : { ...model, pose };
}

/** 실측한 월드 좌표를 향해 목·머리만 돌린다. */
export function planStageGuestGaze(
  subject: Subject, point: readonly [number, number, number],
  options?: { readonly clampPitch: boolean } | { readonly held: true; readonly screenNormal?: Vector3 },
): BgCustomModelInstance | "blocked" | "pose" | "distance" | "turn" {
  if (!isFiniteVec3(point) || !isWithinWorldBounds(point)) return "blocked";
  const held = options && "held" in options ? options : undefined;
  if (held && !stageWebtoonEyeOffset(subject.contentHash)) return "blocked";
  const actor = readActor(subject);
  if (!actor) return "blocked";
  if (actor === "pose") return "pose";
  // 화면은 원본 인물 기준 15cm까지 가까이 본다. 다른 소품은 상대 얼굴과 같은 20cm를 지킨다.
  const minDistance = held ? (held.screenNormal ? 0.15 : 0.2) * subject.model.scale[0] * subject.root.scale.x : 0.2;
  const clampPitch = options && ("held" in options || options.clampPitch);
  let turn = new Quaternion();
  for (let i = 0; i < (held ? 18 : 6); i++) {
    const delta = new Vector3(...point).sub(face(actor, turn));
    if (held?.screenNormal && delta.dot(held.screenNormal) >= 0) return "turn";
    if (!delta.toArray().every(Number.isFinite) || delta.lengthSq() < minDistance ** 2) return "distance";
    const next = look(actor, delta, clampPitch);
    if (typeof next === "string") return next;
    if (!held) turn = next;
    else if (turn.dot(next) > 1 - 1e-14) { turn = next; break; }
    else turn.slerp(next, 0.66);
  }
  if (held) {
    const delta = new Vector3(...point).sub(face(actor, turn));
    if (held.screenNormal && delta.dot(held.screenNormal) >= 0) return "turn";
    if (delta.lengthSq() < minDistance ** 2) return "distance";
    // 아래쪽을 보는 자연스러운 한도(38도)에서 조금 모자라면 고개만 가까이 맞춘다.
    // 지나치게 숙여야 하는 구도에는 부분적인 회전도 남기지 않는다.
    const forward = new Vector3(0, 0, 1).applyQuaternion(turn).transformDirection(actor.world);
    if (forward.angleTo(delta) > MathUtils.degToRad(12)) return "turn";
  }
  return withGaze(actor, turn) ?? "pose";
}

export function planStagePairGaze(firstSubject: Subject, secondSubject: Subject, mode?: "gaze") {
  // VRM과 공방 인물은 시선만 명시적으로 요청한 경우에 허용한다. 손맞춤의 기존 골격 조건은 유지한다.
  if (mode !== "gaze" && (!stageWebtoonActorForHash(firstSubject.contentHash)
    || !stageWebtoonActorForHash(secondSubject.contentHash))) return "blocked";
  const a = readActor(firstSubject), b = readActor(secondSubject);
  if (!a || !b) return "blocked";
  if (a === "pose" || b === "pose") return "pose";

  // 목을 돌리면 얼굴 중심도 움직인다. 양쪽을 같은 시점에서 갱신하고 매번 중립 자세에서 출발해 누적을 막는다.
  // 손을 맞댈 만큼 가까우면 얼굴이 이동하는 비율이 크다. 먼 거리에서는 방향이 안정되는 대로 끝낸다.
  const left = new Quaternion(), right = new Quaternion();
  for (let i = 0; i < 32; i++) {
    const delta = face(b, right).sub(face(a, left));
    if (!delta.toArray().every(Number.isFinite) || delta.lengthSq() < 0.2 ** 2) return "distance";
    // 서로 고개를 들고 숙이면 눈높이 차가 작아진다. 중립 자세로부터 구한 첫 각도만 일단 한계 안에서 시작한다.
    const first = look(a, delta, i === 0), second = look(b, delta.negate(), i === 0);
    if (typeof first === "string") return first;
    if (typeof second === "string") return second;
    const settled = left.dot(first) > 1 - 1e-15 && right.dot(second) > 1 - 1e-15;
    // 얼굴이 가까우면 양쪽이 번갈아 상대의 직전 시선을 지나친다. 첫 이동 뒤에는 각 차이의 일부만 반영한다.
    const share = i === 0 || settled ? 1 : 0.66;
    left.slerp(first, share);
    right.slerp(second, share);
    if (settled) break;
  }
  const first = withGaze(a, left), second = withGaze(b, right);
  if (!first || !second) return "pose";
  return [first, second] as const;
}
