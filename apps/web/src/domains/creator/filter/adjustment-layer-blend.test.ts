import { STUDIO_BLEND_MODE_IDS } from "@toonstudio/contracts/studio-blend-mode";
import { describe, expect, it } from "vitest";

import { blendAdjustmentRgb, resolveAdjustmentCompositeBlendMode } from "../layer/studio-adjustment-composite-executor";
import { blendExtendedRgb, isStudioExtendedBlendModeId } from "../studio-extended-blend";
import { studioAdjustmentLayerBlender } from "./adjustment-layer-blend";

type Rgb = readonly [number, number, number];
const VALUES = [0, 1, 64, 127, 128, 200, 254, 255];
/** 채널마다 값이 다른 색. 색조와 채도를 다루는 모드는 채널의 순서까지 본다. */
const COLORS: readonly Rgb[] = VALUES.flatMap((red, index) => VALUES.map((green, at): Rgb => [red, green, VALUES[(index * 3 + at * 5) % VALUES.length]!]));

describe("studioAdjustmentLayerBlender", () => {
  it("캔버스에 있는 모드는 PSD 조정 레이어와 같은 식으로 섞는다", () => {
    const standard = STUDIO_BLEND_MODE_IDS.filter((mode) => mode !== "source-over" && mode !== "lighter" && !isStudioExtendedBlendModeId(mode));
    expect(standard).toHaveLength(15);
    for (const mode of standard) {
      for (const base of COLORS) for (const filtered of COLORS) {
        const wanted = blendAdjustmentRgb(resolveAdjustmentCompositeBlendMode(mode), base, filtered);
        studioAdjustmentLayerBlender(mode)(base, filtered).forEach((value, channel) => expect(value).toBeCloseTo(wanted[channel]!, 9));
      }
    }
    expect(studioAdjustmentLayerBlender("normal")([1, 2, 3], [4, 5, 6])).toEqual([4, 5, 6]);
  });

  it("캔버스에 없는 모드는 병합 엔진의 식으로 섞는다", () => {
    const extended = STUDIO_BLEND_MODE_IDS.filter((mode) => isStudioExtendedBlendModeId(mode));
    expect(extended).toHaveLength(11);
    for (const mode of extended) for (const base of COLORS) for (const filtered of COLORS) {
      expect(studioAdjustmentLayerBlender(mode)(base, filtered)).toEqual(blendExtendedRgb(mode, base, filtered));
    }
  });

  it("더하기(발광)은 넘친 빛을 자르지 않고 돌려준다. 불투명도를 건 뒤에 잘라야 화면의 더하기와 같다", () => {
    expect(studioAdjustmentLayerBlender("lighter")([200, 10, 0], [100, 20, 30])).toEqual([300, 30, 30]);
  });
});
