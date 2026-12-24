import { scanMagicWandRegionFromImageData, traceMaskContours, type MagicWandRegion } from "../studio-magic-wand";
import { computeReferenceAutoSelectMask } from "./studio-shrink-selection";

import type { StudioMagicWandWorkerRunRequest } from "./magic-wand-worker-protocol";

/** 마술봉 한 번의 계산. 선 틈을 막을 때만 틈을 넘지 않는 훑기를 쓰고, 아니면 예전과 같은 결과를 낸다. */
export function scanMagicWandRequest({
  data, w, h, startX, startY, tolerance, closeGapRadius = 0,
}: StudioMagicWandWorkerRunRequest): MagicWandRegion {
  if (closeGapRadius <= 0) return scanMagicWandRegionFromImageData(data, w, h, startX, startY, tolerance);
  const { mask } = computeReferenceAutoSelectMask(
    { data, width: w, height: h },
    { x: startX, y: startY },
    { colorTolerance: tolerance, closeGapRadius },
  );
  return traceMaskContours(mask.map((value) => (value > 0 ? 1 : 0)), w, h, startX, startY);
}
