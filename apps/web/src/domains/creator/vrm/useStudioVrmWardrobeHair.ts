import { useLayoutEffect } from "react";

import type { StudioVrmGarmentFitReport } from "./studio-vrm-garment-fit";
import type { WardrobeMetrics, WardrobeSlot } from "./studio-vrm-wardrobe";
import { fitStudioVrmWardrobeHair } from "./studio-vrm-wardrobe-hair-fit";

import type { VRM } from "@pixiv/three-vrm";

/** 맨 바깥 상의 한 벌만 모발을 관리한다. 색이나 무늬 편집으로는 스킨 버퍼를 다시 만들지 않는다. */
export function useStudioVrmWardrobeHair(
  vrm: VRM, metrics: WardrobeMetrics, slot: WardrobeSlot, outfit: StudioVrmGarmentFitReport["slots"], complete: boolean,
) {
  const topId = outfit.top?.itemId, topFit = outfit.top?.effectiveFit;
  const outerId = outfit.outer?.itemId, outerFit = outfit.outer?.effectiveFit;
  const ownsHair = complete && slot === (outerId ? "outer" : "top");
  useLayoutEffect(() => {
    if (!ownsHair) return;
    return fitStudioVrmWardrobeHair(vrm, metrics, {
      top: topId && topFit ? { itemId: topId, effectiveFit: topFit } : undefined,
      outer: outerId && outerFit ? { itemId: outerId, effectiveFit: outerFit } : undefined,
    });
  }, [vrm, metrics, ownsHair, topId, topFit, outerId, outerFit]);
}
