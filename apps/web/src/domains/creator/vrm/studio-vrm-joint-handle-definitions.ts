/** 3D 화면에서 끌 수 있는 관절과 한국어 이름. 화면의 글자는 `studio-vrm-joint-i18n`이 고른 언어로 바꾼다. */
export type StudioVrmJointHandleBone =
  | "hips"
  | "spine"
  | "chest"
  | "upperChest"
  | "neck"
  | "head"
  | "leftShoulder"
  | "rightShoulder"
  | "leftUpperArm"
  | "rightUpperArm"
  | "leftLowerArm"
  | "rightLowerArm"
  | "leftHand"
  | "rightHand"
  | "leftUpperLeg"
  | "rightUpperLeg"
  | "leftLowerLeg"
  | "rightLowerLeg"
  | "leftFoot"
  | "rightFoot"
  | "leftToes"
  | "rightToes";

export type StudioVrmIkEffectorBone =
  | "leftHand"
  | "rightHand"
  | "leftFoot"
  | "rightFoot";

export type StudioVrmJointRotationProfile = "torso" | "ball" | "hinge" | "foot";

export type StudioVrmJointSide = "center" | "left" | "right";

export interface StudioVrmJointHandleDefinition {
  bone: StudioVrmJointHandleBone;
  label: string;
  side: StudioVrmJointSide;
  effector: boolean;
  rotationProfile: StudioVrmJointRotationProfile;
  screenOffset?: readonly [number, number];
}

export const STUDIO_VRM_JOINT_HANDLE_DEFINITIONS = [
  { bone: "hips", label: "골반", side: "center", effector: false, rotationProfile: "torso" },
  { bone: "spine", label: "허리", side: "center", effector: false, rotationProfile: "torso", screenOffset: [-14, 0] },
  { bone: "chest", label: "가슴", side: "center", effector: false, rotationProfile: "torso", screenOffset: [14, 0] },
  { bone: "upperChest", label: "윗가슴", side: "center", effector: false, rotationProfile: "torso", screenOffset: [-14, 0] },
  { bone: "neck", label: "목", side: "center", effector: false, rotationProfile: "torso", screenOffset: [14, 0] },
  { bone: "head", label: "머리", side: "center", effector: false, rotationProfile: "torso" },
  { bone: "leftShoulder", label: "왼쪽 쇄골", side: "left", effector: false, rotationProfile: "ball" },
  { bone: "rightShoulder", label: "오른쪽 쇄골", side: "right", effector: false, rotationProfile: "ball" },
  { bone: "leftUpperArm", label: "왼쪽 어깨", side: "left", effector: false, rotationProfile: "ball" },
  { bone: "rightUpperArm", label: "오른쪽 어깨", side: "right", effector: false, rotationProfile: "ball" },
  { bone: "leftLowerArm", label: "왼쪽 팔꿈치", side: "left", effector: false, rotationProfile: "hinge" },
  { bone: "rightLowerArm", label: "오른쪽 팔꿈치", side: "right", effector: false, rotationProfile: "hinge" },
  { bone: "leftHand", label: "왼손목", side: "left", effector: true, rotationProfile: "ball" },
  { bone: "rightHand", label: "오른손목", side: "right", effector: true, rotationProfile: "ball" },
  { bone: "leftUpperLeg", label: "왼쪽 고관절", side: "left", effector: false, rotationProfile: "ball" },
  { bone: "rightUpperLeg", label: "오른쪽 고관절", side: "right", effector: false, rotationProfile: "ball" },
  { bone: "leftLowerLeg", label: "왼쪽 무릎", side: "left", effector: false, rotationProfile: "hinge" },
  { bone: "rightLowerLeg", label: "오른쪽 무릎", side: "right", effector: false, rotationProfile: "hinge" },
  { bone: "leftFoot", label: "왼발목", side: "left", effector: true, rotationProfile: "foot" },
  { bone: "rightFoot", label: "오른발목", side: "right", effector: true, rotationProfile: "foot" },
  { bone: "leftToes", label: "왼발끝", side: "left", effector: false, rotationProfile: "hinge" },
  { bone: "rightToes", label: "오른발끝", side: "right", effector: false, rotationProfile: "hinge" },
] as const satisfies readonly StudioVrmJointHandleDefinition[];
