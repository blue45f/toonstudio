import { useMemo, useState } from "react";
import { createStudioVrmGarmentFitReader } from "./studio-vrm-garment-fit";
import { selectKnitMetrics } from "./studio-vrm-knit-underlay";

import type { PoseBoneMap } from "./studio-vrm-poser-utils";
import type { WardrobeMetrics, WardrobeState } from "./studio-vrm-wardrobe";

/** 리그를 교체할 때 잰 단면은 보존하고 착장에 맞춰 표시와 맞음새 검사에 쓸 단면을 함께 바꾼다. */
export function useStudioVrmWardrobeFit(
  wardrobeState: WardrobeState, wardrobeAutoHide: boolean, customBones: PoseBoneMap,
) {
  const [measuredWardrobe, setWardrobeMetrics] = useState<WardrobeMetrics | null>(null);
  const topId = wardrobeState.top?.itemId;
  const outerId = wardrobeState.outer?.itemId;
  const wardrobeMetrics = useMemo(
    () => measuredWardrobe && selectKnitMetrics(measuredWardrobe, wardrobeAutoHide, topId, outerId),
    [measuredWardrobe, wardrobeAutoHide, topId, outerId],
  );
  const [readGarmentFit] = useState(createStudioVrmGarmentFitReader);
  const wardrobeFitReport = readGarmentFit(wardrobeState, wardrobeMetrics, customBones);
  return { wardrobeMetrics, setWardrobeMetrics, wardrobeFitReport };
}
