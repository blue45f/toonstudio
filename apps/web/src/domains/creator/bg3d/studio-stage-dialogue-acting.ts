import { Euler, MathUtils, Matrix4, Quaternion, Vector3, type Object3D } from "three";

import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import type { StudioBg3dThreeJointDescriptor as Joint } from "./studio-background-3d-rig";
import { isFiniteVec3, isWithinWorldBounds } from "./studio-bg3d-inference-math";
import { normalizeStudioBg3dPoseLayer, type StudioBg3dQuaternion as Rotation } from "./studio-bg3d-scene-document";
import { STUDIO_STAGE_VRM_CHARACTER_CATALOG } from "./studio-stage-actor-catalog";
import { reflectStageBody } from "./studio-stage-body-reflection";
import {
  resolveStageHumanoidJointMap, buildStageJointAngleOverrides, stageEulerDegreesToQuaternion, STUDIO_STAGE_ACTING_POSE_PRESETS,
  type StudioStageActingPosePreset,
} from "./studio-stage-pose-presets";
import { STAGE_VRM_DIALOGUE_GESTURE, STAGE_VRM_ROOMY_SLEEVES } from "./studio-stage-vrm-gestures";
import { buildStageHandFingerJointOverrides, STUDIO_STAGE_HAND_POSE_PRESETS } from "./studio-stage-proportion-ik-rig";

interface Subject {
  readonly model: BgCustomModelInstance;
  readonly root: Object3D;
  readonly joints: readonly Joint[];
  readonly contentHash: string;
}

type ActingResult = readonly [BgCustomModelInstance, BgCustomModelInstance] | "blocked" | "distance" | "turn" | "pose";
type Turns = Map<string, Rotation>;
type Angles = StudioStageActingPosePreset["rotationsDeg"];
type Stance = { body: Turns; roll?: number };
const neutral = STUDIO_STAGE_ACTING_POSE_PRESETS.find(preset => preset.id === "relaxed-stand");
const gesture = STUDIO_STAGE_ACTING_POSE_PRESETS.find(preset => preset.id === "dialogue-explain");
const relaxed = STUDIO_STAGE_HAND_POSE_PRESETS.find(preset => preset.id === "relaxed-natural");
const actors = new Map(STUDIO_STAGE_VRM_CHARACTER_CATALOG
  .filter(entry => entry.id.startsWith("ts-vrm-hero-"))
  .map(entry => ["sha256:" + entry.sha256, entry]));
const neckShare = 0.35;

export function isStageDialogueActorHash(hash: string | undefined | null): hash is string {
  return !!hash && actors.has(hash);
}

function same(a: Rotation | undefined, b: Rotation | undefined) {
  if (!a || !b) return a === b;
  return a.every((v, i) => Math.abs(v - b[i]) < 1e-7) || a.every((v, i) => Math.abs(v + b[i]) < 1e-7);
}

// 듣는 쪽은 팔꿈치를 몸에 더 붙여 손을 가슴 앞으로 당긴다.
const listening: Angles = {
  spine: [8, -3, -2], chest: [-2, -3, 4],
  rightUpperArm: [-14, -26, 73], rightLowerArm: [-63, 43, 130], rightHand: [1, -7, 25],
};

// 가까울 때는 손바닥을 상대에게 작게 보이고, 듣는 손은 가슴 쪽으로 올린다.
// 사선에서는 내린 손끼리 먼저 닿으므로 양쪽 팔꿈치도 옆구리 쪽으로 당긴다.
const quietExplanation: Angles = {
  ...STAGE_VRM_DIALOGUE_GESTURE,
  rightUpperArm: [-8, -21, 73], rightLowerArm: [-43, 19, 123], rightHand: [-4, -16, 16],
  leftUpperArm: [2, -2, -70], leftLowerArm: [0, -10, -7], leftHand: [1, 2, -3],
};
const quietListening: Angles = {
  spine: [3, -2, -1], chest: [-1, -2, 2],
  rightUpperArm: [-12, -25, 73], rightLowerArm: [-80, 36, 148], rightHand: [-1, 8, 27],
  leftUpperArm: [4, -2, -74], leftLowerArm: [0, -10, -8], leftHand: [1, 2, -3],
};

// SD 인물의 짧은 팔은 소매 밖에서 한 번 더 꺾으면 손끝이 후드 안으로 들어간다.
const shortArms: Angles = {
  rightUpperArm: [-23, -26, 69], rightLowerArm: [-50, 41, 108], rightHand: [1, -9, 19],
};
const freeArm: Angles = {
  leftUpperArm: [-7, -6, -72], leftLowerArm: [-1, -19, -12], leftHand: [1, 4, -4],
};
const fullSkirt: Angles = {
  leftUpperArm: [-8, -7, -66], leftLowerArm: [0, -32, -9], leftHand: [0, 9, -4],
};

type Slots = ReturnType<typeof resolveStageHumanoidJointMap>;

function dialogueShape(actorId: string) {
  return actorId.endsWith("chibi-mascot") ? "small" : actorId.endsWith("rofan-empress") ? "wide" : "regular";
}

const shapes = new Set(Array.from(actors.values(), actor => dialogueShape(actor.id)));

function buildDialogueStance(slots: Slots, shape: ReturnType<typeof dialogueShape>) {
  const wide = shape !== "regular";
  function poseFor(speaks: boolean, flip: boolean, near: boolean) {
    const part = speaks ? STAGE_VRM_DIALOGUE_GESTURE : shape === "small" ? { ...listening, ...shortArms } : listening;
    const angles = near ? (speaks ? quietExplanation : quietListening) : { ...(wide ? fullSkirt : freeArm), ...part };
    const body = buildStageJointAngleOverrides(slots, angles)
      .map(({ jointKey, rotation }) => ({ jointKey, rotationOffset: rotation }));
    const roll = MathUtils.degToRad((flip ? 1 : -1) * (speaks ? 1 : 6));
    return { body: new Map((flip ? reflectStageBody(slots, body) : body).map(j => [j.jointKey, j.rotationOffset])), roll };
  }
  return { wide, poseFor };
}

/** 배역을 바꿔도 모델 축에서 본 허리와 가슴의 회전은 같다. 양팔을 재검증할 때 내린 팔 쪽을 찾는다. */
export function stageDialogueMirror(spine: Rotation, chest: Rotation) {
  const mirror = ([x, y, z, w]: Rotation): Rotation => [x, -y, -z, w];
  for (const pose of [STAGE_VRM_DIALOGUE_GESTURE, listening, quietExplanation, quietListening]) {
    if (!pose.spine || !pose.chest) continue;
    const lower = stageEulerDegreesToQuaternion(...pose.spine);
    const upper = stageEulerDegreesToQuaternion(...pose.chest);
    if (same(spine, lower) && same(chest, upper)) return false;
    if (same(spine, mirror(lower)) && same(chest, mirror(upper))) return true;
  }
}

/** 대화 중에는 손목을 따로 돌릴 수 있다. 교체할 때는 손목까지 원래 동작과 일치하는 경우만 받는다. */
export function readStageDialogueStance(slots: Slots, saved: ReadonlyMap<string, Rotation>) {
  if (slots.size !== 17 || saved.size < 8) return;
  const wrists = new Set([slots.get("leftHand")?.key, slots.get("rightHand")?.key]);
  let adjusted = false;
  for (const shape of shapes) {
    const { wide, poseFor } = buildDialogueStance(slots, shape);
    for (const close of wide ? [false] : [false, true]) for (const speaker of [true, false]) {
      for (const mirror of [false, true]) {
        const { body } = poseFor(speaker, mirror, close);
        if (body.size !== 8) return null;
        const edits = [...body].filter(([key, rotation]) => !same(saved.get(key), rotation));
        if (!edits.length) return { body, mirror };
        if (edits.length === 1 || edits.every(([key]) => wrists.has(key))) adjusted = true;
      }
    }
  }
  return adjusted ? null : undefined;
}

function upperBody({ rig, actorId, saved, mirror }: Prepared, speaker: boolean, close: boolean) {
  if (!neutral?.webtoonStandingDeg || !gesture?.webtoonStandingDeg || !relaxed) return "blocked";
  const slots = resolveStageHumanoidJointMap(rig);
  if (slots.size !== 17) return "blocked";
  const turns = new Map(saved);
  const { wide, poseFor } = buildDialogueStance(slots, dialogueShape(actorId));
  if (close && wide) return "distance";
  const next = poseFor(speaker, mirror, close);
  if (next.body.size !== 8) return "blocked";
  const wrists = new Set([slots.get("leftHand")?.key, slots.get("rightHand")?.key]);
  const core = [...next.body.keys()].filter(key => !wrists.has(key));
  // 수동 팔·허리 포즈를 대화 기본값으로 간주하지 않는다. 손목은 따로 편집했으면 그대로 둔다.
  const matches = (stance: Stance) => core.every(key => same(saved.get(key), stance.body.get(key)));
  const preset = (angles: Angles): Stance => ({
    body: new Map(buildStageJointAngleOverrides(slots, angles).map(j => [j.jointKey, j.rotation])),
  });
  const stand = neutral.webtoonStandingDeg;
  const standing = wide ? { ...stand, ...STAGE_VRM_ROOMY_SLEEVES } : stand;
  // 대화 중 자리를 옮겨도 직전의 거리·방향·역할로 만든 자세를 알아본다.
  const pair = (flip: boolean, near: boolean) => [poseFor(true, flip, near), poseFor(false, flip, near)].find(matches);
  const prior: Stance | undefined = matches(next) ? next : [preset(standing), { body: new Map<string, Rotation>() }].find(matches)
    ?? [poseFor(!speaker, mirror, close), preset(gesture.webtoonStandingDeg), ...(wide ? [preset(stand)] : [])].find(matches)
    ?? pair(!mirror, close)
    ?? (wide ? undefined : pair(mirror, !close) ?? pair(!mirror, !close));
  if (!prior) return "pose";
  for (const [key, rotation] of next.body) {
    if (!wrists.has(key) || same(saved.get(key), prior.body.get(key))) turns.set(key, rotation);
  }
  for (const side of ["left", "right"] as const) {
    const fingers = buildStageHandFingerJointOverrides(rig, { ...relaxed.spec, side });
    if (fingers.length !== 15) return "blocked";
    if (fingers.some(j => saved.has(j.jointKey))) continue;
    for (const j of fingers) turns.set(j.jointKey, j.rotation);
  }
  return { turns, roll: next.roll, previousRoll: prior.roll };
}

function prepare({ model, root, joints, contentHash }: Subject, target: BgCustomModelInstance) {
  const actor = actors.get(contentHash);
  if (!actor || model.locked || model.visible === false
    || model.parentId != null || model.linkedSourceId || model.animation || model.handGrip
    || model.constraints?.enabled && (model.constraints.aims.length || model.constraints.twoBoneIks.length)
    || !isFiniteVec3(model.position) || !isWithinWorldBounds(model.position) || !isFiniteVec3(model.rotation)
    || !isFiniteVec3(model.scale) || model.scale.some(value => value <= 0)
    || !(root.scale.x > 0) || root.scale.x !== root.scale.y || root.scale.x !== root.scale.z
    || root.position.lengthSq() > 1e-12 || Math.abs(root.quaternion.w) < 1 - 1e-8) return "blocked";
  if (model.pose && (!model.pose.enabled || model.pose.weight !== 1)) return "pose";

  const rig = joints.filter(joint => joint.key === joint.canonicalKey);
  const names = new Map(rig.map(joint => [joint.name.replace(/^mixamorig:?/u, "").replace(/^TS_Eye\./u, "TS_Eye"), joint]));
  const spine = names.get("Spine"), mid = names.get("Spine1"), chest = names.get("Spine2"), hips = names.get("Hips");
  const head = names.get("Head"), neck = names.get("Neck"), left = names.get("TS_EyeL"), right = names.get("TS_EyeR");
  if (!names.has("TS_Jaw") || !spine || !mid || !chest || !hips || !head || !neck || !left || !right || chest.parentKey !== mid.key
    || mid.parentKey !== spine.key || spine.parentKey !== hips.key || neck.parentKey !== chest.key
    || head.parentKey !== neck.key || left.parentKey !== head.key || right.parentKey !== head.key) return "blocked";
  const scale = new Vector3(...model.scale).multiplyScalar(root.scale.x);
  const world = new Matrix4().compose(new Vector3(...model.position), new Quaternion().setFromEuler(new Euler(...model.rotation)), scale);
  if (!world.elements.every(Number.isFinite) || !(world.determinant() > 0)) return "blocked";
  const inverse = world.clone().invert();
  const local = new Vector3(...target.position).applyMatrix4(inverse);
  const yaw = Math.atan2(local.x, local.z);
  if (Math.abs(yaw) > MathUtils.degToRad(60)) return "turn";
  // 사선 구도는 상대가 있는 쪽으로 열고, 정면 대치는 기본 카메라에 가까운 팔을 든다.
  const mirror = Math.abs(yaw) > MathUtils.degToRad(3) ? yaw < 0 : Math.sin(model.rotation[1]) < 0;

  const saved: Turns = new Map(model.pose?.joints.map(j => [j.jointKey, j.rotationOffset]));
  if (saved.has(mid.key) || saved.has(hips.key)) return "pose";
  const eye = new Vector3(...left.restPosition).lerp(new Vector3(...right.restPosition), 0.5);
  const size = eye.y * Math.max(scale.x, scale.z);
  if (!(size > 0)) return "blocked";
  return { model, rig, actorId: actor.id, saved, mirror, eye, size, yaw, world, inverse, head, neck, spine, chest };
}

type Prepared = Exclude<ReturnType<typeof prepare>, string>;

// 손목과 손가락을 직접 편집했으면 기본 자세보다 더 뻗을 수 있다.
// 원고나 메쉬를 움직이지 않고 기준 회전으로 각 마디의 상대 방향 깊이를 계산한다.
function handReach({ rig, world, model, size }: Prepared, turns: Turns, axis: Vector3) {
  const joints = new Map(rig.map(joint => [joint.key, joint]));
  const rotations = new Map<string, Quaternion>();
  const origin = new Vector3(...model.position), pivot = new Vector3(), point = new Vector3();
  let reach = size * 0.17;
  for (const joint of rig) {
    if (!joint.name.includes("Hand")) continue;
    point.fromArray(joint.restPosition);
    let key = joint.parentKey;
    for (let i = 0; key; i++) {
      const parent = joints.get(key);
      if (!parent || i >= rig.length) return Infinity;
      const offset = turns.get(key);
      if (offset) {
        let turn = rotations.get(key);
        if (!turn) {
          if (!parent.restWorldRotation) return Infinity;
          const basis = new Quaternion(...parent.restWorldRotation);
          turn = basis.clone().multiply(new Quaternion(...offset)).multiply(basis.invert());
          rotations.set(key, turn);
        }
        pivot.fromArray(parent.restPosition);
        point.sub(pivot).applyQuaternion(turn).add(pivot);
      }
      key = parent.parentKey;
    }
    const radius = size * (joint.name.endsWith("Hand") ? 0.025 : 0.009);
    reach = Math.max(reach, point.applyMatrix4(world).sub(origin).dot(axis) + radius);
  }
  return reach;
}

function direct(subject: Prepared, speaker: boolean, close: boolean) {
  const { model, saved, eye, yaw, world, inverse, head, neck, spine, chest } = subject;
  if (close && (Math.abs(yaw) > MathUtils.degToRad(42) || model.rotation[0] !== 0 || model.rotation[2] !== 0)) return "turn";
  const stance = upperBody(subject, speaker, close);
  if (typeof stance === "string") return stance;
  const { turns, roll, previousRoll } = stance;
  const rotation = (joint: Joint) => new Quaternion().fromArray(turns.get(joint.key) ?? [0, 0, 0, 1]);
  const torso = rotation(spine).multiply(rotation(chest));
  const full = rotation(neck).multiply(rotation(head));
  const actualRoll = new Euler().setFromQuaternion(full, "YXZ").z;
  // 자동 시선은 목과 머리가 한 회전을 나눈다. 어느 한쪽이라도 수동으로 손봤다면 둘 다 유지한다.
  const automatic = full.angleTo(new Quaternion()) < 1e-7 && rotation(neck).angleTo(new Quaternion()) < 1e-7
    || previousRoll !== undefined && Math.abs(actualRoll - previousRoll) < 1e-7
      && rotation(neck).angleTo(new Quaternion().slerp(full, neckShare)) < 1e-7;
  if (automatic) {
    // 이전 근삿값에서 다시 수렴하면 호출할 때마다 각도가 조금씩 바뀐다.
    turns.delete(neck.key);
    turns.delete(head.key);
  }
  const chain = [head, neck, chest, spine];
  const neckKey = neck.key, headKey = head.key;
  function eyes() {
    const point = eye.clone();
    for (const joint of chain) {
      const pivot = new Vector3(...joint.restPosition);
      point.sub(pivot).applyQuaternion(rotation(joint)).add(pivot);
    }
    return point.applyMatrix4(world);
  }
  function look(delta: Vector3) {
    if (!automatic) return;
    const direction = delta.transformDirection(inverse).applyQuaternion(torso.clone().invert());
    const pan = Math.atan2(direction.x, direction.z);
    const pitch = -Math.atan2(direction.y, Math.hypot(direction.x, direction.z));
    if (Math.abs(pan) > MathUtils.degToRad(65)) return "turn";
    if (Math.abs(pitch) > MathUtils.degToRad(38)) return "distance";
    const gaze = new Quaternion().setFromEuler(new Euler(pitch, pan, roll, "YXZ"));
    turns.set(neckKey, new Quaternion().slerp(gaze, neckShare).toArray());
    turns.set(headKey, new Quaternion().slerp(gaze, 1 - neckShare).toArray());
  }
  function result() {
    if ([...turns].every(([key, value]) => same(saved.get(key), value))) return model;
    const joints = [...turns].map(([jointKey, rotationOffset]) => ({ jointKey, rotationOffset }));
    const pose = normalizeStudioBg3dPoseLayer({ ...model.pose, enabled: true, weight: 1, joints });
    return pose && pose.joints.length === joints.length ? { ...model, pose } : null;
  }
  return { eyes, look, result, turns };
}

/** 두 사람의 팔·몸통·시선을 함께 계산한다. 배치와 이력은 호출자가 한 번에 확정한다. */
export function planStageDialogueActing(speaker: Subject, listener: Subject): ActingResult {
  const a = speaker.model, b = listener.model;
  if (!a.id || !b.id || a.id === b.id || !isFiniteVec3(a.position) || !isFiniteVec3(b.position)) return "blocked";
  const gap = Math.hypot(b.position[0] - a.position[0], b.position[2] - a.position[2]);
  if (gap < 1e-4) return "distance";
  const lead = prepare(speaker, b);
  if (typeof lead === "string") return lead;
  const partner = prepare(listener, a);
  if (typeof partner === "string") return partner;
  // 눈높이에 비례한 손끝 여유를 먼저 확인한다. 작은 손짓에서도 치마·발끝·내린 손까지 닿는 자리는 피한다.
  const close = gap < lead.size * 0.29 + partner.size * 0.21;
  if (gap < (lead.size + partner.size) * 0.18) return "distance";
  const first = direct(lead, true, close);
  if (typeof first === "string") return first;
  const second = direct(partner, false, close);
  if (typeof second === "string") return second;
  if (close) {
    const axis = new Vector3(...b.position).sub(new Vector3(...a.position)).setY(0).normalize();
    if (gap < handReach(lead, first.turns, axis) + handReach(partner, second.turns, axis.negate())) return "distance";
  }
  // 고개가 움직이면 눈 중심도 달라진다. 같은 시점의 두 눈을 기준으로 양쪽을 동시에 갱신한다.
  for (let i = 0; i < (close ? 10 : 6); i++) {
    const delta = second.eyes().sub(first.eyes());
    if (!delta.toArray().every(Number.isFinite)) return "blocked";
    const issue = first.look(delta.clone()) ?? second.look(delta.negate());
    if (issue) return issue;
  }
  const left = first.result(), right = second.result();
  return left && right ? [left, right] : "pose";
}
