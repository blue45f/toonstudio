import { POSER_FINGER_BONES } from "../../studio-pose-presets";

import type { CharacterPoseDocumentV3 } from "./character-pose";
import type { CharacterQuaternion } from "../pose/character-pose";
import type { CharacterHandSide } from "../sculpt-workspace/character-sculpt-contract";

export const HAND_COMPARISON_PREFIX = "shaper.compare/hand/";

/** 손목과 팔, 반대 손, 고정한 관절은 현재 구도에 그대로 둔다. */
export function handComparisonPose(
  current: CharacterPoseDocumentV3, opening: CharacterPoseDocumentV3,
  side: CharacterHandSide, held: readonly string[],
): CharacterPoseDocumentV3 | null {
  if (current.bones === opening.bones) return null;
  const locked = new Set([...held, ...current.fixedControllers.filter(pin => pin.lockRotation).map(pin => pin.bone)]);
  let bones: Record<string, CharacterQuaternion> | undefined;
  for (const name of POSER_FINGER_BONES) {
    if ((side !== "both" && !name.startsWith(side)) || locked.has(name)) continue;
    const before = opening.bones[name];
    const after = current.bones[name];
    // q와 -q는 같은 회전이다. 포즈를 바꾸면서 생긴 정규화 오차도 비교 대상에서 뺀다.
    if (before === after || (before && after && (before.every((v, i) => Math.abs(v - after[i]) < 1e-6)
      || before.every((v, i) => Math.abs(v + after[i]) < 1e-6)))) continue;
    bones ??= { ...current.bones };
    // 저장한 회전이 없는 손가락은 연결된 컷이나 모델을 처음 열었을 때의 굽힘으로 돌아간다.
    if (before) bones[name] = before;
    else delete bones[name];
  }
  return bones ? { ...current, bones } : null;
}
