import { Quaternion, Vector3, type Object3D } from "three";

import { collectStudioBg3dThreeJoints, type StudioBg3dThreeJointDescriptor } from "./studio-background-3d-rig";
import { normalizeStudioBg3dPoseLayer, type StudioBg3dPoseLayer } from "./studio-bg3d-scene-document";
import { mirrorStageBodyPose } from "./studio-stage-character-controls";
import { readStageHand, stageHandRig } from "./studio-stage-hand-values";
import { buildStagePoseJointOverrides, STUDIO_STAGE_ACTING_POSE_PRESETS } from "./studio-stage-pose-presets";

type Joint = StudioBg3dThreeJointDescriptor;
type Rotation = StudioBg3dPoseLayer["joints"][number]["rotationOffset"];
type Rig = NonNullable<ReturnType<typeof actorRig>>;
type Turns = ReturnType<typeof buildStagePoseJointOverrides>;

function nameOf(joint: Joint) {
  return joint.name.replace(/^mixamorig:?/u, "").replace(/^TS_(?:Portrait|Head)Crown$/u, "TS_Crown");
}

/** 파일 해시는 가져오기 경계에서 확인한다. 여기서는 모델 순번을 신뢰하지 않고 실제 뼈와 부모를 대조한다. */
function actorRig(root: Object3D) {
  const joints = collectStudioBg3dThreeJoints(root);
  const byName = new Map(joints.map(joint => [nameOf(joint), joint]));
  const byKey = new Map(joints.map(joint => [joint.key, joint]));
  if (joints.length !== 65 || byName.size !== joints.length || !byName.has("TS_Crown")
    || joints.some(joint => joint.skinIndex !== 0 || joint.key !== joint.canonicalKey
      || !/^(?:mixamorig:?[A-Za-z_]+[0-9]?|TS_(?:Portrait|Head)Crown)$/u.test(joint.name)
      || !joint.restWorldRotation || !joint.restWorldRotation.every(Number.isFinite))) return null;
  return { joints, byName, byKey };
}

function sameRotation(a: Rotation, b: Rotation) {
  return a.every((v, i) => Math.abs(v - b[i]) < 1e-5) || a.every((v, i) => Math.abs(v + b[i]) < 1e-5);
}

function reflect(rig: Rig, turns: Turns): Turns {
  const saved = turns.map(({ jointKey, rotation }) => ({ jointKey, rotationOffset: rotation }));
  return mirrorStageBodyPose(rig.joints, saved).map(({ jointKey, rotationOffset }) => ({ jointKey, rotation: rotationOffset }));
}

function sameTurns(left: Turns, right: Turns) {
  const rotations = new Map(left.map(turn => [turn.jointKey, turn.rotation]));
  return left.length === right.length && right.every(turn => {
    const rotation = rotations.get(turn.jointKey);
    return rotation && sameRotation(rotation, turn.rotation);
  });
}

/** 편집기의 좌우 반전은 몸만 바꾼다. 양손의 수치와 쥐기 전 자세는 본래 손에 남긴다. */
function actingPose(source: Rig, target: Rig, original: StudioBg3dPoseLayer, offsets: ReadonlyMap<string, Rotation>) {
  type Candidate = { preset: typeof STUDIO_STAGE_ACTING_POSE_PRESETS[number]; turns: Turns; mirrored: boolean };
  const exact: Candidate[] = [], partial: Candidate[] = [];
  // 반전은 두 번 적용하면 원래대로 돌아온다. 비교용 원고를 미리 한 번만 뒤집는다.
  const reflected = new Map(mirrorStageBodyPose(source.joints, original.joints).map(j => [j.jointKey, j.rotationOffset]));
  for (const preset of STUDIO_STAGE_ACTING_POSE_PRESETS) {
    const turns = buildStagePoseJointOverrides(source.joints, preset);
    if (!turns.length) continue;
    for (const values of [offsets, reflected]) {
      if (!turns.every(turn => values.has(turn.jointKey))) continue;
      const edited = turns.filter(turn => {
        const rotation = values.get(turn.jointKey);
        return !rotation || !sameRotation(rotation, turn.rotation);
      });
      const candidate = { preset, turns, mirrored: values === reflected };
      if (!edited.length) exact.push(candidate);
      else if (edited.length === 1 || edited.every(turn => {
        const joint = source.byKey.get(turn.jointKey);
        return joint && /^(?:Neck|Head|Spine[0-2]?)$/u.test(nameOf(joint));
      })) partial.push(candidate);
    }
  }
  // 대칭 동작은 양쪽에서 같은 결과일 때만 합친다. 시선·허리 수정 뒤 방향이 모호하면 추측하지 않는다.
  let match: { before: Turns; after: Turns } | undefined;
  for (const { preset, turns, mirrored } of exact.length ? exact : partial) {
    const next = buildStagePoseJointOverrides(target.joints, preset);
    if (!next.length) return null;
    const reversedSource = reflect(source, turns), reversedTarget = reflect(target, next);
    // 새 배역에서 방향 정보가 사라지면 원래 배역으로 바꿀 때 팔을 복원할 수 없다.
    if (sameTurns(next, reversedTarget) && !sameTurns(turns, reversedSource)) return null;
    const before = mirrored ? reversedSource : turns;
    const after = mirrored ? reversedTarget : next;
    if (match && (!sameTurns(match.before, before) || !sameTurns(match.after, after))) return null;
    match ??= { before, after };
  }
  return match;
}

// 같은 수동 회전을 A자 팔에서 T자 팔로 그대로 더하면 팔이 머리 위까지 올라간다.
// 기준 동작을 찾지 못한 팔다리는 해당 마디가 두 모델에서 같은 방향을 향할 때만 옮긴다.
function compatibleLimb(source: Rig, target: Rig, joint: Joint, next: Joint) {
  if (!/^(?:Left|Right)/u.test(nameOf(joint))) return true;
  const child = source.joints.find(item => item.parentKey === joint.key);
  const other = child && target.byName.get(nameOf(child));
  if (!child || !other) return false;
  const direction = (start: Joint, end: Joint) =>
    new Vector3(...end.restPosition).sub(new Vector3(...start.restPosition)).normalize();
  return direction(joint, child).dot(direction(next, other)) > 0.999;
}

/** 소품을 양손에서 임시로 놓은 자세를 받는다. 어느 한 관절이라도 잃으면 교체 전체를 취소한다. */
export function transferStageActorPose(
  pose: StudioBg3dPoseLayer | undefined, from: Object3D, to: Object3D,
): StudioBg3dPoseLayer | undefined | null {
  if (pose === undefined) return undefined;
  const source = actorRig(from), target = actorRig(to);
  if (!source || !target || !Array.isArray(pose.joints) || pose.joints.length > source.joints.length) return null;
  const original = normalizeStudioBg3dPoseLayer(pose);
  if (!original || original.enabled !== pose.enabled || original.weight !== pose.weight
    || original.joints.length !== pose.joints.length
    || original.joints.some((item, i) => item.jointKey !== pose.joints[i].jointKey)) return null;
  for (const joint of source.joints) {
    const next = target.byName.get(nameOf(joint));
    const parent = joint.parentKey && source.byKey.get(joint.parentKey);
    if (!next || (parent ? target.byName.get(nameOf(parent))?.key : null) !== next.parentKey) return null;
  }
  const offsets = new Map(original.joints.map(joint => [joint.jointKey, joint.rotationOffset]));
  const output = new Map<string, Rotation>();
  const bases = new Map<string, Rotation>();
  function rebuild(before: Turns, after: Turns) {
    for (const turn of before) bases.set(turn.jointKey, turn.rotation);
    for (const turn of after) output.set(turn.jointKey, turn.rotation);
  }

  const acting = actingPose(source, target, original, offsets);
  if (acting === null) return null;
  if (acting) rebuild(acting.before, acting.after);
  for (const side of ["left", "right"] as const) {
    const prefix = side === "left" ? "LeftHand" : "RightHand";
    if (!source.joints.some(joint => offsets.has(joint.key) && nameOf(joint).startsWith(prefix)
      && nameOf(joint) !== prefix)) continue;
    const hand = stageHandRig(source.joints, side, true);
    if (!hand || !hand.keys.every(key => offsets.has(key))) continue;
    const { values, rotationMode } = readStageHand(hand, original.joints);
    if (!values) continue;
    const other = stageHandRig(target.joints, side, true);
    if (!other || hand.keys.length !== other.keys.length) return null;
    // 원고에서 일치한 손 모양을 양쪽의 기준으로 삼아 엄지의 이동을 수동 회전으로 중복 적용하지 않는다.
    const replacement = other[rotationMode](values);
    if (replacement.length !== hand.keys.length) return null;
    rebuild(hand[rotationMode](values), replacement);
  }

  for (const [key, rotation] of offsets) {
    const joint = source.byKey.get(key);
    if (!joint || nameOf(joint) === "TS_Crown") return null;
    const next = target.byName.get(nameOf(joint));
    if (!joint.restWorldRotation || !next?.restWorldRotation) return null;
    const base = bases.get(key);
    if (base && sameRotation(base, rotation)) continue;
    if (!base && !compatibleLimb(source, target, joint, next)) return null;
    // 모델 루트 기준 회전량을 새 관절의 기준축으로 바꾼다. 사용자가 수정한 차이만 새 동작에 더한다.
    const basis = new Quaternion(...next.restWorldRotation).invert().multiply(new Quaternion(...joint.restWorldRotation));
    const delta = new Quaternion(...rotation);
    if (base) delta.multiply(new Quaternion(...base).invert());
    const mapped = basis.clone().multiply(delta).multiply(basis.invert());
    const targetBase = output.get(next.key);
    if (targetBase) mapped.multiply(new Quaternion(...targetBase));
    output.set(next.key, mapped.normalize().toArray());
  }
  const joints = Array.from(output, ([jointKey, rotationOffset]) => ({ jointKey, rotationOffset }));
  const result = normalizeStudioBg3dPoseLayer({ ...original, joints });
  return result?.joints.length === joints.length ? result : null;
}
