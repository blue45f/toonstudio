import { applyPoserVisualState } from "./studio-vrm-poser-utils";

import type { StudioVrmHandCover } from "./studio-vrm-body-surface";
import type { FingerRotationMap, PoseBoneMap } from "./studio-vrm-poser-utils";
import type { VRM } from "@pixiv/three-vrm";

/** 손의 4분의 1까지는 소매나 옷깃에 가려도 손 모양이 읽힌다. */
const HIDDEN = 0.25;

/** 한꺼번에 재고 내미는 손. 두 손이 함께 움직이면 하나로 묶는다. */
export interface StudioVrmHandInView {
  /** 지금 자세에서 머리나 몸통에 가려지거나 묻힌 정도. */
  readonly measure: () => StudioVrmHandCover;
  /** 숨었을 때 거듭 내미는 횟수. */
  readonly pushes: number;
  /** 갈 곳을 원래보다 +Z로 `out`(m)만큼 더 내민 곳으로 바꾼다. */
  readonly push: (out: number) => void;
}

/**
 * 손을 옮긴 자세를 고르되, 손이 머리나 몸통에 가려지거나 묻히지 않게 한다.
 *
 * `move()`는 손을 모두 갈 곳으로 옮긴 자세를 준다. 숨은 손은 `side` 쪽(앞 1, 뒤 -1)으로 더 내민다. 팔이 짧으면 내민 만큼 다 나오지
 * 못하고, 한 손을 내밀면 다른 손이 다시 묻히기도 하므로 옮길 때마다 모두 다시 잰다. 그래도 몸을 돌아 나오지 못하면, 손이 몸속으로
 * 사라지느니 받은 자세를 그대로 둔다.
 */
export function keepStudioVrmHandsInView(
  rig: VRM,
  { bones, fingerEdits }: { readonly bones: PoseBoneMap; readonly fingerEdits?: FingerRotationMap },
  side: 1 | -1,
  hands: readonly StudioVrmHandInView[],
  move: () => PoseBoneMap,
): PoseBoneMap {
  const measureIn = (pose: PoseBoneMap) => {
    applyPoserVisualState(rig, { bones: pose, fingerEdits, yOffset: 0 });
    return hands.map(({ measure }) => measure());
  };
  const outs = hands.map(() => 0);
  let moved = move();
  let covers = measureIn(moved);
  for (let turn = 0; covers.some(({ share }, index) => share > HIDDEN && turn < hands[index]!.pushes); turn += 1) {
    covers.forEach(({ share, depth }, index) => {
      if (share <= HIDDEN || turn >= hands[index]!.pushes) return;
      outs[index] = Math.max(outs[index]! * 2, outs[index]! + depth);
      hands[index]!.push(side * outs[index]!);
    });
    moved = move();
    covers = measureIn(moved);
  }
  if (covers.every(({ share }) => share <= HIDDEN)) return moved;
  const received = measureIn(bones);
  return covers.every(({ share }, index) => share <= HIDDEN || share <= received[index]!.share + 0.1) ? moved : bones;
}
