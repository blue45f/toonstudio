import { Euler } from "three";

import { isStudioHumanoidBoneName } from "../studio-humanoid-bones";
import { resolveFingerAdductPolarity, resolveFingerCurlPolarity } from "./studio-vrm-poser-utils";

import type { VRM } from "@pixiv/three-vrm";
import type { VrmBoneSmoother } from "./studio-vrm-bone-smoother";

type FingerAngles = Record<string, readonly [number, number, number]>;

/** 추적·편집·저장이 같은 손가락 축을 쓴다. 모델별 축 탐색은 매 렌더 프레임 반복하지 않는다. */
export function createStudioVrmWebcamHandPreview(vrm: VRM) {
  const polarities = new Map<string, { curl: number; adduct: number }>();
  const euler = new Euler();
  return (fingers: FingerAngles, smoother: VrmBoneSmoother, delta: number): FingerAngles => {
    const displayed: FingerAngles = {};
    for (const side of ["left", "right"] as const) {
      const entries = Object.entries(fingers).filter(([name]) => name.startsWith(side));
      if (!entries.length) continue;
      const indexSpread = fingers[`${side}IndexProximal`]?.[1] ?? 0;
      const key = `${side}:${entries.reduce((sum, [, value]) => sum + value[2], 0) < 0}:${indexSpread < 0}`;
      let axes = polarities.get(key);
      if (!axes) {
        axes = { curl: resolveFingerCurlPolarity(vrm, fingers, side), adduct: resolveFingerAdductPolarity(vrm, fingers, side) };
        polarities.set(key, axes);
      }
      for (const [name, value] of entries) {
        if (!isStudioHumanoidBoneName(name)) continue;
        const node = vrm.humanoid.getNormalizedBoneNode(name);
        if (!node) continue;
        euler.setFromQuaternion(smoother.smooth(name, value, delta), "XYZ");
        displayed[name] = [euler.x, euler.y, euler.z];
        node.rotation.set(euler.x, euler.y * (name.includes("Thumb") ? -axes.adduct : axes.adduct), euler.z * axes.curl, "XYZ");
      }
    }
    return displayed;
  };
}
