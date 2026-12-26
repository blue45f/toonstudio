import {
  STUDIO_HUMANOID_BONE_NAMES,
  getStudioHumanoidBoneDescriptor,
  studioHumanoidBonesForScope,
  type StudioHumanoidBoneName,
  type StudioPoseScope,
} from "./humanoid-bones";

import { createStudioVrmPoseApplyPlan, type StudioVrmPoseApplyInput } from "./studio-vrm-pose-apply";
import { turnStudioVrmRotationAround } from "./studio-vrm-pose-bake";
import { EMPTY_STUDIO_VRM_POSE_TRANSLATIONS, cloneStudioVrmPoseTranslations } from "./studio-vrm-pose-translations";
import { stripFingerBones, type FingerRotationMap, type FullVrmState, type PoseBoneMap } from "./studio-vrm-poser-utils";
import { vrmBonesFaceBack } from "./vrm-forward-axis-normalizer";

import type { StudioVrmPoseTranslations } from "./studio-vrm-scene-document";
import type { CustomPose } from "./StudioVrmPoserTypes";
import type { VRM } from "@pixiv/three-vrm";

type PlacedPose = Pick<CustomPose, "bones" | "poseTranslations">;

const isFinger = (name: StudioHumanoidBoneName) => getStudioHumanoidBoneDescriptor(name).region === "finger";

/**
 * 앞을 +Z로 본 자세와 -Z로 본 자세를 서로 바꾼다. 팔다리의 `direction`과 몸 전체의 이동은 화면 기준이고,
 * 손가락은 입힐 때 모델에 맞추는 저작값이라 그대로 둔다.
 */
function turnPoseAround({ bones, poseTranslations }: PlacedPose): PlacedPose {
  const turned: PoseBoneMap = { ...bones };
  for (const name of STUDIO_HUMANOID_BONE_NAMES) {
    const bone = bones[name];
    if (bone?.rotation && !isFinger(name)) turned[name] = { ...bone, rotation: turnStudioVrmRotationAround(bone.rotation) };
  }
  return {
    bones: turned,
    poseTranslations: cloneStudioVrmPoseTranslations({
      ...poseTranslations,
      hips: turnStudioVrmRotationAround(poseTranslations.hips),
      spine: turnStudioVrmRotationAround(poseTranslations.spine),
    }),
  };
}

/**
 * 다른 캐릭터에도 입힐 자세를 앞이 +Z인 값으로 적는다. 정하지 않은 몸 관절은 쉬는 각도로 적어, 입힐 때 앞 자세의
 * 어깨가 남지 않게 한다. 손목은 비워 두어야 입힌 캐릭터에서 손바닥 방향을 새로 맞춘다.
 */
export function captureStudioVrmReusablePose(vrm: VRM, pose: PlacedPose): PlacedPose & Pick<CustomPose, "poseBasis"> {
  const bones: PoseBoneMap = { ...pose.bones };
  for (const name of STUDIO_HUMANOID_BONE_NAMES) {
    const { region } = getStudioHumanoidBoneDescriptor(name);
    if (bones[name] || region === "finger" || region === "face" || region === "hand") continue;
    if (vrm.humanoid.getNormalizedBoneNode(name)) bones[name] = { rotation: [0, 0, 0] };
  }
  const complete = { bones, poseTranslations: cloneStudioVrmPoseTranslations(pose.poseTranslations) };
  return { ...(vrmBonesFaceBack(vrm) ? turnPoseAround(complete) : complete), poseBasis: "canonical-positive-z-v1" };
}

/** 전체 상태는 적은 캐릭터의 앞 방향을 함께 들고 다닌다. 반대로 선 캐릭터에 불러올 때만 자세를 돌린다. */
export function fitStudioVrmFullStateFacing<State extends Partial<FullVrmState>>(state: State, vrm: VRM | null): State {
  if (!vrm || state.bonesFaceBack === undefined || state.bonesFaceBack === vrmBonesFaceBack(vrm)) return state;
  return {
    ...state, bonesFaceBack: !state.bonesFaceBack,
    ...turnPoseAround({ bones: state.bones ?? {}, poseTranslations: state.poseTranslations ?? EMPTY_STUDIO_VRM_POSE_TRANSLATIONS }),
  };
}

type PoseReuseInput = Pick<StudioVrmPoseApplyInput,
  "currentBones" | "currentFingerEdits" | "lockedBones" | "isBoneAvailable" | "clampRotation"
> & {
  readonly currentYOffset: number;
  readonly currentTranslations: StudioVrmPoseTranslations;
  /** 입힐 캐릭터의 관절이 -Z를 앞으로 여기는지. 저장한 자세는 앞이 +Z인 값이다. */
  readonly modelFacesBack: boolean;
};

/** 저장할 때 자동으로 둔 손목은 팔과 함께 복원한다. 그 밖에 적지 않은 관절은 지금 자세를 지킨다. */
export function planStudioVrmPoseReuse(saved: CustomPose, scope: StudioPoseScope, input: PoseReuseInput) {
  const pose = input.modelFacesBack && saved.poseBasis === "canonical-positive-z-v1" ? { ...saved, ...turnPoseAround(saved) } : saved;
  const incomingBones: PoseBoneMap = {};
  const incomingFingerEdits: FingerRotationMap = {};
  for (const name of studioHumanoidBonesForScope(scope)) {
    const bone = pose.bones[name];
    if (!bone) continue;
    if (isFinger(name)) {
      if (bone.rotation) incomingFingerEdits[name] = bone.rotation;
    } else {
      incomingBones[name] = bone;
    }
  }
  const plan = createStudioVrmPoseApplyPlan({
    ...input,
    currentBones: stripFingerBones(input.currentBones),
    autoOrientMissingWrists: saved.poseBasis === "canonical-positive-z-v1",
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
