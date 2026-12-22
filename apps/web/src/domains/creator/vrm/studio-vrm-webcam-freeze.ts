import { createStudioVrmPhotoPoseApplyPlan } from "./studio-vrm-photo-pose-apply";
import { serializeFullVrmState, type FullVrmState } from "./studio-vrm-poser-utils";

import type { StudioHumanoidBoneName } from "./humanoid-bones";
import type { VrmTrackingData } from "./studio-vrm-webcam-tracking";

/** 얼굴이 사라지면 중립화 중인 머리·표정을 원고에 굳히지 않고, 검출된 손만 기록한다. */
export function planStudioVrmWebcamFreeze(
  before: FullVrmState, frame: VrmTrackingData, lockedBones: readonly string[],
  isBoneAvailable: (name: StudioHumanoidBoneName) => boolean, modelFacesBack: boolean,
): FullVrmState | null {
  const plan = createStudioVrmPhotoPoseApplyPlan({
    currentBones: before.bones, currentFingerEdits: before.fingerOverrides ?? {},
    scannedBones: frame.faceDetected ? frame.bones : {},
    scannedFingerEdits: frame.displayedFingers ?? frame.fingers, lockedBones, isBoneAvailable, modelFacesBack,
  });
  if (!frame.faceDetected && !plan.appliedFingerBones.length) return null;
  return serializeFullVrmState({ ...before, bones: plan.bones, fingerOverrides: plan.fingerEdits,
    expressionWeights: frame.faceDetected ? { ...before.expressionWeights, ...frame.expressions } : before.expressionWeights });
}
