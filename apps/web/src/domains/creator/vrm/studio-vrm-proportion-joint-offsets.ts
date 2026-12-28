/**
 * 체형 비율 플랜의 관절 이동량 — 본마다 자식 관절을 rest 대비 얼마나 옮길지 정하는 순수 함수.
 * 비율 코어의 `resolveVrmProportionPlan` 이 본 종류에 따라 하나를 고른다. 모든 식이
 * `rest * (factor - 1)` 꼴이라 중립 비율에서는 정확히 0 이 된다.
 */

import type { StudioHumanoidBoneName } from "./humanoid-bones";
import type {
  StudioVrmBoneRest,
  StudioVrmProportions,
  StudioVrmVec3,
} from "./studio-vrm-proportion-schema";

/** 본 계층을 거슬러 오를 때의 깊이 상한. 끊기거나 순환하는 스냅샷에서 무한 루프를 막는다. */
export const MAX_BONE_DEPTH = 64;

export function scaleVec(offset: StudioVrmVec3, factor: number): StudioVrmVec3 {
  return [offset[0] * factor, offset[1] * factor, offset[2] * factor];
}

/**
 * 어깨 폭은 **좌우로만** 넓힌다. 쇄골·어깨 오프셋에는 세로 성분도 있다 — 기준 골격의 쇄골은
 * 위로 0.05, 어깨·목 본이 없는 생성 리그는 척추→위팔이 (±0.155, 0.25)·키다. 벡터 전체에 배율을
 * 곱하면 어깨가 넓어질 때 어깨선이 함께 올라가, 생성 리그에서는 어깨 너비 1.4 가 위팔 관절을
 * 0.1·키만큼 띄웠다. 살갗은 척추·머리에만 스킨되어 따라 올라가지 않으므로, 그 위에 얹힌
 * 콜라이더가 목과 두개골 쪽으로 밀려 올라갔다. 세로·앞뒤 성분은 전체 키만 따른다.
 */
export function shoulderSpanOffset(offset: StudioVrmVec3, p: StudioVrmProportions): StudioVrmVec3 {
  return [
    offset[0] * (p.shoulderWidth * p.overallHeight - 1),
    offset[1] * (p.overallHeight - 1),
    offset[2] * (p.overallHeight - 1),
  ];
}

function chainLengthY(
  byName: ReadonlyMap<StudioHumanoidBoneName, StudioVrmBoneRest>,
  from: StudioHumanoidBoneName,
  to: StudioHumanoidBoneName
): number {
  // from(조상) → to(자손) 사이 rest 오프셋 Y 누적. 체인이 끊기면 0.
  let total = 0;
  let cursor: StudioHumanoidBoneName | null = to;
  for (let depth = 0; depth < MAX_BONE_DEPTH && cursor; depth += 1) {
    if (cursor === from) return total;
    const bone: StudioVrmBoneRest | undefined = byName.get(cursor);
    if (!bone) return 0;
    total += bone.restOffset[1];
    cursor = bone.parent;
  }
  return 0;
}

export function hipsTargetOffset(
  byName: ReadonlyMap<StudioHumanoidBoneName, StudioVrmBoneRest>,
  hips: StudioVrmBoneRest,
  p: StudioVrmProportions
): StudioVrmVec3 {
  // 다리가 길어지거나 발이 커지면 발바닥이 바닥을 뚫으므로 hips 를 그만큼 들어올린다.
  // 각 항이 `rest * (factor - 1)` 꼴이라 중립에서는 정확히 0 이 된다.
  const ankleName: StudioHumanoidBoneName = byName.has("leftFoot") ? "leftFoot" : "rightFoot";
  const legDropY = chainLengthY(byName, "hips", ankleName); // 보통 음수(아래로 내려감)
  const ankleHeight = hips.restOffset[1] + legDropY;
  const legRest = -legDropY;

  const deltaY =
    ankleHeight * (p.footScale * p.overallHeight - 1) + legRest * (p.legLength * p.overallHeight - 1);

  return [
    hips.restOffset[0] * (p.overallHeight - 1),
    deltaY,
    hips.restOffset[2] * (p.overallHeight - 1),
  ];
}
