import type { StudioMannequinRotationCommand } from "./StudioMannequinRotationControls";
import {
  applyPinPreservingPoseEdit, applyScreenSpaceDragToJoint, copyPoseSideMirrored, HAND_GRIP_QUICK_PRESETS, QUICK_BODY_REGION_OPTIONS,
  mirrorPoseAndHands, resolveHandGripQuickPreset, type AiSceneStagingRecommendation, type AnatomicalPinState, type GizmoManipulationMode, type HandGripQuickPresetId,
} from "./studio-3d-tactile-pose-controls";
import { findStudioMannequinDuoComposition } from "./studio-mannequin-duo-composition-specs";
import type { StudioMannequinHandState } from "./studio-mannequin-ecorche-anatomy";
import { STUDIO_HAND_FINGER_ORDER } from "./studio-mannequin-hand-presets";
import {
  buildStudioMannequinSpec, clampStudioMannequinJointRotation, type StudioMannequinBodyParams,
  type StudioMannequinJointId, type StudioMannequinVec3,
} from "./studio-mannequin-model";
import { normalizeStudioMannequinPose, type StudioMannequinPose } from "./studio-mannequin-poses";
import { applyStudioMannequinScapulohumeralRhythm, type StudioMannequinJointLockMap } from "./studio-mannequin-kinematics";

export const UNPINNED: AnatomicalPinState = Object.freeze({
  leftFoot: false, rightFoot: false, pelvis: false, leftHand: false, rightHand: false,
});

export function matchingBodyRegion(jointId: StudioMannequinJointId | null) {
  if (!jointId) return null;
  return QUICK_BODY_REGION_OPTIONS.find(region => region.primaryJoint === jointId)?.id
    ?? QUICK_BODY_REGION_OPTIONS.find(region => region.joints.includes(jointId))?.id ?? null;
}

const grips = HAND_GRIP_QUICK_PRESETS.map(({ id }) => ({ id, ...resolveHandGripQuickPreset(id, "both") }));

/** 선택 표시는 마지막으로 누른 버튼 대신 현재 인형의 손을 따른다. */
export function matchingHandGrip(hands: StudioMannequinHandState): HandGripQuickPresetId | null {
  return grips.find(grip => (["left", "right"] as const).every(side => {
    const splay = side === "left" ? hands.leftSplayDeg : hands.rightSplayDeg;
    return STUDIO_HAND_FINGER_ORDER.every(finger => {
      const curl = hands.fingerPose[side]?.[finger];
      return (grip.splayDeg[finger] ?? 0) === (splay[finger] ?? 0)
        && grip.fingerPose[side]?.[finger]?.every((value, index) => value === (curl?.[index] ?? 0));
    });
  }))?.id ?? null;
}

export function quickHandGripEdit(pose: StudioMannequinPose, id: HandGripQuickPresetId) {
  const { angles, fingerPose, splayDeg } = resolveHandGripQuickPreset(id, "both");
  return {
    pose: normalizeStudioMannequinPose({ joints: { ...pose.joints, ...angles }, pelvisOffset: pose.pelvisOffset }),
    hands: { fingerPose, leftSplayDeg: splayDeg, rightSplayDeg: splayDeg },
  };
}

/** 일괄 적용에서만 하이파이브 손목과 손가락을 우선하고 이후의 직접 편집은 허용한다. */
export function applyRecommendedHandGrip(
  recommendation: Pick<AiSceneStagingRecommendation, "posePresetId" | "handGripId">,
  applyGrip: (id: HandGripQuickPresetId) => void,
) {
  if (findStudioMannequinDuoComposition(recommendation.posePresetId)?.id === "duo-high-five") return;
  applyGrip(recommendation.handGripId);
}

export function quickSideEdit(pose: StudioMannequinPose, hands: StudioMannequinHandState, mode: "mirror" | "left-to-right" | "right-to-left") {
  const { pose: next, fingerPose } = mode === "mirror"
    ? mirrorPoseAndHands(pose, hands.fingerPose)
    : copyPoseSideMirrored(pose, hands.fingerPose, mode);
  return {
    pose: next,
    hands: {
      fingerPose,
      leftSplayDeg: mode === "left-to-right" ? hands.leftSplayDeg : hands.rightSplayDeg,
      rightSplayDeg: mode === "right-to-left" ? hands.rightSplayDeg : hands.leftSplayDeg,
    },
  };
}

export function rotateJointByStep(
  event: StudioMannequinRotationCommand,
  jointId: StudioMannequinJointId,
  pose: StudioMannequinPose,
  params: StudioMannequinBodyParams,
  hands: StudioMannequinHandState,
  options: { mode: GizmoManipulationMode; pins: AnatomicalPinState; rhythm: boolean; locks: StudioMannequinJointLockMap },
): StudioMannequinPose | null {
  const { pins, locks, rhythm, mode } = options;
  const step = ((event.shiftKey ? 0.5 : 2) * Math.PI) / 180;
  const [x, y, z] = pose.joints[jointId] ?? [0, 0, 0];
  let rotation: StudioMannequinVec3;
  switch (event.key) {
    case "ArrowUp": rotation = [x - step, y, z]; break;
    case "ArrowDown": rotation = [x + step, y, z]; break;
    case "ArrowLeft": rotation = event.altKey ? [x, y - step, z] : [x, y, z + step]; break;
    case "ArrowRight": rotation = event.altKey ? [x, y + step, z] : [x, y, z - step]; break;
    default: return null;
  }
  if (mode === "screen-drag-ik") {
    const deltaX = event.key === "ArrowLeft" ? -18 : event.key === "ArrowRight" ? 18 : 0;
    const deltaY = event.key === "ArrowUp" ? -18 : event.key === "ArrowDown" ? 18 : 0;
    return applyScreenSpaceDragToJoint({ pose, jointId, deltaX, deltaY, spec: buildStudioMannequinSpec(params, hands.fingerPose), pins });
  }
  let next = normalizeStudioMannequinPose({
    joints: { ...pose.joints, [jointId]: clampStudioMannequinJointRotation(jointId, rotation) },
    pelvisOffset: pose.pelvisOffset,
  });
  if (rhythm && (jointId === "leftUpperArm" || jointId === "rightUpperArm")) {
    next = applyStudioMannequinScapulohumeralRhythm(next, locks, 1);
  }
  return Object.values(pins).some(Boolean)
    ? applyPinPreservingPoseEdit(buildStudioMannequinSpec(params, hands.fingerPose), pose, next, pins)
    : next;
}
