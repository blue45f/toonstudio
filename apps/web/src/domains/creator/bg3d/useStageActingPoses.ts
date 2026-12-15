import { useMemo } from "react";
import {
  buildStagePoseJointOverrides, STUDIO_STAGE_ACTING_POSE_PRESETS,
  type StageJointDescriptorLike,
} from "./studio-stage-pose-presets";

// 각 칸은 실제 배역을 120×162로 렌더링했다. 지원하지 않는 자세가 빠져도 순서를 유지한다.
export const STAGE_POSE_TILES = [
  ["relaxed-stand", "서기", "Stand"],
  ["dialogue-explain", "대화", "Gesture"],
  ["confident-crossed", "팔짱", "Crossed"],
  ["contrapposto-idle", "짝다리", "Shift"],
  ["chair-seated", "착석", "Seated"],
  ["walk-forward", "걷기", "Walk"],
  ["surprised-step-back", "놀람", "Back"],
  ["dramatic-point", "지목", "Point"],
] as const;

export function useStageActingPoses(joints: readonly StageJointDescriptorLike[], enabled: boolean) {
  return useMemo(() => enabled ? STUDIO_STAGE_ACTING_POSE_PRESETS.flatMap(preset => {
    const overrides = buildStagePoseJointOverrides(joints, preset);
    const index = STAGE_POSE_TILES.findIndex(([id]) => id === preset.id);
    return overrides.length ? [{ preset, overrides, index }] : [];
  }) : [], [joints, enabled]);
}
