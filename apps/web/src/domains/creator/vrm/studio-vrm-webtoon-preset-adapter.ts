/**
 * 웹툰 포즈 프리셋(휴머노이드 관절 오일러 deg) → VRM 휴머노이드 본 어댑터.
 *
 * VRM 휴머노이드 본 이름(hips, spine, leftUpperArm …)은 프리셋의 관절명과
 * 같은 체계를 쓴다. 각도를 라디안으로 바꾸고 온몸의 회전을 대상 캐릭터의 정면축에 맞춘다.
 * 적용은 `handleWebtoonPoseSelect`가 기존 프리셋과 같은 명령으로 한다.
 */

import { retargetStudioVrmPresetPose } from "./studio-vrm-preset-retarget";
import { resolveWebtoonPresetGroundSpec } from "../scene-3d/studio-webtoon-pose-mannequin-adapter";

import type { PoseBoneMap } from "./studio-vrm-poser-utils";
import type { CharacterFullBodyPosePreset } from "../scene-3d/studio-3d-advanced-poses-library";
import type { VRM } from "@pixiv/three-vrm";

const DEG_TO_RAD = Math.PI / 180;

/** 띄울 높이는 데생 인형과 함께 쓰며 등신으로 적혀 있다. 키 160cm · 7등신 캐릭터의 한 등신(m)이다. */
const HEAD_UNIT_M = 0.23;

/** 프리셋에서 사용하는 VRM 휴머노이드 본 이름 화이트리스트. */
const WEBTOON_PRESET_VRM_BONES: ReadonlySet<string> = new Set([
  "hips",
  "spine",
  "chest",
  "neck",
  "head",
  "leftShoulder",
  "leftUpperArm",
  "leftLowerArm",
  "leftHand",
  "rightShoulder",
  "rightUpperArm",
  "rightLowerArm",
  "rightHand",
  "leftUpperLeg",
  "leftLowerLeg",
  "leftFoot",
  "rightUpperLeg",
  "rightLowerLeg",
  "rightFoot",
]);

/** 뛰거나 떠 있는 포즈에서 몸의 가장 낮은 곳과 바닥 사이(m). 나머지 포즈는 0이다. */
export function webtoonPresetClearanceM(preset: Pick<CharacterFullBodyPosePreset, "id">): number {
  return (resolveWebtoonPresetGroundSpec(preset).clearanceHeads ?? 0) * HEAD_UNIT_M;
}

/** 프리셋 → VRM PoseBoneMap(rad). 모르는 관절명은 버린다. */
export function convertWebtoonPresetToVrmPoseBones(
  preset: CharacterFullBodyPosePreset,
  vrm?: VRM,
): PoseBoneMap {
  const bones: PoseBoneMap = {};
  for (const rotation of preset.jointRotations) {
    if (!WEBTOON_PRESET_VRM_BONES.has(rotation.joint)) continue;
    const [xDeg, yDeg, zDeg] = rotation.rotationEulerDeg;
    const boneName = rotation.joint as keyof PoseBoneMap;
    bones[boneName] = {
      rotation: [xDeg * DEG_TO_RAD, yDeg * DEG_TO_RAD, zDeg * DEG_TO_RAD],
    };
  }
  return retargetStudioVrmPresetPose(vrm, bones);
}
