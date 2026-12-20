import type { StudioStageActingPosePreset } from "./studio-stage-pose-presets";

type StageJointAngles = StudioStageActingPosePreset["rotationsDeg"];

// 양팔은 옆선보다 약간 앞으로 내려 긴 소매와 손이 겹치지 않게 한다.
// 발목은 무릎을 굽힌 만큼 되돌려 두 발바닥이 바닥을 향하도록 한다.
export const webtoonStanding: StageJointAngles = {
  spine: [1, 0, 0], chest: [-1, 0, 0], head: [0, 0, 0],
  leftUpperArm: [-6, -3, -74], leftLowerArm: [0, -15, -9], leftHand: [1, 2, -5],
  rightUpperArm: [-5, 3, 74], rightLowerArm: [0, 14, 9], rightHand: [1, -2, 5],
  leftUpperLeg: [-2, 5, 1], leftLowerLeg: [4, 0, 0], leftFoot: [-2, 0, -1],
  rightUpperLeg: [-2, -5, -1], rightLowerLeg: [4, 0, 0], rightFoot: [-2, 0, 1],
};

// 부피가 큰 치마나 두꺼운 외투에는 팔꿈치를 더 굽혀 손끝을 옷 앞으로 보낸다.
export const STAGE_VRM_ROOMY_SLEEVES: StageJointAngles = {
  leftUpperArm: [-7, -7, -68], leftLowerArm: [0, -32, -10], leftHand: [0, 9, -5],
  rightUpperArm: [-7, 7, 68], rightLowerArm: [0, 32, 10], rightHand: [0, -9, 5],
};

// 웹툰 VRM은 T자 자세에서 양팔이 ±X축을 따라 뻗는다. 설명하는 팔은 팔꿈치를 앞으로
// 굽혀 손바닥을 위로 돌린다. 개인·두 명 연기가 같은 어깨와 팔꿈치 기준을 사용한다.
export const STAGE_VRM_DIALOGUE_GESTURE: StageJointAngles = {
  spine: [4, 2, 1], chest: [-2, 3, -3],
  rightUpperArm: [-18, -23, 75], rightLowerArm: [-57, 18, 109], rightHand: [-1, -10, -15],
};

// 앞뒤로 크게 부푼 치마 위에는 팔꿈치를 더 굽혀 손등이 가려지지 않게 둔다.
export const seatedOverSkirt: StageJointAngles = {
  leftUpperArm: [-13, 2, -78], leftLowerArm: [96.7, -38.1, 72.9], leftHand: [19.2, -6, 3],
  rightUpperArm: [-13, -2, 78], rightLowerArm: [96.7, 38.1, -72.9], rightHand: [19.2, 6, -3],
};
