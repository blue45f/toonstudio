/**
 * ToonStudio VRM 포저 내장 `.vrma` 모션 클립 프리셋 · 멀티컷 키프레임 추출 · 좌우 미러 변환기.
 *
 * `vrma-motion-retarget-and-mirror.ts` 의 다중 세그먼트 리타게팅·지면 접지 솔버를 호출해
 * `StudioVrmPoser` 가 직접 적용할 수 있는 라디안 `PoseBoneMap` 으로 변환한다.
 *
 * 각도는 데생 인형 규약으로 적는다. 팔은 내린 자세가 0이고, 팔꿈치는 -X, 무릎은 +X로 접으며, 왼팔·왼다리는 +Z가 바깥쪽이다.
 */
import { MathUtils } from "three";

import {
  VRM_HUMANOID_BONE_NAMES,
  retargetVrmaMotionToMultiCutKeyframes,
  type MultiCutPoseSnapshot,
  type VrmaMotionSegmentInput,
  type VrmaRetargetMultiCutResult,
} from "../scene-3d/modeling-npr-pipeline/vrma-motion-retarget-and-mirror";
import { studioVrmPoseFromMannequin } from "./studio-vrm-mannequin-pose";

import type { StudioMannequinJointId, StudioMannequinVec3 } from "../scene-3d/studio-mannequin-model";
import type { PoseBoneMap } from "./studio-vrm-poser-utils";

export interface StudioVrmaMotionClipPreset {
  readonly id: string;
  readonly labelKo: string;
  readonly toneKo: string;
  readonly segments: readonly VrmaMotionSegmentInput[];
  readonly sourceHipsHeightM: number;
  /** 땅을 딛는 컷마다 두 발로 선다. 한 발로 서거나 달리는 클립은 적지 않는다. */
  readonly twoFooted?: boolean;
}

export const STUDIO_VRMA_MOTION_CLIP_PRESETS: readonly StudioVrmaMotionClipPreset[] = Object.freeze([
  {
    id: "vrma-greeting-wave",
    labelKo: "반가운 손인사",
    toneKo: "오른손 들어 흔들기 · 상체 기울임",
    sourceHipsHeightM: 0.92,
    twoFooted: true,
    segments: [
      {
        segmentId: "lift",
        durationSec: 0.6,
        keyframes: [
          {
            timeSec: 0,
            hipsPosition: [0, 0.88, 0],
            boneRotationsDeg: {
              hips: [0, 0, -2],
              spine: [1, -2, 2],
              chest: [0, -2, 2],
              neck: [0, 2, 0],
              head: [2, 3, 2],
              leftUpperArm: [3, -22, 8],
              leftLowerArm: [-15, 0, 0],
              rightUpperArm: [-25, -4, -25],
              rightLowerArm: [-67, 65, 0],
              rightHand: [1, 35, -3],
              leftUpperLeg: [-2, 0, 5],
              leftLowerLeg: [4, 0, 0],
              leftFoot: [-2, 8, -3],
              rightUpperLeg: [-1, 0, -1],
              rightLowerLeg: [3, 0, 0],
              rightFoot: [-1, -8, 3],
            },
          },
          {
            timeSec: 0.6,
            hipsPosition: [0, 0.88, 0],
            boneRotationsDeg: {
              hips: [0, 0, -3],
              spine: [0, -3, 4],
              chest: [-1, -3, 3],
              neck: [0, 3, 1],
              head: [1, 5, 6],
              leftUpperArm: [4, -20, 6],
              leftLowerArm: [-15, 0, 0],
              rightUpperArm: [-78, -4, -56],
              rightLowerArm: [-87, 65, 0],
              rightHand: [4, 35, 2],
              leftUpperLeg: [-2, 0, 6],
              leftLowerLeg: [4, 0, 0],
              leftFoot: [-2, 8, -3],
              rightUpperLeg: [-1, 0, 0],
              rightLowerLeg: [3, 0, 0],
              rightFoot: [-1, -8, 3],
            },
          },
        ],
      },
      {
        segmentId: "wave",
        durationSec: 0.8,
        crossfadeSec: 0.15,
        keyframes: [
          {
            timeSec: 0,
            hipsPosition: [0, 0.88, 0],
            boneRotationsDeg: {
              hips: [0, 0, -3],
              spine: [0, -3, 4],
              chest: [-1, -3, 3],
              neck: [0, 3, 1],
              head: [1, 5, 8],
              leftUpperArm: [4, -20, 6],
              leftLowerArm: [-15, 0, 0],
              rightUpperArm: [-86, -9, -57],
              rightLowerArm: [-67, 65, 0],
              rightHand: [8, 35, -1],
              leftUpperLeg: [-2, 0, 6],
              leftLowerLeg: [4, 0, 0],
              leftFoot: [-2, 8, -3],
              rightUpperLeg: [-1, 0, 0],
              rightLowerLeg: [3, 0, 0],
              rightFoot: [-1, -8, 3],
            },
          },
          {
            timeSec: 0.8,
            hipsPosition: [0, 0.88, 0],
            boneRotationsDeg: {
              hips: [0, 0, -3],
              spine: [0, -3, 4],
              chest: [-1, -3, 3],
              neck: [0, 3, 1],
              head: [1, 5, 4],
              leftUpperArm: [4, -20, 6],
              leftLowerArm: [-15, 0, 0],
              rightUpperArm: [-71, 1, -56],
              rightLowerArm: [-103, 65, 0],
              rightHand: [1, 35, 5],
              leftUpperLeg: [-2, 0, 6],
              leftLowerLeg: [4, 0, 0],
              leftFoot: [-2, 8, -3],
              rightUpperLeg: [-1, 0, 0],
              rightLowerLeg: [3, 0, 0],
              rightFoot: [-1, -8, 3],
            },
          },
        ],
      },
    ],
  },
  {
    id: "vrma-sprint-dash",
    labelKo: "전력 질주",
    toneKo: "팔·다리 교차 스윙 · 전경 자세",
    sourceHipsHeightM: 0.92,
    segments: [
      {
        segmentId: "stride",
        durationSec: 0.5,
        keyframes: [
          {
            timeSec: 0,
            hipsPosition: [0, 0.78, 0],
            boneRotationsDeg: {
              hips: [12, 8, 0],
              spine: [10, -8, 0],
              chest: [4, -10, 0],
              neck: [-6, 4, 0],
              head: [-12, 6, 0],
              leftUpperArm: [-79, -15, 23],
              leftLowerArm: [-76, 0, 0],
              rightUpperArm: [35, 2, -20],
              rightLowerArm: [-88, 0, 0],
              leftUpperLeg: [25, -6, 7],
              leftLowerLeg: [28, 0, 0],
              leftFoot: [13, -3, -2],
              rightUpperLeg: [-81, -1, -11],
              rightLowerLeg: [80, 0, 0],
              rightFoot: [-18, 2, 2],
            },
          },
          {
            timeSec: 0.2,
            hipsPosition: [0, 0.78, 0],
            boneRotationsDeg: {
              hips: [10, 0, 0],
              spine: [10, 0, 0],
              chest: [4, 0, 0],
              neck: [-6, 0, 0],
              head: [-12, 0, 0],
              leftUpperArm: [-16, -7, 14],
              leftLowerArm: [-101, 0, 0],
              rightUpperArm: [-25, 7, -14],
              rightLowerArm: [-96, 0, 0],
              leftUpperLeg: [-31, -2, 3],
              leftLowerLeg: [100, 0, 0],
              leftFoot: [17, -4, -1],
              rightUpperLeg: [-30, -1, -3],
              rightLowerLeg: [42, 0, 0],
              rightFoot: [-16, 3, 2],
            },
          },
          {
            timeSec: 0.39,
            hipsPosition: [0, 0.78, 0],
            boneRotationsDeg: {
              hips: [12, -8, 0],
              spine: [10, 8, 0],
              chest: [4, 10, 0],
              neck: [-6, -4, 0],
              head: [-12, -6, 0],
              leftUpperArm: [35, -2, 20],
              leftLowerArm: [-88, 0, 0],
              rightUpperArm: [-79, 15, -23],
              rightLowerArm: [-76, 0, 0],
              leftUpperLeg: [-81, 1, 11],
              leftLowerLeg: [80, 0, 0],
              leftFoot: [-18, -2, -2],
              rightUpperLeg: [25, 6, -7],
              rightLowerLeg: [28, 0, 0],
              rightFoot: [13, 3, 2],
            },
          },
        ],
      },
    ],
  },
  {
    id: "vrma-sword-slash",
    labelKo: "검기 일섬",
    toneKo: "어깨 비틀기 · 대각선 내려베기",
    sourceHipsHeightM: 0.92,
    twoFooted: true,
    segments: [
      {
        segmentId: "slash",
        durationSec: 0.45,
        keyframes: [
          {
            timeSec: 0,
            hipsPosition: [0, 0.7, 0],
            boneRotationsDeg: {
              hips: [2, -24, 0],
              spine: [-2, -16, -4],
              chest: [-2, -14, -2],
              neck: [2, 20, 0],
              head: [2, 30, 0],
              leftUpperArm: [-27, 3, 70],
              leftLowerArm: [-49, 0, 0],
              rightUpperArm: [-134, -2, -50],
              rightLowerArm: [-77, 65, 0],
              rightHand: [-42, 27, -5],
              leftUpperLeg: [-39, 26, 23],
              leftLowerLeg: [45, 0, 0],
              leftFoot: [-13, -5, -3],
              rightUpperLeg: [-14, 9, -12],
              rightLowerLeg: [36, 0, 0],
              rightFoot: [-17, -26, 17],
            },
          },
          {
            timeSec: 0.35,
            hipsPosition: [0, 0.6, 0],
            boneRotationsDeg: {
              hips: [14, 20, 0],
              spine: [18, 14, 4],
              chest: [10, 14, 2],
              neck: [-8, -14, 0],
              head: [-16, -24, 0],
              leftUpperArm: [10, -50, 60],
              leftLowerArm: [-40, 0, 0],
              rightUpperArm: [15, 49, -100],
              rightLowerArm: [-22, 65, 0],
              rightHand: [-54, 18, -34],
              leftUpperLeg: [-73, -4, -11],
              leftLowerLeg: [65, 0, 0],
              leftFoot: [-7, -3, -2],
              rightUpperLeg: [22, -35, -3],
              rightLowerLeg: [8, 0, 0],
              rightFoot: [-7, -10, 26],
            },
          },
        ],
      },
    ],
  },
  {
    id: "vrma-cheer-jump",
    labelKo: "환호 도약",
    toneKo: "양팔 만세 · 힘차게 뛰어오르기",
    sourceHipsHeightM: 0.92,
    twoFooted: true,
    segments: [
      {
        segmentId: "cheer",
        durationSec: 0.65,
        keyframes: [
          {
            timeSec: 0,
            hipsPosition: [0, 0.7, 0],
            boneRotationsDeg: {
              hips: [18, 0, 0],
              spine: [14, 0, 0],
              chest: [6, 0, 0],
              neck: [-12, 0, 0],
              head: [-18, 0, 0],
              leftUpperArm: [12, -2, 18],
              leftLowerArm: [-31, -64, 0],
              leftHand: [8, -2, -31],
              rightUpperArm: [12, 2, -18],
              rightLowerArm: [-31, 64, 0],
              rightHand: [8, 2, 31],
              leftUpperLeg: [-63, 0, 8],
              leftLowerLeg: [73, 0, 0],
              leftFoot: [-28, 2, -6],
              rightUpperLeg: [-63, 0, -8],
              rightLowerLeg: [73, 0, 0],
              rightFoot: [-28, -2, 6],
            },
          },
          {
            timeSec: 0.17,
            hipsPosition: [0, 0.87, 0],
            boneRotationsDeg: {
              hips: [5, 0, 0],
              spine: [2, 0, 0],
              neck: [-4, 0, 0],
              head: [-14, 0, 0],
              leftUpperArm: [-76, -7, 20],
              leftLowerArm: [-44, -65, 0],
              leftHand: [0, -7, -7],
              rightUpperArm: [-76, 7, -20],
              rightLowerArm: [-44, 65, 0],
              rightHand: [0, 7, 7],
              leftUpperLeg: [-16, 7, 6],
              leftLowerLeg: [24, 0, 0],
              leftFoot: [-2, -3, -4],
              rightUpperLeg: [-16, -7, -6],
              rightLowerLeg: [24, 0, 0],
              rightFoot: [-2, 3, 4],
            },
          },
          {
            timeSec: 0.5,
            hipsPosition: [0, 1, 0],
            boneRotationsDeg: {
              hips: [-4, 0, 0],
              spine: [-8, 0, 0],
              chest: [-6, 0, 0],
              neck: [-4, 0, 0],
              head: [-10, 0, 0],
              leftUpperArm: [-114, -51, 42],
              leftLowerArm: [-10, -65, 0],
              leftHand: [31, -35, 25],
              rightUpperArm: [-114, 51, -42],
              rightLowerArm: [-10, 65, 0],
              rightHand: [31, 35, -25],
              leftUpperLeg: [-41, -3, 7],
              leftLowerLeg: [88, 0, 0],
              leftFoot: [16, -7, -1],
              rightUpperLeg: [7, -1, -6],
              rightLowerLeg: [53, 0, 0],
              rightFoot: [19, 6, 1],
            },
          },
        ],
      },
    ],
  },
  {
    id: "vrma-dramatic-turn",
    labelKo: "극적 뒤돌아보기",
    toneKo: "어깨 너머 시선 · 긴장감 있는 정지 컷",
    sourceHipsHeightM: 0.92,
    twoFooted: true,
    segments: [
      {
        segmentId: "turn",
        durationSec: 0.7,
        keyframes: [
          {
            timeSec: 0,
            hipsPosition: [0, 0.88, 0],
            boneRotationsDeg: {
              hips: [0, -24, 0],
              spine: [2, -8, 0],
              chest: [1, -6, 0],
              neck: [0, 12, 0],
              head: [0, 18, 0],
              leftUpperArm: [2, -12, 10],
              leftLowerArm: [-15, 0, 0],
              rightUpperArm: [2, 40, -12],
              rightLowerArm: [-15, 0, 0],
              leftUpperLeg: [-2, 0, 3],
              leftLowerLeg: [4, 0, 0],
              leftFoot: [-2, 8, -3],
              rightUpperLeg: [-1, 0, -3],
              rightLowerLeg: [3, 0, 0],
              rightFoot: [-1, -8, 3],
            },
          },
          {
            timeSec: 0.7,
            hipsPosition: [0, 0.87, 0],
            boneRotationsDeg: {
              hips: [0, -92, 0],
              spine: [3, -12, 2],
              chest: [2, -10, 2],
              neck: [2, 36, 0],
              head: [-4, 56, -5],
              leftUpperArm: [-1, -4, 7],
              leftLowerArm: [-15, 0, 0],
              rightUpperArm: [4, 47, -17],
              rightLowerArm: [-15, 0, 0],
              leftUpperLeg: [-2, 0, 3],
              leftLowerLeg: [4, 0, 0],
              leftFoot: [-2, 8, -3],
              rightUpperLeg: [-1, 0, -3],
              rightLowerLeg: [3, 0, 0],
              rightFoot: [-1, -8, 3],
            },
          },
        ],
      },
    ],
  },
  {
    id: "vrma-wall-lean",
    labelKo: "벽 기대어 서기",
    toneKo: "비대칭 체중 실린 대화 구도",
    sourceHipsHeightM: 0.92,
    segments: [
      {
        segmentId: "lean",
        durationSec: 0.6,
        keyframes: [
          {
            timeSec: 0,
            hipsPosition: [0, 0.86, 0],
            boneRotationsDeg: {
              hips: [-4, 6, -2],
              spine: [2, -2, 2],
              chest: [2, -2, 1],
              neck: [2, 4, 0],
              head: [2, 10, -2],
              leftUpperArm: [18, -24, 15],
              leftLowerArm: [-31, 0, 0],
              rightUpperArm: [10, 1, -14],
              rightLowerArm: [-54, 0, 0],
              leftUpperLeg: [2, 0, -2],
              leftLowerLeg: [3, 0, 0],
              leftFoot: [-1, 4, 5],
              rightUpperLeg: [-24, -8, -6],
              rightLowerLeg: [62, 0, 0],
              rightFoot: [-2, -1, 6],
            },
          },
          {
            timeSec: 0.6,
            hipsPosition: [0, 0.85, 0],
            boneRotationsDeg: {
              hips: [-8, 10, -4],
              spine: [2, -4, 3],
              chest: [3, -4, 2],
              neck: [4, 8, 0],
              head: [2, 16, -4],
              leftUpperArm: [35, -36, 22],
              leftLowerArm: [-48, 0, 0],
              rightUpperArm: [2, 2, -14],
              rightLowerArm: [-100, 0, 0],
              leftUpperLeg: [4, 1, -1],
              leftLowerLeg: [4, 0, 0],
              leftFoot: [0, 0, 6],
              rightUpperLeg: [-33, -9, -8],
              rightLowerLeg: [90, 0, 0],
              rightFoot: [14, 3, 5],
            },
          },
        ],
      },
    ],
  },
]);

export interface EvaluateStudioVrmaPresetInput {
  readonly clipId: string;
  readonly cutIndex?: number;
  readonly targetCutCount?: number;
  readonly targetHipsHeightM?: number;
  readonly mirrorPose?: boolean;
}

export interface StudioVrmaMotionPoseResult {
  readonly clip: StudioVrmaMotionClipPreset;
  readonly retargetResult: VrmaRetargetMultiCutResult;
  readonly selectedCut: MultiCutPoseSnapshot;
  readonly cutIndex: number;
  readonly bones: PoseBoneMap;
  readonly boneCount: number;
  /** 발이 땅에서 떨어진 컷에서 낮은 발과 바닥 사이(m). 땅을 딛는 컷은 0이다. */
  readonly clearanceM: number;
}

export function evaluateStudioVrmaPresetToPose(
  input: EvaluateStudioVrmaPresetInput,
): StudioVrmaMotionPoseResult {
  const clip =
    STUDIO_VRMA_MOTION_CLIP_PRESETS.find((item) => item.id === input.clipId) ??
    STUDIO_VRMA_MOTION_CLIP_PRESETS[0]!;
  const targetCutCount = Math.max(1, Math.min(8, Math.round(input.targetCutCount ?? 4)));
  const retargetResult = retargetVrmaMotionToMultiCutKeyframes({
    clipId: clip.id,
    segments: clip.segments,
    sourceHipsHeightM: clip.sourceHipsHeightM,
    targetHipsHeightM: input.targetHipsHeightM ?? clip.sourceHipsHeightM,
    targetCutCount,
    cutSelectionMode: "action-peaks",
    mirrorPose: input.mirrorPose ?? false,
    enforceFootGrounding: true,
  });

  const safeIdx = Math.max(
    0,
    Math.min(retargetResult.extractedCuts.length - 1, Math.round(input.cutIndex ?? 0)),
  );
  const selectedCut = retargetResult.extractedCuts[safeIdx]!;
  const joints: Partial<Record<StudioMannequinJointId, StudioMannequinVec3>> = {};
  for (const bone of VRM_HUMANOID_BONE_NAMES) {
    const [x, y, z] = selectedCut.boneRotationsDeg[bone];
    // 인형에는 윗가슴이 없다. 0은 클립이 적지 않은 관절이다.
    if (bone === "upperChest" || (x === 0 && y === 0 && z === 0)) continue;
    joints[bone === "hips" ? "pelvis" : bone] = [MathUtils.degToRad(x), MathUtils.degToRad(y), MathUtils.degToRad(z)];
  }
  const bones = studioVrmPoseFromMannequin(joints);

  return {
    clip,
    retargetResult,
    selectedCut,
    cutIndex: safeIdx,
    bones,
    boneCount: Object.keys(bones).length,
    clearanceM: Math.min(selectedCut.leftFootY, selectedCut.rightFootY),
  };
}

/** 컷마다 다른 포즈 id. 몸을 제자리로 되돌릴 때 이 id로 그 컷이 떠 있던 높이를 다시 찾는다. */
export function studioVrmaCutPoseId(clipId: string, cutIndex: number): string {
  return `${clipId}:${cutIndex}`;
}

/** `studioVrmaCutPoseId`로 만든 id가 아니면 `undefined`다. */
export function studioVrmaCutClearanceM(poseId: string): number | undefined {
  const [clipId = "", cutIndex] = poseId.split(":");
  if (!STUDIO_VRMA_MOTION_CLIP_PRESETS.some(({ id }) => id === clipId)) return undefined;
  return evaluateStudioVrmaPresetToPose({ clipId, cutIndex: Number(cutIndex) }).clearanceM;
}
