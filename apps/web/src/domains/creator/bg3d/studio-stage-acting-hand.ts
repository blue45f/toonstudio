import { prepareIllustratedHand } from "./studio-stage-illustrated-hands";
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

function atWaist(joints: Joints, poseId: string) {
  return poseId === waistId && joints.some(joint => joint.waistContact);
}

/** 새 배역을 배치할 때와 포즈 갤러리를 촬영할 때 같은 양손을 만든다. */
export function buildStageActingHandOverrides(joints: Joints, poseId: string, relaxedHands = false): Turns {
  const illustrated = joints.some(joint => joint.name === "TS_HeadCrown" || joint.name === "TS_PortraitCrown");
  const right = atWaist(joints, poseId)
    ? buildStageHandFingerJointOverrides(joints, { ...STAGE_WAIST_HAND, side: "right" })
    : poseId === pointId ? prepareIllustratedHand(joints, "right")?.(STAGE_POINTING_HAND) : undefined;
  if (!relaxed || !(illustrated || relaxedHands)) return right ?? [];
  const natural = buildStageHandFingerJointOverrides(joints, { ...relaxed, side: right ? "left" : "both" });
  return right ? [...natural, ...right] : natural;
}

/**
 * 이미 편집 중인 손은 사진용 기본값으로 덮어쓰지 않는다. 오른손 15마디를 전부 대조하고,
 * 전신 지목에서 빠져나올 때는 팔까지 대조해 수동 '검지 지목'과 구별한다.
 */
export function stageActingHandChange(
  joints: Joints, current: readonly StudioBg3dJointPoseOverride[], poseId: string, rightHeld = false,
): Turns {
  // 소품을 쥔 손에는 새 지목을 넣지 않는다. 앞서 지목한 채로 잡았다면 놓을 때 돌아갈 손만 정리한다.
  if (!relaxed || !current.length || (poseId === pointId && rightHeld)) return [];
  const hand = prepareIllustratedHand(joints, "right");
  if (!hand) return [];
  const saved = new Map(current.map(item => [item.jointKey, item.rotationOffset]));
  const matches = (turns: Turns) => turns.length > 0 && turns.every(({ jointKey, rotation }) => {
    const actual = saved.get(jointKey);
    return actual && (rotation.every((v, i) => Math.abs(v - actual[i]) < 1e-6)
      || rotation.every((v, i) => Math.abs(v + actual[i]) < 1e-6));
  });
  // 끝마디는 기본 포저에서 건드리지 않는다. 이곳에도 회전이 있다면 별도로 조절한 손이다.
  if (joints.some(joint => /RightHand\w+4$/u.test(joint.name) && saved.has(joint.key))) return [];
  const point = hand(STAGE_POINTING_HAND);
  if (point.length !== 15) return [];
  if (poseId === pointId) return matches(hand(relaxed)) || matches(hand(STAGE_WAIST_HAND)) ? point : [];
  if (!matches(point)) return [];
  const preset = STUDIO_STAGE_ACTING_POSE_PRESETS.find(item => item.id === pointId);
  if (!preset) return [];
  // 시선이나 반대편 팔을 조정한 뒤에도 지목한 팔과 손가락은 독립적으로 풀 수 있어야 한다.
  const slots = resolveStageHumanoidJointMap(joints);
  const arm = new Set([slots.get("rightUpperArm")?.key, slots.get("rightLowerArm")?.key, slots.get("rightHand")?.key]);
  const turns = buildStagePoseJointOverrides(joints, preset).filter(turn => arm.has(turn.jointKey));
  if (turns.length !== 3 || !matches(turns)) return [];
  return hand(atWaist(joints, poseId) ? STAGE_WAIST_HAND : relaxed);
}
