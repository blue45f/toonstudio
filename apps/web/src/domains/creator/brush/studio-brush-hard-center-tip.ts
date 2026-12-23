/**
 * 경도로 정한 둥근 촉.
 *
 * 다른 앱의 둥근 붓은 경도를 "꽉 찬 가운데의 크기, 지름의 몇 %"로 적는다. 예전에는 가장 가까운 내장 모양으로 바꿔, 단단한 붓은 작은
 * 원 수백 개가 뭉친 울퉁불퉁한 덩어리가 되고 중간 경도는 가장자리가 딱딱해졌다. 여기서는 경도를 그대로 지킨다. 가운데 밖이 어떤
 * 곡선으로 옅어지는지는 공개 설명서에 없어, 양 끝의 기울기가 0인 부드러운 곡선을 쓴다.
 */

import type { NormalizedStudioBrushTipSettings } from "./studio-brush-tip-stamp";

const MAP_SIZE = 256;

/** 가운데에서 가장자리까지의 진하기를 `size`×`size`칸에 편다. `softness`는 옅어지는 구간이 반지름에서 차지하는 몫이다. */
export function buildStudioHardCenterAlphas(softness: number, size: number): Float32Array {
  const alphas = new Float32Array(size * size);
  for (let index = 0; index < alphas.length; index += 1) {
    const x = (2 * (index % size) + 1) / size - 1, y = (2 * Math.floor(index / size) + 1) / size - 1;
    const inside = 1 - Math.sqrt(x * x + y * y);
    if (inside <= 0) continue;
    const rise = softness > 0 ? Math.min(1, inside / softness) : 1;
    // 마지막 한 칸은 넓이만큼만 칠해, 경도 100%에서도 가장자리가 계단지지 않는다.
    alphas[index] = rise * rise * (3 - 2 * rise) * Math.min(1, inside * size / 2);
  }
  return alphas;
}

/** `hardness`는 0..1이다. 이 값을 모르는 편집기에서는 가장 가까운 내장 모양으로 그려진다. */
export function studioHardCenterTip(hardness: number): NormalizedStudioBrushTipSettings {
  const center = Math.min(1, Math.max(0, hardness));
  return { shape: center > 0.5 ? "round" : "soft", softness: 1 - center, alphaMapBase64: null, alphaMapSize: MAP_SIZE, edge: "hard-center" };
}
