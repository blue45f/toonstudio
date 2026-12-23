import { applyPoserVisualState } from "./studio-vrm-poser-utils";

import type { StudioVrmHandCover } from "./studio-vrm-body-surface";
import type { FingerRotationMap, PoseBoneMap } from "./studio-vrm-poser-utils";
import type { VRM } from "@pixiv/three-vrm";

/** 손의 4분의 1까지는 소매나 옷깃에 가려도 손 모양이 읽힌다. */
const HIDDEN = 0.25;

/**
 * 손을 옮긴 자세를 고르되, 손이 머리나 몸통에 가려지거나 묻히지 않게 한다.
 *
 * `move(out)`은 손을 옮기고 +Z로 `out`(m)만큼 더 내민 자세를 준다. `measure`가 옮긴 손이 숨었다고 보면 `side` 쪽(앞 1, 뒤 -1)으로
 * 그만큼 더 내민다. 팔이 짧아 몸을 돌아 나오지 못하면, 손이 몸속으로 사라지느니 받은 자세를 그대로 둔다. `rig`가 받은 자세일 때 부른다.
 */
export function keepStudioVrmHandsInView(
  rig: VRM,
  { bones, fingerEdits }: { readonly bones: PoseBoneMap; readonly fingerEdits?: FingerRotationMap },
  { measure, side, pushOut }: { readonly measure: () => StudioVrmHandCover; readonly side: 1 | -1; readonly pushOut: boolean },
  move: (out: number) => PoseBoneMap,
): PoseBoneMap {
  const coverAfter = (next: PoseBoneMap) => {
    applyPoserVisualState(rig, { bones: next, fingerEdits, yOffset: 0 });
    return measure();
  };
  let result = move(0);
  let cover = coverAfter(result);
  if (cover.share <= HIDDEN) return result;
  if (pushOut) {
    result = move(side * cover.depth);
    cover = coverAfter(result);
  }
  return cover.share <= HIDDEN || cover.share <= coverAfter(bones).share + 0.1 ? result : bones;
}
