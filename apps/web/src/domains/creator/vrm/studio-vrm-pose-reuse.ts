import {
  getStudioHumanoidBoneDescriptor,
  studioHumanoidBonesForScope,
  type StudioPoseScope,
} from "./humanoid-bones";

import { createStudioVrmPoseApplyPlan, type StudioVrmPoseApplyInput } from "./studio-vrm-pose-apply";
import { cloneStudioVrmPoseTranslations } from "./studio-vrm-pose-translations";
import { stripFingerBones, type FingerRotationMap, type PoseBoneMap } from "./studio-vrm-poser-utils";

import type { StudioVrmPoseTranslations } from "./studio-vrm-scene-document";
import type { CustomPose } from "./StudioVrmPoserTypes";

type PoseReuseInput = Pick<StudioVrmPoseApplyInput,
  "currentBones" | "currentFingerEdits" | "lockedBones" | "isBoneAvailable" | "clampRotation"
> & {
  readonly currentYOffset: number;
  readonly currentTranslations: StudioVrmPoseTranslations;
};

/** 내 포즈와 클립보드에는 작성된 관절만 있다. 빈 손에 프리셋용 기본 손가락을 채우지 않는다. */
export function planStudioVrmPoseReuse(pose: CustomPose, scope: StudioPoseScope, input: PoseReuseInput) {
  const incomingBones: PoseBoneMap = {};
  const incomingFingerEdits: FingerRotationMap = {};
  for (const name of studioHumanoidBonesForScope(scope)) {
    const bone = pose.bones[name];
    if (!bone) continue;
    if (getStudioHumanoidBoneDescriptor(name).region === "finger") {
      if (bone.rotation) incomingFingerEdits[name] = bone.rotation;
    } else {
      incomingBones[name] = bone;
    }
  }
  const plan = createStudioVrmPoseApplyPlan({
    ...input,
    currentBones: stripFingerBones(input.currentBones),
    incomingBones,
    incomingFingerEdits,
  });
  const moveRoot = scope === "full" && !input.lockedBones?.includes("hips");
  const moveSpine = scope === "full" && !input.lockedBones?.includes("spine");
  return {
    ...plan,
    /** 저장한 높이까지 가져오는지. 한 부위만 입히거나 골반을 잠그면 몸은 제자리에 있다. */
    movesRoot: moveRoot,
    yOffset: moveRoot ? pose.yOffset : input.currentYOffset,
    poseTranslations: cloneStudioVrmPoseTranslations({
      version: 1,
      root: moveRoot ? pose.poseTranslations.root : input.currentTranslations.root,
      hips: moveRoot ? pose.poseTranslations.hips : input.currentTranslations.hips,
      spine: moveSpine ? pose.poseTranslations.spine : input.currentTranslations.spine,
    }),
  };
}
