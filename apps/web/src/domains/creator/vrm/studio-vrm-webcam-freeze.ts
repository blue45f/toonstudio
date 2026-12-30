import { createStudioVrmPhotoPoseApplyPlan } from "./studio-vrm-photo-pose-apply";
import { movesStudioVrmLegs } from "./studio-vrm-pose-floor";
import { serializeFullVrmState, type FingerRotationMap, type FullVrmState, type PoseBoneMap } from "./studio-vrm-poser-utils";

import type { StudioHumanoidBoneName } from "./humanoid-bones";
import type { VrmTrackingData } from "./studio-vrm-webcam-frame";

/** 마지막으로 보인 관절 중 새 관측에서도 놓치지 않은 것만 남긴다. */
function stillSeen(displayed: VrmTrackingData["bones"], observed?: VrmTrackingData["bones"]) {
  return Object.fromEntries(Object.entries(displayed).filter(([name]) => observed?.[name]));
}

/**
 * 얼굴이나 몸이 보일 때만 자세를 기록하고, 손만 보이면 그 손만 기록한다. 얼굴이 사라지면 중립으로 돌아가는 중인
 * 표정은 원고에 굳히지 않는다.
 * 화면에서 바닥에 세워 둔 자세는 `heightOnFloor`로 잰 높이에 두고, 나머지는 지금 높이를 지킨다.
 */
export function planStudioVrmWebcamFreeze(
  before: FullVrmState, frame: VrmTrackingData, lockedBones: readonly string[],
  isBoneAvailable: (name: StudioHumanoidBoneName) => boolean, modelFacesBack: boolean,
  heightOnFloor?: (bones: PoseBoneMap, fingerEdits: FingerRotationMap) => number,
  modelUuid?: string,
): FullVrmState | null {
  const shown = frame.awaitingDisplay === undefined ? frame : frame.awaitingDisplay;
  if (!shown || (modelUuid && shown.displayedModel && shown.displayedModel !== modelUuid)) return null;
  const face = frame.faceDetected && shown.faceDetected;
  const posed = face || (frame.bodyDetected && shown.bodyDetected);
  // 실시간 화면은 표시값만 쓴다. 액터를 거치지 않은 솔버 입력만 모델의 정면에 맞춘다.
  const body = shown.displayedBones === undefined ? frame.bones : stillSeen(shown.displayedBones, frame.bones);
  const fingers = shown.displayedFingers === undefined && shown.displayedBones === undefined
    ? frame.fingers : stillSeen(shown.displayedFingers ?? {}, frame.fingers);
  const plan = createStudioVrmPhotoPoseApplyPlan({
    currentBones: before.bones, currentFingerEdits: before.fingerOverrides ?? {},
    scannedBones: posed ? body : {}, scannedFingerEdits: fingers, lockedBones, isBoneAvailable,
    modelFacesBack: shown.displayedBones === undefined && modelFacesBack,
  });
  if (!plan.appliedBodyBones.length && !plan.appliedFingerBones.length
    && !(face && Object.keys(shown.expressions).length)) return null;
  const standing = shown.standing && frame.standing && movesStudioVrmLegs(plan.appliedBodyBones)
    ? heightOnFloor?.(plan.bones, plan.fingerEdits) : undefined;
  return serializeFullVrmState({ ...before, bones: plan.bones, fingerOverrides: plan.fingerEdits,
    yOffset: standing ?? before.yOffset,
    expressionWeights: face ? { ...before.expressionWeights, ...shown.expressions } : before.expressionWeights });
}
