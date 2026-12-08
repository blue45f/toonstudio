/**
 * ToonStudio VRM 포저 내장 `.vrma` 모션 클립 프리셋 · 멀티컷 키프레임 추출 · 좌우 미러 변환기.
 *
 * `vrma-motion-retarget-and-mirror.ts` 의 다중 세그먼트 리타게팅·지면 접지 솔버를 호출해
 * `StudioVrmPoser` 가 직접 적용할 수 있는 라디안 `PoseBoneMap` 으로 변환한다.
 */
import * as THREE from "three";

import {
  VRM_HUMANOID_BONE_NAMES,
  retargetVrmaMotionToMultiCutKeyframes,
  type MultiCutPoseSnapshot,
  type VrmaMotionSegmentInput,
  type VrmaRetargetMultiCutResult,
} from "../studio-3d-modeling-npr-pipeline/vrma-motion-retarget-and-mirror";

import type { PoseBoneMap } from "./studio-vrm-poser-utils";
import type { VRMHumanBoneName } from "@pixiv/three-vrm";

export interface StudioVrmaMotionClipPreset {
  readonly id: string;
  readonly labelKo: string;
  readonly toneKo: string;
  readonly segments: readonly VrmaMotionSegmentInput[];
  readonly sourceHipsHeightM: number;
}

export const STUDIO_VRMA_MOTION_CLIP_PRESETS: readonly StudioVrmaMotionClipPreset[] = Object.freeze([
  {
    id: "vrma-greeting-wave",
    labelKo: "반가운 손인사",
    toneKo: "오른손 들어 흔들기 · 상체 기울임",
    sourceHipsHeightM: 0.92,
    segments: [
      {
        segmentId: "lift",
        durationSec: 0.6,
        keyframes: [
          {
            timeSec: 0,
            hipsPosition: [0, 0.92, 0],
            boneRotationsDeg: {
              spine: [-2, -4, 0],
              head: [-4, 6, 4],
              rightUpperArm: [-25, -18, 42],
              rightLowerArm: [48, 0, 0],
            },
          },
          {
            timeSec: 0.6,
            hipsPosition: [0, 0.92, 0],
            boneRotationsDeg: {
              spine: [-3, -6, -2],
              chest: [-2, -4, 0],
              head: [-6, 10, 6],
              rightUpperArm: [-52, -24, 118],
              rightLowerArm: [82, 0, 0],
              rightHand: [0, 0, -14],
              leftUpperArm: [-8, 8, -14],
              leftLowerArm: [18, 0, 0],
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
            hipsPosition: [0, 0.92, 0],
            boneRotationsDeg: {
              spine: [-2, -5, -3],
              head: [-5, 8, 8],
              rightUpperArm: [-55, -20, 128],
              rightLowerArm: [95, 0, 0],
              rightHand: [0, 0, 18],
            },
          },
          {
            timeSec: 0.8,
            hipsPosition: [0, 0.92, 0],
            boneRotationsDeg: {
              spine: [-2, -4, 2],
              head: [-4, 8, 4],
              rightUpperArm: [-50, -26, 112],
              rightLowerArm: [70, 0, 0],
              rightHand: [0, 0, -18],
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
        segmentId: "stride-a",
        durationSec: 0.5,
        keyframes: [
          {
            timeSec: 0,
            hipsPosition: [0, 0.86, 0],
            boneRotationsDeg: {
              hips: [10, 8, 0],
              spine: [16, -8, 0],
              head: [-12, 0, 0],
              leftUpperArm: [-46, 0, -14],
              leftLowerArm: [92, 0, 0],
              rightUpperArm: [48, 0, 14],
              rightLowerArm: [84, 0, 0],
              leftUpperLeg: [34, 0, 0],
              leftLowerLeg: [-24, 0, 0],
              rightUpperLeg: [-58, 0, 0],
              rightLowerLeg: [-68, 0, 0],
            },
          },
          {
            timeSec: 0.5,
            hipsPosition: [0, 0.88, 0],
            boneRotationsDeg: {
              hips: [12, -10, 0],
              spine: [18, 10, 0],
              head: [-14, 0, 0],
              leftUpperArm: [52, 0, -14],
              leftLowerArm: [86, 0, 0],
              rightUpperArm: [-48, 0, 14],
              rightLowerArm: [96, 0, 0],
              leftUpperLeg: [-62, 0, 0],
              leftLowerLeg: [-72, 0, 0],
              rightUpperLeg: [32, 0, 0],
              rightLowerLeg: [-20, 0, 0],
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
    segments: [
      {
        segmentId: "windup",
        durationSec: 0.45,
        keyframes: [
          {
            timeSec: 0,
            hipsPosition: [0, 0.84, 0],
            boneRotationsDeg: {
              hips: [6, 26, 0],
              spine: [10, 22, -4],
              chest: [4, 18, 0],
              head: [-8, -28, 0],
              rightUpperArm: [-78, -32, 88],
              rightLowerArm: [52, 0, 0],
              leftUpperArm: [-32, 24, -40],
              leftLowerArm: [64, 0, 0],
              leftUpperLeg: [-28, 0, -8],
              leftLowerLeg: [-36, 0, 0],
              rightUpperLeg: [24, 0, 10],
              rightLowerLeg: [-18, 0, 0],
            },
          },
          {
            timeSec: 0.45,
            hipsPosition: [0, 0.8, 0],
            boneRotationsDeg: {
              hips: [14, -34, 0],
              spine: [18, -28, 6],
              chest: [8, -22, 4],
              head: [-12, 34, -4],
              rightUpperArm: [46, 38, 22],
              rightLowerArm: [24, 0, 0],
              leftUpperArm: [22, -18, -36],
              leftLowerArm: [48, 0, 0],
              leftUpperLeg: [-42, 0, -10],
              leftLowerLeg: [-54, 0, 0],
              rightUpperLeg: [28, 0, 12],
              rightLowerLeg: [-14, 0, 0],
            },
          },
        ],
      },
    ],
  },
  {
    id: "vrma-cheer-jump",
    labelKo: "환호 도약",
    toneKo: "양팔 만세 · 활기찬 착지 포즈",
    sourceHipsHeightM: 0.92,
    segments: [
      {
        segmentId: "cheer",
        durationSec: 0.65,
        keyframes: [
          {
            timeSec: 0,
            hipsPosition: [0, 0.84, 0],
            boneRotationsDeg: {
              spine: [10, 0, 0],
              head: [-8, 0, 0],
              leftUpperArm: [18, 0, -24],
              leftLowerArm: [46, 0, 0],
              rightUpperArm: [18, 0, 24],
              rightLowerArm: [46, 0, 0],
              leftUpperLeg: [-34, 0, -6],
              leftLowerLeg: [-48, 0, 0],
              rightUpperLeg: [-34, 0, 6],
              rightLowerLeg: [-48, 0, 0],
            },
          },
          {
            timeSec: 0.65,
            hipsPosition: [0, 0.96, 0],
            boneRotationsDeg: {
              spine: [-10, 0, 0],
              chest: [-8, 0, 0],
              head: [-14, 4, 4],
              leftUpperArm: [-88, -14, -138],
              leftLowerArm: [28, 0, 0],
              rightUpperArm: [-88, 14, 138],
              rightLowerArm: [28, 0, 0],
              leftUpperLeg: [-14, 0, -8],
              leftLowerLeg: [-32, 0, 0],
              rightUpperLeg: [-22, 0, 10],
              rightLowerLeg: [-42, 0, 0],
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
    segments: [
      {
        segmentId: "turn",
        durationSec: 0.7,
        keyframes: [
          {
            timeSec: 0,
            hipsPosition: [0, 0.91, 0],
            boneRotationsDeg: {
              hips: [0, -14, 0],
              spine: [4, -18, 0],
              chest: [2, -20, 0],
              neck: [0, 26, 0],
              head: [-6, 48, -6],
              leftUpperArm: [-10, 0, -14],
              leftLowerArm: [26, 0, 0],
              rightUpperArm: [12, 0, 16],
              rightLowerArm: [34, 0, 0],
            },
          },
          {
            timeSec: 0.7,
            hipsPosition: [0, 0.91, 0],
            boneRotationsDeg: {
              hips: [0, -24, 0],
              spine: [5, -24, 2],
              chest: [3, -24, 2],
              neck: [0, 34, 0],
              head: [-8, 58, -8],
              leftUpperArm: [-18, 12, -22],
              leftLowerArm: [48, 0, 0],
              rightUpperArm: [16, -8, 18],
              rightLowerArm: [38, 0, 0],
              leftUpperLeg: [-10, -4, -4],
              rightUpperLeg: [12, 8, 6],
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
            hipsPosition: [0, 0.9, 0],
            boneRotationsDeg: {
              hips: [-6, 10, -5],
              spine: [-4, -6, 6],
              head: [6, -16, -6],
              leftUpperArm: [14, -16, -24],
              leftLowerArm: [64, 0, 0],
              rightUpperArm: [8, 10, 18],
              rightLowerArm: [36, 0, 0],
              leftUpperLeg: [-14, 6, -4],
              leftLowerLeg: [-16, 0, 0],
              rightUpperLeg: [6, -12, 8],
              rightLowerLeg: [-32, 0, 0],
            },
          },
          {
            timeSec: 0.6,
            hipsPosition: [0, 0.89, 0],
            boneRotationsDeg: {
              hips: [-8, 14, -6],
              spine: [-6, -8, 8],
              head: [8, -22, -8],
              leftUpperArm: [18, -20, -28],
              leftLowerArm: [72, 0, 0],
              rightUpperArm: [12, 12, 20],
              rightLowerArm: [42, 0, 0],
              leftUpperLeg: [-18, 8, -5],
              leftLowerLeg: [-20, 0, 0],
              rightUpperLeg: [8, -14, 10],
              rightLowerLeg: [-38, 0, 0],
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
  const bones: PoseBoneMap = {};
  let boneCount = 0;

  for (const bone of VRM_HUMANOID_BONE_NAMES) {
    const rot = selectedCut.boneRotationsDeg[bone];
    if (!rot) continue;
    if (Math.abs(rot[0]) < 1e-4 && Math.abs(rot[1]) < 1e-4 && Math.abs(rot[2]) < 1e-4) continue;
    bones[bone as VRMHumanBoneName] = {
      rotation: [
        THREE.MathUtils.degToRad(rot[0]),
        THREE.MathUtils.degToRad(rot[1]),
        THREE.MathUtils.degToRad(rot[2]),
      ],
    };
    boneCount += 1;
  }

  return {
    clip,
    retargetResult,
    selectedCut,
    cutIndex: safeIdx,
    bones,
    boneCount,
  };
}
