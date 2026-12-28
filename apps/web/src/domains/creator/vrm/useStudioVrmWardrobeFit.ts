import { useMemo, useState } from "react";
import { createStudioVrmGarmentFitReader } from "./studio-vrm-garment-fit";
import { knitUnderlayMetrics, usesKnitUnderlay, wardrobeMetricsBySlot } from "./studio-vrm-knit-underlay";

import type { PoseBoneMap } from "./studio-vrm-poser-utils";
import type { WardrobeMetrics, WardrobeState } from "./studio-vrm-wardrobe";

/** 리그를 교체할 때 잰 단면은 보존하고 착장에 맞춰 표시와 맞음새 검사에 쓸 단면을 함께 바꾼다. */
export function useStudioVrmWardrobeFit(
  wardrobeState: WardrobeState, wardrobeAutoHide: boolean, customBones: PoseBoneMap,
) {
  const [measuredWardrobe, setWardrobeMetrics] = useState<WardrobeMetrics | null>(null);
  // 같은 리그에서 스웨터와 가디건을 번갈아 입어도 니트용 단면은 하나만 유지한다.
  const knit = useMemo(() => measuredWardrobe && knitUnderlayMetrics(measuredWardrobe), [measuredWardrobe]);
  const wardrobeMetrics = usesKnitUnderlay(wardrobeAutoHide, wardrobeState.top?.itemId, wardrobeState.outer?.itemId)
    ? knit : measuredWardrobe;
  const wardrobeSlotMetrics = useMemo(
    () => measuredWardrobe && wardrobeMetrics && wardrobeMetricsBySlot(measuredWardrobe, wardrobeMetrics),
    [measuredWardrobe, wardrobeMetrics],
  );
  const [readGarmentFit] = useState(createStudioVrmGarmentFitReader);
  const wardrobeFitReport = readGarmentFit(wardrobeState, wardrobeMetrics, customBones);
  return { wardrobeMetrics, wardrobeSlotMetrics, setWardrobeMetrics, wardrobeFitReport };
}
