import { lowestStudioVrmBodyHeightInPose, sampleStudioVrmBodySurface } from "./studio-vrm-body-surface";
import { createStudioVrmPoseEvaluationRig } from "./studio-vrm-pose-evaluation-rig";
import { applyPoserVisualState } from "./studio-vrm-poser-utils";

import type { VRM } from "@pixiv/three-vrm";
import type { FingerRotationMap, FullVrmState, PoseBoneMap } from "./studio-vrm-poser-utils";
import type { StudioVrmIkConstraint, StudioVrmPoseTranslations } from "./studio-vrm-scene-document";

/** 다리가 나온 사진은 바닥에 새로 딛는 자세다. 나오지 않은 사진은 지금 자세가 바닥에서 떠 있는 만큼을 지킨다. */
export function movesStudioVrmLegs(bones: readonly string[]): boolean {
  return bones.some((bone) => /Leg|Foot|Toes/u.test(bone));
}

/**
 * 고른 자세를 바닥에 놓는 캐릭터의 높이(m).
 *
 * 같은 자세라도 다리 길이 · 신발 · 체형에 따라 몸에서 가장 낮은 곳이 달라진다. 자세마다 높이를 적어 두면
 * 무릎을 꿇은 캐릭터는 바닥에 묻히고 앉은 캐릭터는 뜨므로, 고를 때마다 지금 캐릭터의 몸으로 잰다.
 */
export function studioVrmPoseHeightOnFloor(
  vrm: VRM | null | undefined,
  { bones, fingerEdits, poseTranslations }: {
    readonly bones: PoseBoneMap;
    readonly fingerEdits?: FingerRotationMap;
    readonly poseTranslations?: StudioVrmPoseTranslations;
  },
  { floorHeight = 0, clearanceM = 0 }: { readonly floorHeight?: number; readonly clearanceM?: number } = {},
): number {
  let lowest = 0;
  // 메시가 없는 뼈대는 잴 몸이 없다. 캐릭터가 선 자리를 바닥으로 본다.
  if (vrm?.scene && sampleStudioVrmBodySurface(vrm).size > 0) {
    const rig = createStudioVrmPoseEvaluationRig(vrm);
    applyPoserVisualState(rig, { bones, fingerEdits, poseTranslations, yOffset: 0 });
    lowest = lowestStudioVrmBodyHeightInPose(vrm, rig) ?? 0;
  }
  return floorHeight + clearanceM - lowest;
}

/** 고정한 발이 있으면 몸의 높이를 옮기지 않는다. 발은 고정점에 남으므로 다리만 더 굽거나 고정점에 닿지 못한다. */
export function pinsStudioVrmFoot(constraints: readonly StudioVrmIkConstraint[]): boolean {
  return constraints.some(({ enabled, locked, effector }) => enabled && locked && effector.endsWith("Foot"));
}

/** 지금 자세를 다듬은 `after`를, 다듬기 전에 몸이 바닥에서 떠 있던 만큼 그대로 띄운다. */
export function keepStudioVrmPoseClearance(vrm: VRM | null | undefined, before: FullVrmState, after: FullVrmState): FullVrmState {
  if (pinsStudioVrmFoot(after.ikConstraints)) return after;
  const heightOnFloor = ({ bones, fingerOverrides, poseTranslations }: FullVrmState) => (
    studioVrmPoseHeightOnFloor(vrm, { bones, fingerEdits: fingerOverrides, poseTranslations })
  );
  return { ...after, yOffset: after.yOffset + (heightOnFloor(after) - heightOnFloor(before)) };
}
