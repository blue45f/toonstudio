import { createStudioVrmPhotoPoseApplyPlan } from "./studio-vrm-photo-pose-apply";
import { serializeFullVrmState, type FingerRotationMap, type FullVrmState, type PoseBoneMap } from "./studio-vrm-poser-utils";

import type { StudioHumanoidBoneName } from "./humanoid-bones";
import type { VrmTrackingData } from "./studio-vrm-webcam-frame";

/**
 * 얼굴이 사라지면 중립화 중인 머리·표정을 원고에 굳히지 않고, 검출된 손만 기록한다.
 * 화면에서 바닥에 세워 둔 자세는 `heightOnFloor`로 잰 높이에 두고, 나머지는 지금 높이를 지킨다.
 */
export function planStudioVrmWebcamFreeze(
  before: FullVrmState, frame: VrmTrackingData, lockedBones: readonly string[],
  isBoneAvailable: (name: StudioHumanoidBoneName) => boolean, modelFacesBack: boolean,
  heightOnFloor?: (bones: PoseBoneMap, fingerEdits: FingerRotationMap) => number,
): FullVrmState | null {
  const plan = createStudioVrmPhotoPoseApplyPlan({
    currentBones: before.bones, currentFingerEdits: before.fingerOverrides ?? {},
    scannedBones: frame.faceDetected ? frame.bones : {},
    scannedFingerEdits: frame.displayedFingers ?? frame.fingers, lockedBones, isBoneAvailable, modelFacesBack,
  });
  if (!frame.faceDetected && !plan.appliedFingerBones.length) return null;
  const standing = frame.faceDetected && frame.standing ? heightOnFloor?.(plan.bones, plan.fingerEdits) : undefined;
  return serializeFullVrmState({ ...before, bones: plan.bones, fingerOverrides: plan.fingerEdits,
    yOffset: standing ?? before.yOffset,
    expressionWeights: frame.faceDetected ? { ...before.expressionWeights, ...frame.expressions } : before.expressionWeights });
}
