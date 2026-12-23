import { createStudioVrmPhotoPoseApplyPlan } from "./studio-vrm-photo-pose-apply";
import { serializeFullVrmState, type FingerRotationMap, type FullVrmState, type PoseBoneMap } from "./studio-vrm-poser-utils";

import type { StudioHumanoidBoneName } from "./humanoid-bones";
import type { VrmTrackingData } from "./studio-vrm-webcam-frame";

/**
 * 얼굴이나 몸이 보일 때만 자세를 기록하고, 손만 보이면 그 손만 기록한다. 얼굴이 사라지면 중립으로 돌아가는 중인
 * 표정은 원고에 굳히지 않는다.
 * 화면에서 바닥에 세워 둔 자세는 `heightOnFloor`로 잰 높이에 두고, 나머지는 지금 높이를 지킨다.
 */
export function planStudioVrmWebcamFreeze(
  before: FullVrmState, frame: VrmTrackingData, lockedBones: readonly string[],
  isBoneAvailable: (name: StudioHumanoidBoneName) => boolean, modelFacesBack: boolean,
  heightOnFloor?: (bones: PoseBoneMap, fingerEdits: FingerRotationMap) => number,
): FullVrmState | null {
  const posed = frame.faceDetected || frame.bodyDetected;
  const plan = createStudioVrmPhotoPoseApplyPlan({
    currentBones: before.bones, currentFingerEdits: before.fingerOverrides ?? {},
    scannedBones: posed ? frame.bones : {},
    scannedFingerEdits: frame.displayedFingers ?? frame.fingers, lockedBones, isBoneAvailable, modelFacesBack,
  });
  if (!posed && !plan.appliedFingerBones.length) return null;
  const standing = posed && frame.standing ? heightOnFloor?.(plan.bones, plan.fingerEdits) : undefined;
  return serializeFullVrmState({ ...before, bones: plan.bones, fingerOverrides: plan.fingerEdits,
    yOffset: standing ?? before.yOffset,
    expressionWeights: frame.faceDetected ? { ...before.expressionWeights, ...frame.expressions } : before.expressionWeights });
}
