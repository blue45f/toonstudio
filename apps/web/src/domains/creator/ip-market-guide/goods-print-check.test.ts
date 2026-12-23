import { describe, expect, it } from "vitest";

import { checkGoodsPrint, type GoodsPrintSpec } from "./goods-print-check";

/** 엽서 한 장. 사방 3mm를 더하면 106×154mm다. */
const POSTCARD: GoodsPrintSpec = {
  widthMm: 100,
  heightMm: 148,
  bleedMm: 3,
  safeMarginMm: 3,
  imageWidthPx: 1252,
  imageHeightPx: 1819,
  color: "cmyk",
  dieCut: false,
  hasCutLine: false,
  rightsChecked: true,
};
const states = (spec: GoodsPrintSpec) => Object.fromEntries(checkGoodsPrint(spec).items.map(({ id, state }) => [id, state]));

describe("굿즈 인쇄 전 점검", () => {
  it("완성 크기와 재단 여백으로 필요한 픽셀을 셈하고, 그 크기의 그림이면 300 DPI다", () => {
    expect(checkGoodsPrint(POSTCARD)).toMatchObject({ neededPx: [1252, 1819], dpi: 300 });
    expect(states(POSTCARD)).toEqual({ resolution: "ok", bleed: "ok", "safe-margin": "ok", color: "ok", rights: "ok" });
  });

  it("가로와 세로 가운데 모자란 쪽으로 해상도를 셈한다", () => {
    expect(checkGoodsPrint({ ...POSTCARD, imageHeightPx: 910 }).dpi).toBe(150);
    expect(states({ ...POSTCARD, imageHeightPx: 910 }).resolution).toBe("fix");
  });

  it("적지 않은 값은 통과로 보지 않는다", () => {
    expect(states({ ...POSTCARD, bleedMm: null, safeMarginMm: null, imageWidthPx: null, color: "unknown", rightsChecked: false })).toEqual({
      resolution: "ask", bleed: "ask", "safe-margin": "ask", color: "ask", rights: "ask",
    });
  });

  it("여백이 모자라면 고치라고 하고, RGB 그림은 업체에 확인하라고 한다", () => {
    expect(states({ ...POSTCARD, bleedMm: 1, safeMarginMm: 2, color: "rgb" })).toMatchObject({ bleed: "fix", "safe-margin": "fix", color: "ask" });
  });

  it("모양대로 자르는 굿즈에만 칼선을 묻는다", () => {
    expect(states({ ...POSTCARD, dieCut: true })["cut-line"]).toBe("fix");
    expect(states({ ...POSTCARD, dieCut: true, hasCutLine: true })["cut-line"]).toBe("ok");
    expect(states(POSTCARD)).not.toHaveProperty("cut-line");
  });
});
