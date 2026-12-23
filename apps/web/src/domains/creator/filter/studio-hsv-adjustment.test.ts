import { describe, expect, it } from "vitest";

import { applyStudioHsvAdjustment } from "./studio-hsv-adjustment";

type Rgb = readonly [number, number, number];

const adjust = (color: Rgb, hue: number, saturation: number, value: number, alpha = 255): readonly number[] => {
  const data = new Uint8ClampedArray([...color, alpha]);
  applyStudioHsvAdjustment({ data, width: 1, height: 1 }, { hue, saturation, value });
  return [...data];
};

describe("applyStudioHsvAdjustment", () => {
  it("값이 모두 0이면 그대로 둔다", () => {
    for (const color of [[0, 0, 0], [255, 255, 255], [13, 77, 201], [201, 77, 13]] as const) expect(adjust(color, 0, 0, 0)).toEqual([...color, 255]);
  });

  it("색조를 돌리면 가장 밝은 값과 가장 어두운 값은 그대로다", () => {
    expect(adjust([200, 100, 50], 120, 0, 0)).toEqual([50, 200, 100, 255]);
    expect(adjust([200, 100, 50], -120, 0, 0)).toEqual([100, 50, 200, 255]);
    // 초록과 파랑이 가장 밝은 색에서 출발해도 같다.
    expect(adjust([50, 200, 100], 120, 0, 0)).toEqual([100, 50, 200, 255]);
    expect(adjust([100, 50, 200], 120, 0, 0)).toEqual([200, 100, 50, 255]);
    expect(adjust([200, 100, 50], 360, 0, 0)).toEqual([200, 100, 50, 255]);
    expect([0, 60, 120, 180, 240, 300].map((hue) => adjust([255, 0, 0], hue, 0, 0).slice(0, 3))).toEqual([[255, 0, 0], [255, 255, 0], [0, 255, 0], [0, 255, 255], [0, 0, 255], [255, 0, 255]]);
    expect(adjust([90, 90, 90], 77, 0, 0)).toEqual([90, 90, 90, 255]);
  });

  it("명도를 올리면 남은 만큼 밝아지고 채도도 같은 비율로 준다", () => {
    // 명도 200 → 222, 채도 0.75 → 0.45.
    expect(adjust([200, 100, 50], 0, 0, 40)).toEqual([222, 155, 122, 255]);
    expect(adjust([200, 100, 50], 0, 0, 100)).toEqual([255, 255, 255, 255]);
  });

  it("명도를 내리면 모든 채널이 같은 비율로 어두워진다", () => {
    expect(adjust([200, 100, 50], 0, 0, -50)).toEqual([100, 50, 25, 255]);
    expect(adjust([200, 100, 50], 0, 0, -100)).toEqual([0, 0, 0, 255]);
  });

  it("채도를 내리면 빠진 채도의 절반만큼 어두워진다", () => {
    // 채도 0.75 → 0.375, 명도 200 → 200 × (1 − 0.1875) = 162.5.
    expect(adjust([200, 100, 50], 0, -50, 0)).toEqual([162, 122, 102, 255]);
    expect(adjust([200, 100, 50], 0, -100, 0)).toEqual([125, 125, 125, 255]);
  });

  it("채도를 올리면 더한 만큼 밝아지고, 흰색에 닿으면 채도도 거기서 멈춘다", () => {
    // 채도 0.5 → 0.75, 명도 100 → 125.
    expect(adjust([100, 75, 50], 0, 50, 0)).toEqual([125, 78, 31, 255]);
    // 채도 0.5 → 0.5 + 0.0625, 명도 240 → 255: 더할 채도 0.5 가운데 밝아질 수 있는 1/8만 들어간다.
    expect(adjust([240, 180, 120], 0, 100, 0)).toEqual([255, 183, 112, 255]);
  });

  it("회색과 검정은 채도를 올려도 그대로다", () => {
    expect(adjust([128, 128, 128], 0, 100, 0)).toEqual([128, 128, 128, 255]);
    expect(adjust([0, 0, 0], 40, 100, 0)).toEqual([0, 0, 0, 255]);
  });

  it("명도, 채도, 색조의 차례로 적용한다", () => {
    // 명도 +40: 명도 222, 채도 0.45 → 채도 −50: 채도 0.225, 명도 222 × (1 − 0.1125) = 197.025 → 색조 120도.
    expect(adjust([200, 100, 50], 120, -50, 40)).toEqual([153, 197, 167, 255]);
  });

  it("−100~100 밖의 값은 끝 값으로 보고, 알파는 바꾸지 않는다", () => {
    expect(adjust([200, 100, 50], 0, -300, 300)).toEqual(adjust([200, 100, 50], 0, -100, 100));
    expect(adjust([200, 100, 50], 0, 0, -50, 17)).toEqual([100, 50, 25, 17]);
  });
});
