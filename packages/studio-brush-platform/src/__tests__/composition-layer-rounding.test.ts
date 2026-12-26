import { describe, expect, it } from "vitest";

import { compositeLayerFrames } from "../composition/composition-layer-stages";

const white = { r: 1, g: 1, b: 1 };

describe("레이어의 불투명 배경 합성", () => {
  it("반투명 먹색을 곱할 때 8비트 채널의 반올림 경계를 보존한다", () => {
    const pixels = compositeLayerFrames([{
      frame: Uint8Array.of(0, 30, 60, 50),
      composite: { blend: "multiply", opacity: 0.85 },
    }], 1, 1, white);
    // 흰 바탕에 실효 알파 1/6을 적용하면 RGB는 212.5, 217.5, 222.5다.
    expect([...pixels]).toEqual([213, 218, 223, 255]);
  });

  it("두 픽셀에 색을 덮고 곱하는 순서와 투명 배경색을 구분한다", () => {
    const pixels = compositeLayerFrames([
      { frame: Uint8Array.of(180, 60, 90, 255, 4, 20, 6, 0), composite: { blend: "src-over", opacity: 1 } },
      { frame: Uint8Array.of(85, 255, 0, 255, 30, 90, 60, 255), composite: { blend: "multiply", opacity: 0.5 } },
    ], 2, 1, white);
    expect([...pixels]).toEqual([120, 60, 45, 255, 143, 173, 158, 255]);
  });
});
