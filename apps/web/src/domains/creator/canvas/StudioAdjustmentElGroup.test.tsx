import { Rect } from "react-konva/lib/ReactKonvaCore";
import { describe, expect, it } from "vitest";

import { createStudioKonvaPixels } from "../__fixtures__/studio-konva-pixels.test-support";
import { StudioAdjustmentElGroup } from "./StudioAdjustmentElGroup";

import type { AdjustmentElement } from "../layer/studio-adjustment-element-guard";

const invert: AdjustmentElement = { id: "반전", type: "adjustment", adjustment: "invert", parameters: {}, clipToBelow: false, x: 0, y: 0, width: 8, height: 4, rotation: 0 };

/** 회색 `page` 위에, 회색 `base`를 `opacity`만큼 얹고 반전한 색. */
function inverted(page: number, base: number, composite: string | undefined, opacity = 1): readonly number[] {
  const pixels = createStudioKonvaPixels(8, 4);
  const gray = (value: number) => `rgb(${value},${value},${value})`;
  pixels.render(
    <>
      <Rect width={8} height={4} fill={gray(page)} />
      <StudioAdjustmentElGroup element={invert} composite={composite} width={8} height={4} cacheKey="반전">
        <Rect width={4} height={4} fill={gray(base)} opacity={opacity} />
      </StudioAdjustmentElGroup>
    </>,
  );
  return [pixels.pixel(1, 1)[0], pixels.pixel(6, 1)[0]];
}

describe("StudioAdjustmentElGroup", () => {
  it("보정한 그림을 주어진 합성 모드로 바탕에 얹는다", () => {
    // 200을 뒤집으면 55다. 곱하기로 얹으면 바탕 180에 55/255를 곱한다.
    expect(inverted(180, 200, undefined)).toEqual([55, 180]);
    expect(inverted(180, 200, "multiply")).toEqual([39, 180]);
    expect(inverted(180, 200, "screen")).toEqual([196, 180]);
  });

  it("보정한 그림의 투명도만큼만 섞는다", () => {
    const [value = 0] = inverted(180, 200, "multiply", 0.5);
    expect(Math.abs(value - (180 + 39) / 2)).toBeLessThanOrEqual(1);
  });
});
