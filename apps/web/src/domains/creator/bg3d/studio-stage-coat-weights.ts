import type { Bone } from "three";

/**
 * 검증한 태경 예복의 양 규격에서 옷자락에 오른손과 새끼손가락 끝의 영향이 섞였다.
 * 첫 가중치가 허벅지인 정점만 골라 손을 떼고 양 허벅지와 골반의 원래 비율을 유지한다.
 */
export function releaseStageCoatHem(bones: readonly Bone[], indices: Uint8Array, weights: Uint8Array): boolean {
  const thigh = bones.map(bone => /(?:Left|Right)UpLeg$/u.test(bone.name));
  const stray = bones.map(bone => /RightHand(?:Pinky3)?$/u.test(bone.name));
  let changed = false;
  for (let base = 0; base < weights.length; base += 4) {
    if (!thigh[indices[base]]) continue;
    let removed = 0;
    for (let k = base + 1; k < base + 4; k++) if (stray[indices[k]]) removed += weights[k];
    if (!removed || removed >= 128) continue;

    // 작은 가중치부터 반올림하고 나머지를 주 관절에 배분해 8비트 합을 정확히 255로 맞춘다.
    let remaining = 255;
    for (let k = base + 1; k < base + 4; k++) {
      weights[k] = stray[indices[k]] ? 0 : Math.round(weights[k] * 255 / (255 - removed));
      remaining -= weights[k];
    }
    weights[base] = remaining;
    changed = true;
  }
  return changed;
}
