import { prepareIllustratedHand, prepareNumberedHand } from "./studio-stage-illustrated-hands";
import { reflectStageBody } from "./studio-stage-body-reflection";
import {
  buildStagePoseJointOverrides, resolveStageHumanoidJointMap, STUDIO_STAGE_ACTING_POSE_PRESETS, type StageJointDescriptorLike,
} from "./studio-stage-pose-presets";
import {
  buildStageHandFingerJointOverrides, STAGE_POINTING_HAND, STAGE_WAIST_HAND, STUDIO_STAGE_HAND_POSE_PRESETS,
} from "./studio-stage-proportion-ik-rig";
import type { StudioBg3dJointPoseOverride } from "./studio-bg3d-scene-document-types";

type Joints = readonly StageJointDescriptorLike[];
type Turns = ReturnType<typeof buildStageHandFingerJointOverrides>;
const relaxed = STUDIO_STAGE_HAND_POSE_PRESETS.find(item => item.id === "relaxed-natural")?.spec;
const pointId = "dramatic-point";
const waistId = "contrapposto-idle";

function actingHand(joints: Joints, side: "left" | "right") {
  return prepareIllustratedHand(joints, side) ?? prepareNumberedHand(joints, side)?.pose;
}

function atWaist(joints: Joints, poseId: string) {
  return poseId === waistId && joints.some(joint => joint.waistContact);
}

/** 새 배역을 배치할 때와 포즈 갤러리를 촬영할 때 같은 양손을 만든다. */
export function buildStageActingHandOverrides(joints: Joints, poseId: string, relaxedHands = false): Turns {
  const actor = joints.some(joint => joint.name === "TS_HeadCrown" || joint.name === "TS_PortraitCrown")
    || joints.length === 53 && !!prepareNumberedHand(joints, "left") && !!prepareNumberedHand(joints, "right");
  const right = atWaist(joints, poseId)
    ? buildStageHandFingerJointOverrides(joints, { ...STAGE_WAIST_HAND, side: "right" })
    : poseId === pointId ? actingHand(joints, "right")?.(STAGE_POINTING_HAND) : undefined;
  if (!relaxed || !(actor || relaxedHands)) return right ?? [];
  const natural = buildStageHandFingerJointOverrides(joints, { ...relaxed, side: right ? "left" : "both" });
  return right ? [...natural, ...right] : natural;
}

/** 손가락 15마디와 그쪽 팔의 세 관절을 확인해 직접 조절한 손과 전신 포즈의 손을 구분한다. */
function actingHands(joints: Joints, current: readonly StudioBg3dJointPoseOverride[]) {
  if (!relaxed || !current.length) return null;
  const saved = new Map(current.map(item => [item.jointKey, item.rotationOffset]));
  if (saved.size !== current.length) return null;
  const matches = (turns: Turns) => turns.length > 0 && turns.every(({ jointKey, rotation }) => {
    const actual = saved.get(jointKey);
    return actual && (rotation.every((v, i) => Math.abs(v - actual[i]) < 1e-6)
      || rotation.every((v, i) => Math.abs(v + actual[i]) < 1e-6));
  });
  function matchesArm(side: "left" | "right", poseId: string) {
    const preset = STUDIO_STAGE_ACTING_POSE_PRESETS.find(item => item.id === poseId);
    if (!preset) return false;
    const slots = resolveStageHumanoidJointMap(joints);
    const arm = new Set([slots.get("rightUpperArm")?.key, slots.get("rightLowerArm")?.key, slots.get("rightHand")?.key]);
    const turns = buildStagePoseJointOverrides(joints, preset).filter(turn => arm.has(turn.jointKey));
    if (turns.length !== 3) return false;
    if (side === "right") return matches(turns);
    const reflected = reflectStageBody(slots, turns.map(({ jointKey, rotation }) => ({ jointKey, rotationOffset: rotation })));
    return reflected.every(turn => !arm.has(turn.jointKey))
      && matches(reflected.map(({ jointKey, rotationOffset }) => ({ jointKey, rotation: rotationOffset })));
  }
  const natural = relaxed;
  function read(side: "left" | "right") {
    const tip = side === "left" ? /LeftHand\w+4$/u : /RightHand\w+4$/u;
    if (joints.some(joint => tip.test(joint.name) && saved.has(joint.key))) return null;
    const hand = actingHand(joints, side);
    if (!hand) return null;
    const point = hand(STAGE_POINTING_HAND), rest = hand(natural);
    if (point.length !== 15 || rest.length !== 15) return null;
    return { hand, point, rest, isRest: matches(rest), isPoint: matches(point) && matchesArm(side, pointId) };
  }
  return { left: read("left"), right: read("right"), matches, matchesArm };
}

/** 지목과 기본 손이 모두 자동 자세일 때만 각각의 손바닥 축에서 반대 동작을 다시 만든다. */
export function mirrorStageActingHands(joints: Joints, current: readonly StudioBg3dJointPoseOverride[]): Turns {
  const state = actingHands(joints, current);
  if (!state?.left || !state.right) return [];
  const { left, right } = state;
  if (right.isPoint && left.isRest) return [...left.point, ...right.rest];
  if (left.isPoint && right.isRest) return [...left.rest, ...right.point];
  return [];
}

export function stageActingHandChange(
  joints: Joints, current: readonly StudioBg3dJointPoseOverride[], poseId: string, rightHeld = false,
): Turns {
  const state = actingHands(joints, current);
  if (!state) return [];
  const { left, right, matches, matchesArm } = state;
  // 반전 후 다른 연기로 넘어가면 왼손을 먼저 푼다. 수동으로 바꾼 반대 손에는 손대지 않는다.
  const release = left?.isPoint ? left.rest : [];
  if (!right) return release;
  if (atWaist(joints, poseId)) {
    return !rightHeld && (right.isRest || right.isPoint) ? [...release, ...right.hand(STAGE_WAIST_HAND)] : release;
  }
  // 허리에 얹은 손도 팔과 손가락이 모두 자동 자세일 때만 다른 동작으로 전환한다.
  const wasAtWaist = !rightHeld && !right.isRest && !right.isPoint && atWaist(joints, waistId)
    && matches(right.hand(STAGE_WAIST_HAND)) && matchesArm("right", waistId);
  if (poseId === pointId) {
    return !rightHeld && (right.isRest || wasAtWaist) ? [...release, ...right.point] : release;
  }
  return right.isPoint || wasAtWaist ? [...release, ...right.rest] : release;
}
